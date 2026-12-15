import { randomUUID } from "node:crypto";
import { createReadStream, lstatSync } from "node:fs";
import fs from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, dirname, join, sep } from "node:path";
import { buffer } from "node:stream/consumers";
import { unzipSync, zipSync } from "fflate";
import * as ocf from "./export.mjs";
import { manifestName, md5, readManifest } from "./manifest.mjs";

export const isZip = (target) => /\.zip$/i.test(target);
const limit = 512 * 1024 * 1024;

function checkSize(size) {
  if (size > limit) throw new Error("ZIP exceeds 512 MiB");
}

async function readZip(path) {
  const info = await fs.stat(path);
  if (!info.isFile()) throw new Error("Expected a ZIP file");
  checkSize(info.size);
  // Bound the read even if the file grows after stat. end is inclusive.
  const bytes = await buffer(createReadStream(path, { end: limit }));
  checkSize(bytes.length);
  return bytes;
}

async function cleanup(dir, warnings) {
  await fs.rm(dir, { recursive: true, force: true }).catch((error) => {
    warnings?.push("Could not remove " + dir + ": " + error.message);
  });
}

function absent(path, message) {
  if (lstatSync(path, { throwIfNoEntry: false })) throw new Error(message);
}

// Serialize the stale check and rename. Only the manifest publishes new items.
async function publish(path, bytes, expected, warnings, addition) {
  const key = basename(path).normalize().toLowerCase();
  const dir = join(dirname(path), ".ocf-" + md5(key));
  await fs.mkdir(dir, { mode: 0o700 });
  try {
    const temp = join(dir, "package");
    const create = { flag: "wx", mode: 0o600, flush: true };
    await fs.writeFile(temp, bytes, create);
    if (!expected) return await fs.link(temp, path);
    const info = await fs.lstat(path);
    const read = addition ? fs.readFile : readZip;
    if (!info.isFile() || md5(await read(path)) !== expected)
      throw new Error(path + " changed during add");
    await fs.chmod(temp, info.mode & 0o777);
    if (!addition) return await fs.rename(temp, path);
    const staged = join(dir, "items");
    await fs.writeFile(staged, addition.contents, create);
    await fs.link(staged, addition.file);
    try {
      await addition.verify();
      await fs.rename(temp, path);
    } catch (error) {
      await fs.unlink(addition.file);
      throw error;
    }
  } finally {
    await cleanup(dir, warnings);
  }
}

async function unpack(bytes, dir) {
  const names = new Set();
  const directories = [];
  let total = 0;
  const files = unzipSync(bytes, {
    filter({ name, originalSize, size, compression }) {
      const path = name.replace(/\/$/, "");
      const unsafe = path.split("/").some((p) => !p || p === "." || p === "..");
      if (unsafe || /[\\\0]|^[a-z]:/i.test(name))
        throw new Error("Invalid ZIP path " + JSON.stringify(name));
      if (names.has(path))
        throw new Error("duplicate entry " + JSON.stringify(name));
      names.add(path);
      const length = compression ? originalSize : Math.max(size, originalSize);
      total += length;
      if (total > limit) throw new Error("unpacks to over 512 MiB");
      if (name === path) return true;
      if (length)
        throw new Error("ZIP directory contains data: " + JSON.stringify(name));
      directories.push(name);
      return false;
    },
  });
  // Only file contents need space on disk. Directory entries can have
  // names that are valid in a ZIP but too long for the temporary filesystem.
  for (const [name, data] of Object.entries(files)) {
    const path = join(dir, name);
    await fs.mkdir(dirname(path), { recursive: true });
    await fs.writeFile(path, data, { flag: "wx" });
  }
  return directories;
}

async function pack(dir, directories) {
  const files = Object.create(null);
  // Keep explicit directory entries without adding implicit parent folders.
  for (const name of directories.sort()) files[name] = new Uint8Array();
  let total = 0;
  for (const name of (await fs.readdir(dir, { recursive: true })).sort()) {
    const path = join(dir, name);
    const info = await fs.lstat(path);
    if (info.isDirectory()) continue;
    if (!info.isFile()) throw new Error("Cannot zip " + name);
    total += info.size;
    if (total > limit) throw new Error("would unpack to over 512 MiB");
    files[name.split(sep).join("/")] = await fs.readFile(path);
  }
  const bytes = zipSync(files, { level: 9, mtime: new Date(1980, 0, 1) });
  checkSize(bytes.length);
  return bytes;
}

