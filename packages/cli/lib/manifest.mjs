// Use only Node built-ins so sample checksums need no CLI install or build.
import { isUtf8 } from "node:buffer";
import { createHash, randomUUID } from "node:crypto";
import fs from "node:fs/promises";
import { dirname, isAbsolute, join, relative, sep } from "node:path";

// Manifest paths and JSON error messages can contain line breaks.
export const oneLine = (text) =>
  text.replaceAll("\r", "\\r").replaceAll("\n", "\\n");
export const manifestName = "Manifest.ocf.json";
export const md5 = (bytes) => createHash("md5").update(bytes).digest("hex");

export function parsed(bytes, name) {
  try {
    return JSON.parse(bytes);
  } catch (error) {
    throw new Error(name + " is not valid JSON: " + error.message);
  }
}

export async function containedFile(root, filepath, scope = "export") {
  if (isAbsolute(filepath))
    throw new Error("Expected relative manifest path: " + filepath);
  const path = await fs.realpath(join(root, filepath));
  const rel = relative(root, path);
  if (!rel || rel === ".." || rel.startsWith(".." + sep) || isAbsolute(rel))
    throw new Error("Path outside " + scope + ": " + filepath);
  if (!(await fs.stat(path)).isFile())
    throw new Error("Expected file: " + filepath);
  return path;
}

// An unrelated folder may be private, or staging may vanish during a read.
function skipUnavailable(error) {
  if (!["ENOENT", "EACCES", "EPERM"].includes(error.code)) throw error;
}
async function rejectManifest(dir) {
  const info = await fs.stat(join(dir, manifestName)).catch(skipUnavailable);
  if (info?.isFile()) throw new Error("Nested OCF packages are not supported");
}
export async function checkRoot(root) {
  for (let dir = dirname(root); ; dir = dirname(dir)) {
    dir = (await fs.realpath(dir).catch(skipUnavailable)) ?? dir;
    await rejectManifest(dir);
    if (dir === dirname(dir)) return;
  }
}
async function checkChildren(root) {
  const entries = await fs
    .readdir(root, { withFileTypes: true })
    .catch(skipUnavailable);
  for (const entry of entries ?? []) {
    if (!entry.isDirectory()) continue;
    const dir = join(root, entry.name);
    await rejectManifest(dir);
    await checkChildren(dir);
  }
}

export async function readManifest(dir, scope = "export") {
  const root = await fs.realpath(dir);
  if (!(await fs.stat(root)).isDirectory())
    throw new Error("Expected a package directory: " + dir);
  const path = await containedFile(root, manifestName, scope);
  await checkRoot(root);
  await checkChildren(root);
  const bytes = await fs.readFile(path);
  if (!isUtf8(bytes)) throw new Error(manifestName + " is not UTF-8");
  const text = bytes.toString();
  return { root, path, scope, text, manifest: parsed(text, manifestName) };
}

// Validation and repair must agree on the file and the bytes being checked.
export async function listedFile(pkg, entry, read = fs.readFile) {
  const file = await containedFile(pkg.root, entry.filepath, pkg.scope);
  if (file === pkg.path) throw new Error(manifestName + " cannot list itself");
  const bytes = await read(file);
  const sum = md5(bytes);
  const matches =
    typeof entry.md5 === "string" && entry.md5.toLowerCase() === sum;
  return { file, bytes, sum, matches };
}

const token = (key) => String(key).replace(/~/g, "~0").replace(/\//g, "~1");

// JSON.parse already checked the syntax. Walk the values in source order,
// keeping strings (including escapes) intact and skipping separators.
function checksumRanges(text) {
  const tokens = text.matchAll(/"(?:[^"\\]|\\.)*"|[{}[\]]|[^\s,:{}[\]"]+/g);
  const take = () => tokens.next().value;
  const ranges = new Map();
  function visit(pointer, first) {
    let last = first;
    const object = first[0] === "{";
    if (object || first[0] === "[") {
      for (let index = 0; ; index++) {
        last = take();
        if (last[0] === "}" || last[0] === "]") break;
        const key = object ? JSON.parse(last[0]) : index;
        visit(pointer + "/" + token(key), object ? take() : last);
      }
    }
    if (pointer.endsWith("/md5"))
      ranges.set(pointer, [first.index, last.index + last[0].length]);
  }
  visit("", take());
  return ranges;
}

// Update only the md5 values in top-level *_files lists, after reading every
// file. Return the changed paths in manifest order. The hook reads staged bytes.
export async function updateChecksums(dir, read) {
  const pkg = await readManifest(dir, "package");
  const { path, text, manifest } = pkg;
  if (!manifest || typeof manifest !== "object" || Array.isArray(manifest))
    throw new Error(manifestName + " must be an object");
  let ranges;
  const changes = [];
  for (const [field, list] of Object.entries(manifest)) {
    if (!field.endsWith("_files")) continue;
    const pointer = "/" + token(field);
    if (!Array.isArray(list))
      throw new Error(manifestName + " " + pointer + " must be an array");
    for (const [index, entry] of list.entries()) {
      const at = pointer + "/" + index;
      if (typeof entry?.filepath !== "string")
        throw new Error(manifestName + " " + at + "/filepath must be a string");
      if (!Object.hasOwn(entry, "md5"))
        throw new Error(manifestName + " " + at + " has no md5");
      const { sum, matches } = await listedFile(pkg, entry, read);
      if (matches) continue;
      ranges ??= checksumRanges(text);
      const range = ranges.get(at + "/md5");
      if (!range)
        throw new Error(manifestName + " " + at + "/md5 cannot be located");
      changes.push({ filepath: entry.filepath, sum, range });
    }
  }
  if (!changes.length) return [];
  const info = await fs.lstat(join(pkg.root, manifestName));
  if (info.isSymbolicLink())
    throw new Error(manifestName + " must not be a symbolic link");
  const parts = [];
  let offset = 0;
  for (const {
    sum,
    range: [start, end],
  } of changes.toSorted((a, b) => a.range[0] - b.range[0])) {
    parts.push(text.slice(offset, start), JSON.stringify(sum));
    offset = end;
  }
  parts.push(text.slice(offset));
  // Publishing by rename keeps a failed write from leaving half a manifest.
  const temporary = join(pkg.root, "." + randomUUID() + ".tmp");
  const mode = info.mode & 0o777;
  try {
    await fs.writeFile(temporary, parts.join(""), { flag: "wx", mode });
    await fs.chmod(temporary, mode); // Restore permissions masked by the umask.
    await fs.rename(temporary, path);
  } catch (error) {
    if (error.code !== "EEXIST") await fs.rm(temporary, { force: true });
    throw error;
  }
  return changes.map(({ filepath }) => filepath);
}
