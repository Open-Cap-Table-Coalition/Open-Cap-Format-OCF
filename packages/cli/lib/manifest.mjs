// The files of an OCF package and the checksums its manifest lists for them.
// Node's own modules only, so the repository's scripts can use it without
// installing or building the CLI.
import { createHash, randomUUID } from "node:crypto";
import {
  readFile,
  realpath,
  rename,
  rm,
  stat,
  writeFile,
} from "node:fs/promises";
import { dirname, isAbsolute, join, relative, sep } from "node:path";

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
  const path = await realpath(join(root, filepath));
  const rel = relative(root, path);
  if (!rel || rel === ".." || rel.startsWith(".." + sep) || isAbsolute(rel))
    throw new Error("Path outside " + scope + ": " + filepath);
  if (!(await stat(path)).isFile())
    throw new Error("Expected file: " + filepath);
  return path;
}

const token = (key) => String(key).replace(/~/g, "~0").replace(/\//g, "~1");

// Where each value of JSON text starts and ends, by JSON pointer, so that one
// value can be replaced and every other byte kept. The text must parse.
function valueRanges(text) {
  const ranges = new Map();
  let at = 0;
  const space = () => {
    while (" \t\n\r".includes(text[at])) at++;
  };
  const string = () => {
    const start = at++;
    while (text[at] !== '"') at += text[at] === "\\" ? 2 : 1;
    return text.slice(start, ++at);
  };
  const value = (pointer) => {
    space();
    const start = at;
    const open = text[at];
    if (open === "{" || open === "[") {
      at++;
      space();
      for (let index = 0; text[at] !== (open === "{" ? "}" : "]"); index++) {
        let key = index;
        if (open === "{") {
          key = JSON.parse(string());
          space();
          at++; // the colon
        }
        value(pointer + "/" + token(key));
        space();
        if (text[at] === ",") at++;
        space();
      }
      at++;
    } else if (open === '"') string();
    else while (at < text.length && !",]} \t\n\r".includes(text[at])) at++;
    ranges.set(pointer, [start, at]);
  };
  value("");
  return ranges;
}

// Sets the md5 of each file the manifest in `dir` lists, in every top-level
// list whose name ends in _files, to the checksum of the file's bytes. Only
// those values change in the manifest's text. A listed file must be a file
// inside the package. Nothing is written unless every listed file is read.
// Returns the filepaths whose checksum changed, in the manifest's order.
export async function updateChecksums(dir) {
  const root = await realpath(dir);
  if (!(await stat(root)).isDirectory())
    throw new Error("Expected a package directory: " + dir);
  const path = await containedFile(root, manifestName, "package");
  let text;
  try {
    text = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(
      await readFile(path)
    );
  } catch (error) {
    if (!(error instanceof TypeError)) throw error;
    throw new Error(manifestName + " is not UTF-8");
  }
  const manifest = parsed(text, manifestName);
  if (!manifest || typeof manifest !== "object" || Array.isArray(manifest))
    throw new Error(manifestName + " must be an object");
  const ranges = valueRanges(text);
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
      const file = await containedFile(root, entry.filepath, "package");
      const sum = md5(await readFile(file));
      // Validation compares checksums without regard to case.
      if (typeof entry.md5 === "string" && entry.md5.toLowerCase() === sum)
        continue;
      const range = ranges.get(at + "/md5");
      if (!range)
        throw new Error(manifestName + " " + at + "/md5 cannot be located");
      changes.push({ filepath: entry.filepath, sum, range });
    }
  }
  if (!changes.length) return [];
  let updated = text;
  // From the end, so that the ranges still to be replaced do not move.
  for (const { sum, range } of [...changes].sort(
    (a, b) => b.range[0] - a.range[0]
  ))
    updated =
      updated.slice(0, range[0]) +
      JSON.stringify(sum) +
      updated.slice(range[1]);
  // Publishing by rename keeps a failed write from leaving half a manifest.
  const temporary = join(dirname(path), "." + randomUUID() + ".tmp");
  try {
    await writeFile(temporary, updated, {
      flag: "wx",
      mode: (await stat(path)).mode,
    });
    await rename(temporary, path);
  } catch (error) {
    await rm(temporary, { force: true });
    throw error;
  }
  return changes.map(({ filepath }) => filepath);
}