// ZIPs use the same commands as directories. Only publish a successful edit.
export async function withPackage(target, command, schemas, use) {
  const create = command === "init";
  if (!isZip(target) || (!create && (await fs.stat(target)).isDirectory()))
    return use(target);
  if (create) absent(target, "Output must not exist yet: " + target);
  const dir = await fs.mkdtemp(join(await fs.realpath(tmpdir()), "ocf-"));
  const named = (text) => text.split(dir).join(target);
  let warnings;
  try {
    const bytes = create ? undefined : await readZip(target);
    const directories = bytes ? await unpack(bytes, dir) : [];
    const root = create ? join(dir, "package") : dir;
    const result = (await use(root, { directories })) ?? [];
    warnings = result.warnings ?? result;
    if (create || command === "add") {
      if (create) await fs.mkdir(dirname(target), { recursive: true });
      else await ocf.verifyDirectory(root, schemas);
      const archive = await pack(root, directories);
      await publish(target, archive, bytes && md5(bytes), warnings);
    }
    return result;
  } catch (error) {
    error.message = named(error.message);
    if (!error.message.includes(target))
      error.message = target + ": " + error.message;
    for (const each of error.errors ?? [])
      if (typeof each.source === "string") each.source = named(each.source);
    throw error;
  } finally {
    await cleanup(dir, warnings);
  }
}

export async function listRecords(dir, schemas, type) {
  const pkg = await readManifest(dir);
  const rows = [[pkg.manifest?.issuer, manifestName]];
  const seen = new Set();
  const warnings = await ocf.verifyPackage(pkg, schemas, {
    onFile(entry, file, data) {
      if (!data || seen.has(file)) return;
      seen.add(file);
      for (const item of data.items) rows.push([item, entry.filepath]);
    },
  });
  const field = (text) => JSON.stringify(text).slice(1, -1);
  for (const [{ object_type, id }, file] of rows)
    if (type === undefined || object_type === type)
      console.log([object_type, id, file].map(field).join("\t"));
  return warnings;
}

export async function addRecord(dir, schemas, type, read, scratch) {
  const pkg = await readManifest(dir);
  const { root, manifest, path } = pkg;
  if (path !== join(root, manifestName))
    throw new Error(manifestName + " must not be a symbolic link");
  const fileType = schemas.routes.get(type);
  const category = ocf.categories(schemas).get(fileType);
  if (!category) {
    schemas.describe(type);
    throw new Error(type + " is not kept in an items file");
  }
  // Only a private ZIP copy can safely extend the last file and its aliases.
  const paths = new Map();
  let entry, file, data;
  const warnings = await ocf.verifyPackage(pkg, schemas, {
    onFile(other, path, payload) {
      if (!scratch) return;
      paths.set(other, path);
      if (payload?.file_type === fileType)
        [entry, file, data] = [other, path, payload];
    },
  });
  if (!entry) {
    const { filename, field } = category;
    const stem = basename(filename, ".ocf.json");
    const name = scratch ? filename : `${stem}-${randomUUID()}.ocf.json`;
    // A nested directory reserves its parents too, even without any files.
    if (scratch?.directories?.some((path) => path.startsWith(name + "/")))
      throw new Error("Cannot replace ZIP directory " + JSON.stringify(name));
    entry = { filepath: "./" + name };
    file = join(root, name);
    absent(file, entry.filepath + " is not listed in the manifest");
    data = { file_type: fileType, items: [] };
    (manifest[field] ??= []).push(entry);
  }
  const record = await read();
  data.items.push(record);
  schemas.checkFile(fileType, data, entry.filepath);
  const contents = ocf.serialized(data);
  entry.md5 = md5(contents);
  for (const [other, path] of paths) if (file === path) other.md5 = entry.md5;
  manifest.generated_at = new Date().toISOString();
  schemas.checkFile(ocf.manifestType, manifest, manifestName);
  const bytes = ocf.serialized(manifest);
  if (scratch) {
    await fs.writeFile(file, contents);
    await fs.writeFile(path, bytes);
  } else {
    const verify = () => ocf.verifyPackage(pkg, schemas);
    const addition = { file, contents, verify };
    await publish(path, bytes, md5(pkg.text), warnings, addition);
  }
  return { data: record, warnings };
}
