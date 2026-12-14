import {
  lstat,
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  realpath,
  rename,
  rm,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
import { unzipSync, zipSync } from "fflate";
import {
  categories,
  checkDestination,
  checkedFile,
  containedFile,
  manifestName,
  manifestType,
  md5,
  serialized,
  verifyDirectory,
} from "./export.mjs";

export const isZip = (target) => /\.zip$/i.test(target);
const limit = 512 * 1024 * 1024;
// Entries get a fixed time, so a package with the same files zips the same.
const mtime = new Date(1980, 0, 1);

// Unpacks a zip into an empty directory. Every entry is a file under the
// package root: an entry that could land elsewhere is refused.
async function unpack(zip, dir) {
  const names = new Set();
  let size = 0;
  const files = unzipSync(await readFile(zip), {
    filter({ name, originalSize }) {
      if (name.endsWith("/")) return false;
      const parts = name.split("/");
      if (
        name.includes("\\") ||
        parts.some((part) => !part || part === "." || part === "..")
      )
        throw new Error(
          zip + " entry is not a relative path: " + JSON.stringify(name)
        );
      if (names.has(name))
        throw new Error(zip + " has two entries " + JSON.stringify(name));
      names.add(name);
      size += originalSize;
      if (size > limit) throw new Error(zip + " unpacks to over 512 MiB");
      return true;
    },
  });
  for (const name of names) {
    if (!Object.hasOwn(files, name))
      throw new Error(
        zip + " entry could not be read: " + JSON.stringify(name)
      );
    const path = join(dir, ...name.split("/"));
    await mkdir(dirname(path), { recursive: true });
    await writeFile(path, files[name], { flag: "wx" });
  }
}

// Zips every file under dir, then replaces the zip in one rename.
async function pack(dir, zip) {
  const entries = {};
  async function walk(prefix) {
    for (const entry of await readdir(join(dir, prefix), {
      withFileTypes: true,
    })) {
      const name = prefix + entry.name;
      if (entry.isDirectory()) await walk(name + "/");
      else if (entry.isFile())
        entries[name] = [await readFile(join(dir, name)), { mtime }];
      else
        throw new Error("Cannot zip " + JSON.stringify(name) + ": not a file");
    }
  }
  await walk("");
  const sorted = Object.fromEntries(
    Object.keys(entries)
      .sort()
      .map((name) => [name, entries[name]])
  );
  const staged = join(dirname(zip), "." + basename(zip) + "." + process.pid);
  await mkdir(dirname(zip), { recursive: true });
  try {
    await writeFile(staged, zipSync(sorted, { level: 9 }));
    await rename(staged, zip);
  } finally {
    await rm(staged, { force: true });
  }
}

// Refuses a target for a new package: a zip that exists, or a directory that
// is not empty.
export async function checkNew(target) {
  if (!isZip(target)) return checkDestination(target);
  if (await lstat(target).catch(() => undefined))
    throw new Error("Output must not exist yet: " + target);
}

// Runs `use` on the package as a directory. A zip is unpacked into a temporary
// directory, whose path problems name as the zip, and with `save` it is zipped
// back when `use` succeeds. With `create` the zip must not exist yet.
export async function withPackage(target, use, { save, create } = {}) {
  if (!isZip(target)) return use(target);
  if (create) await checkNew(target);
  const dir = await realpath(await mkdtemp(join(tmpdir(), "ocf-package-")));
  const named = (text) => text.split(dir).join(target);
  try {
    const root = create ? join(dir, "package") : dir;
    if (!create) await unpack(target, dir);
    const result = await use(root);
    if (save) await pack(root, target);
    return result;
  } catch (error) {
    error.message = named(error.message);
    for (const each of error.errors ?? [])
      if (typeof each.source === "string") each.source = named(each.source);
    throw error;
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

const oneLine = (text) =>
  text.replace(/[\r\n]/g, (c) => (c === "\n" ? "\\n" : "\\r"));

// Lists the issuer and every record of a valid package, one line each:
// object type, id and the file that holds it.
export async function listRecords(dir, schemas, type) {
  const warnings = await verifyDirectory(dir, schemas);
  const root = await realpath(dir);
  const manifest = JSON.parse(await readFile(join(root, manifestName), "utf8"));
  const rows = [[manifest.issuer, manifestName]];
  for (const { field } of categories(schemas).values())
    for (const entry of manifest[field] ?? []) {
      const { data } = await checkedFile(root, entry);
      for (const item of data.items) rows.push([item, entry.filepath]);
    }
  for (const [{ object_type, id }, file] of rows)
    if (type === undefined || object_type === type)
      console.log([object_type, id, file].map(oneLine).join("\t"));
  return warnings;
}

// Adds a valid record to a valid package. The package is checked before
// `read` is asked for the record { data, source }. The record goes at the end
// of the last file the manifest lists for its type, or into a new file. The
// file's checksums and the manifest's generated_at change; nothing else does.
export async function addRecord(dir, schemas, read) {
  const warnings = await verifyDirectory(dir, schemas);
  const { data: record, source } = await read();
  schemas.validate(record, source);
  const fileType = schemas.routes.get(record.object_type);
  const category = categories(schemas).get(fileType);
  if (!category)
    throw new Error(
      source + " " + record.object_type + " is not kept in an items file"
    );
  const root = await realpath(dir);
  const manifestPath = join(root, manifestName);
  const manifest = JSON.parse(await readFile(manifestPath, "utf8"));
  let entry = (manifest[category.field] ?? []).at(-1);
  let file, data;
  if (entry) ({ file, data } = await checkedFile(root, entry));
  else {
    entry = { filepath: "./" + category.filename };
    file = join(root, category.filename);
    if (await lstat(file).catch(() => undefined))
      throw new Error(entry.filepath + " is not listed in the manifest");
    data = { file_type: fileType, items: [] };
    manifest[category.field] = [entry];
  }
  data.items.push(record);
  const bytes = serialized(data);
  schemas.checkFile(fileType, data, entry.filepath);
  entry.md5 = md5(bytes);
  // Any other entry that names the same file gets its new checksum too.
  for (const { field } of categories(schemas).values())
    for (const other of manifest[field] ?? [])
      if (
        other !== entry &&
        file === (await containedFile(root, other.filepath))
      )
        other.md5 = entry.md5;
  manifest.generated_at = new Date().toISOString();
  schemas.checkFile(manifestType, manifest, manifestName);
  // Each file is replaced in one rename: a reader sees the old or the new one.
  for (const [path, contents] of [
    [file, bytes],
    [manifestPath, serialized(manifest)],
  ]) {
    await writeFile(path + ".ocf-add", contents);
    await rename(path + ".ocf-add", path);
  }
  // A zip is replaced only if the package it would hold validates.
  await verifyDirectory(root, schemas);
  return warnings;
}
