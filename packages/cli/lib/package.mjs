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

// The exclusive staging directory serializes publication. Refuse stale edits
// (another add may have finished while we were asking for the record).
async function publish(path, bytes, expected, warnings, change) {
  const key = basename(path).normalize().toLowerCase();
  const dir = join(dirname(path), ".ocf-" + md5(key));
  await fs.mkdir(dir, { mode: 0o700 });
  let parent, keepBackup;
  const read = change ? fs.readFile : readZip;
  const stage = async (name, file, contents, sum) => {
    const temp = join(dir, name);
    const info = sum && (await fs.lstat(file));
    if (info && (!info.isFile() || md5(await read(file)) !== sum))
      throw new Error(file + " changed during add");
    await fs.writeFile(temp, contents, { flag: "wx", mode: 0o600 });
    if (info) await fs.chmod(temp, info.mode & 0o777);
    // A link publishes a complete new file only if the name is still free.
    return () => (sum ? fs.rename(temp, file) : fs.link(temp, file));
  };
  try {
    const commit = await stage("package", path, bytes, expected);
    if (!change) return await commit();
    const { file, contents, sum, original } = change;
    // Pin nested writes to the opened directory on Linux. Also check the
    // canonical path and parent identity at each step on every platform.
    const folder = dirname(file);
    if (process.platform === "linux" && folder !== dirname(path))
      parent = await fs.open(folder);
    const base = parent ? "/proc/self/fd/" + parent.fd : folder;
    const dest = join(base, basename(file));
    async function checkParent() {
      const { dev, ino } = await fs.stat(folder);
      const same = dev === original.dev && ino === original.ino;
      if (!same || (await fs.realpath(base)) !== folder)
        throw new Error(file + " changed during add");
    }
    await checkParent();
    const update = await stage("items", dest, contents, sum);
    const backup = join(dir, "original");
    if (sum) await fs.link(dest, backup);
    await checkParent();
    await update();
    try {
      await checkParent();
      await commit();
    } catch (error) {
      // If recovery itself fails, leave the original available on disk.
      keepBackup = true;
      await checkParent();
      await (sum ? fs.rename(backup, dest) : fs.unlink(dest));
      keepBackup = false;
      throw error;
    }
  } finally {
    await parent?.close().catch((error) => warnings.push(error.message));
    if (!keepBackup) await cleanup(dir, warnings);
  }
}

async function unpack(bytes, dir) {
  const names = new Set();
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
      total += compression ? originalSize : Math.max(size, originalSize);
      if (total > limit) throw new Error("unpacks to over 512 MiB");
      return name === path;
    },
  });
  for (const [name, data] of Object.entries(files)) {
    const path = join(dir, name);
    await fs.mkdir(dirname(path), { recursive: true });
    await fs.writeFile(path, data, { flag: "wx" });
  }
}

async function pack(dir) {
  const files = Object.create(null);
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
    if (bytes) await unpack(bytes, dir);
    const root = create ? join(dir, "package") : dir;
    const result = (await use(root, true)) ?? [];
    warnings = result.warnings ?? result;
    if (create || command === "add") {
      if (create) await fs.mkdir(dirname(target), { recursive: true });
      else await ocf.verifyDirectory(root, schemas);
      await publish(target, await pack(root), bytes && md5(bytes), warnings);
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
  const paths = new Map();
  let entry, file, data;
  const warnings = await ocf.verifyPackage(pkg, schemas, {
    onFile(other, path, payload) {
      paths.set(other, path);
      if (payload?.file_type === fileType)
        [entry, file, data] = [other, path, payload];
    },
  });
  if (!entry) {
    entry = { filepath: "./" + category.filename };
    file = join(root, category.filename);
    absent(file, entry.filepath + " is not listed in the manifest");
    data = { file_type: fileType, items: [] };
    manifest[category.field] = [entry];
  }
  const original = await fs.stat(dirname(file));
  const record = await read();
  data.items.push(record);
  schemas.checkFile(fileType, data, entry.filepath);
  const contents = ocf.serialized(data);
  const sum = entry.md5?.toLowerCase();
  entry.md5 = md5(contents);
  // A core or extension list can name the same file by another path.
  for (const [other, path] of paths) if (file === path) other.md5 = entry.md5;
  manifest.generated_at = new Date().toISOString();
  schemas.checkFile(ocf.manifestType, manifest, manifestName);
  const bytes = ocf.serialized(manifest);
  if (scratch) {
    await fs.writeFile(file, contents);
    await fs.writeFile(path, bytes);
  } else {
    const change = { file, contents, sum, original };
    await publish(path, bytes, md5(pkg.text), warnings, change);
  }
  return { data: record, warnings };
}
