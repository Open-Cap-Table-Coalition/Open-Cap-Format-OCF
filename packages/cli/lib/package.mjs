import { randomUUID } from "node:crypto";
import {
  chmod,
  lstat,
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  realpath,
  rename,
  rm,
  stat,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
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

// Creates a file that must not exist yet. If it cannot finish, it removes
// what it wrote, but never a file that was already there.
async function createFile(path, contents, mode) {
  try {
    await writeFile(path, contents, { flag: "wx", mode: mode ?? 0o666 });
    if (mode !== undefined) await chmod(path, mode);
  } catch (error) {
    if (error.code !== "EEXIST") await rm(path, { force: true });
    throw error;
  }
}

// Writes contents to a new file of its own beside path, with the
// permissions of the file at path if there is one.
async function stage(path, contents) {
  const staged = join(dirname(path), ".ocf-" + randomUUID());
  await createFile(staged, contents, (await stat(path).catch(() => {}))?.mode);
  return staged;
}

// Zips every file under dir, then replaces the zip in one rename. A new zip
// is created only where nothing exists yet.
async function pack(dir, zip, create) {
  const entries = new Map();
  let size = 0;
  async function walk(prefix) {
    for (const entry of await readdir(join(dir, prefix), {
      withFileTypes: true,
    })) {
      const name = prefix + entry.name;
      if (entry.isDirectory()) await walk(name + "/");
      else if (entry.isFile()) {
        const bytes = await readFile(join(dir, name));
        size += bytes.length;
        entries.set(name, [bytes, { mtime }]);
      } else
        throw new Error("Cannot zip " + JSON.stringify(name) + ": not a file");
    }
  }
  await walk("");
  // A zip the CLI could not unpack again is not written.
  if (size > limit) throw new Error(zip + " would unpack to over 512 MiB");
  const sorted = [...entries].sort(([a], [b]) => (a < b ? -1 : 1));
  const bytes = zipSync(Object.fromEntries(sorted), { level: 9 });
  await mkdir(dirname(zip), { recursive: true });
  if (create) return createFile(zip, bytes);
  const staged = await stage(zip, bytes);
  try {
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
    if (save) await pack(root, target, create);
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

// A field as in a JSON string, without its quotes: a tab, a line break or a
// backslash is escaped, so the tabs between fields are the only ones.
const field = (text) => JSON.stringify(text).slice(1, -1);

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
      console.log([object_type, id, file].map(field).join("\t"));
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
  let file, data, original;
  if (entry) ({ file, data } = await checkedFile(root, entry));
  if (entry) original = await readFile(file);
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
  // Any other entry that names the same file gets its new checksum too,
  // in an extension's file list as well.
  for (const [name, list] of Object.entries(manifest))
    if (name.endsWith("_files") && Array.isArray(list))
      for (const other of list)
        if (
          other !== entry &&
          file === (await containedFile(root, other.filepath))
        )
          other.md5 = entry.md5;
  manifest.generated_at = new Date().toISOString();
  schemas.checkFile(manifestType, manifest, manifestName);
  // Both files, and a copy of the data file, are written before either file
  // is replaced, each in one rename. If the manifest cannot be replaced, the
  // copy is renamed back, or a new data file is removed.
  const staged = [];
  const staging = async (path, contents) => {
    staged.push(await stage(path, contents));
    return staged.at(-1);
  };
  try {
    const backup = original && (await staging(file, original));
    const next = await staging(file, bytes);
    const listing = await staging(manifestPath, serialized(manifest));
    await rename(next, file);
    await rename(listing, manifestPath).catch(async (error) => {
      await (backup ? rename(backup, file) : rm(file));
      throw error;
    });
  } finally {
    for (const path of staged) await rm(path, { force: true });
  }
  // A zip is replaced only if the package it would hold validates.
  await verifyDirectory(root, schemas);
  return warnings;
}
