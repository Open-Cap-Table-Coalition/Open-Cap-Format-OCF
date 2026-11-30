import { createHash } from "node:crypto";
import {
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
import {
  basename,
  dirname,
  isAbsolute,
  join,
  relative,
  resolve,
  sep,
} from "node:path";
import { records } from "./input.mjs";
import { fetchJson, resolveCommit } from "./remote.mjs";

const manifestType = "OCF_MANIFEST_FILE";
const manifestName = "Manifest.ocf.json";
const md5 = (bytes) => createHash("md5").update(bytes).digest("hex");
const serialized = (data) => JSON.stringify(data, null, 2) + "\n";
const registryRepository = "Open-Cap-Table-Coalition/OCF-Extensions-DRAFT";
const registryAt = (ref) =>
  "https://raw.githubusercontent.com/" + registryRepository + "/" + ref + "/";
// Manifest declarations, their file lists, package directory, and namespace.
const extensions = [
  ["profiles", "profile_files", "profiles/", "ocf."],
  ["vendor_extensions", "vendor_extension_files", "vendor/", "com."],
];
// Registry ranges compare release numbers only: 1.3.0-alpha+main satisfies >=1.3.0.
function satisfies(version, range) {
  const numbers = (value) => value.split(/[-+]/)[0].split(".").map(Number);
  const actual = numbers(version);
  const parts = range
    .replace(/([<>=])\s+/g, "$1")
    .trim()
    .split(/\s+/);
  return parts.every((part) => {
    if (part === "*") return true;
    const [, operator = "=", wanted] =
      /^(>=|<=|>|<|=)?(\d+\.\d+\.\d+)$/.exec(part) ?? [];
    if (!wanted) throw new Error("Unsupported version range " + range);
    const bound = numbers(wanted);
    const at = actual.findIndex((number, i) => number !== bound[i]);
    const order = at < 0 ? 0 : actual[at] - bound[at];
    return {
      ">=": order >= 0,
      "<=": order <= 0,
      ">": order > 0,
      "<": order < 0,
      "=": order === 0,
    }[operator];
  });
}

// Collects every { object_type, object_id } reference in an extension file.
function references(node, found = []) {
  if (!node || typeof node !== "object") return found;
  if (
    typeof node.object_type === "string" &&
    typeof node.object_id === "string"
  )
    found.push(node.object_type + ":" + node.object_id);
  for (const value of Object.values(node)) references(value, found);
  return found;
}

function categories(schemas) {
  const manifest = schemas.files.get(manifestType);
  const result = new Map();
  for (const field of Object.keys(manifest.properties).filter(
    (key) =>
      key.endsWith("_files") && !extensions.some(([, files]) => files === key)
  )) {
    const type = "OCF_" + field.slice(0, -6).toUpperCase() + "_FILE";
    const schema = schemas.files.get(type);
    if (!schema) throw new Error("Missing file schema for " + field);
    const filename = basename(new URL(schema.$id).pathname).replace(
      /File\.schema\.json$/,
      ".ocf.json"
    );
    result.set(type, { field, filename });
  }
  return result;
}

async function containedFile(root, filepath) {
  if (isAbsolute(filepath))
    throw new Error("Expected relative manifest path: " + filepath);
  const path = await realpath(join(root, filepath));
  const rel = relative(root, path);
  if (!rel || rel === ".." || rel.startsWith(".." + sep) || isAbsolute(rel))
    throw new Error("Path outside export: " + filepath);
  if (!(await stat(path)).isFile())
    throw new Error("Expected file: " + filepath);
  return path;
}

async function checkedFile(root, { filepath, md5: expected }) {
  const file = await containedFile(root, filepath);
  const bytes = await readFile(file);
  if (md5(bytes) !== expected.toLowerCase())
    throw new Error(filepath + " MD5 checksum mismatch");
  return { file, data: JSON.parse(bytes) };
}

// An extension is valid when the registry lists its exact id and version and
// has not rejected it. Returns warnings for entries that are not yet accepted.
async function verifyExtensions(root, manifest, schemas, objects, options) {
  const { get = fetchJson, registryDir, registryRef = "main" } = options;
  // The ref is resolved once, on the first read, so every file in a run comes
  // from one commit and packages without extensions stay offline.
  let commit;
  const load = async (path) => {
    if (registryDir)
      return JSON.parse(await readFile(join(registryDir, path), "utf8"));
    if (!commit) {
      commit = await resolveCommit(registryRepository, registryRef, get);
      options.reportCommit?.(commit);
    }
    return get(registryAt(commit) + path);
  };
  const everyDeclared = extensions.flatMap(([field]) => manifest[field] ?? []);
  const warnings = [];
  let index;
  for (const [field, filesField, dir, namespace] of extensions) {
    const declared = manifest[field] ?? [];
    const files = (manifest[filesField] ?? []).map((entry) => ({
      ...entry,
      path: relative(root, resolve(root, entry.filepath)).split(sep).join("/"),
    }));
    if (!declared.length && !files.length) continue;
    index ??= await load("registry.json");
    if (!/^1\./.test(index.version) || !Array.isArray(index.profiles))
      throw new Error("Unsupported extension registry " + index.version);
    for (const { id, version } of declared) {
      const name = id + " " + version;
      const row = index.profiles.find(
        (row) => row.id === id && row.version === version
      );
      if (!id.startsWith(namespace) || !row)
        throw new Error(field + " declares unregistered extension " + name);
      if (row.status === "rejected")
        throw new Error(name + " was rejected by the extension registry");
      if (!["accepted", "vendor"].includes(row.status)) {
        const by = row.superseded_by;
        const successor = by && (by.ocf ? "OCF " : by.id + " ") + by.version;
        warnings.push(
          name +
            " has registry status " +
            row.status +
            (successor ? ", superseded by " + successor : "")
        );
      }
      for (const range of [">=" + row.min_ocf_version, row.requires_ocf])
        if (!satisfies(manifest.ocf_version, range))
          throw new Error(name + " requires OCF " + range);
      for (const needed of row.requires_profiles ?? [])
        if (
          !everyDeclared.some(
            (other) =>
              other.id === needed.id && satisfies(other.version, needed.version)
          )
        )
          throw new Error(
            name + " requires " + needed.id + " " + needed.version
          );
      // Normalize the schema path against a registry URL to catch escapes.
      const base = registryAt("main");
      const url = new URL(row.schema, base).href;
      if (!url.startsWith(base))
        throw new Error("Extension schema outside the registry: " + row.schema);
      const schema = await load(url.slice(base.length));
      const own = files.filter((file) => file.path.startsWith(dir + id + "/"));
      if (!own.length) throw new Error(name + " has no " + filesField);
      for (const entry of own) {
        entry.checked = true;
        const { file, data } = await checkedFile(root, entry);
        schemas.checkExtension(schema, data, file);
        const missing = references(data).find((key) => !objects.has(key));
        if (missing)
          throw new Error(
            entry.filepath + " references missing object " + missing
          );
      }
    }
    const stray = files.find((file) => !file.checked);
    if (stray)
      throw new Error(
        stray.filepath + " does not belong to a declared extension"
      );
  }
  return warnings;
}

export async function verifyDirectory(dir, schemas, options = {}) {
  const root = await realpath(dir);
  const path = await containedFile(root, manifestName);
  const manifest = JSON.parse(await readFile(path, "utf8"));
  schemas.checkFile(manifestType, manifest, path);
  const objects = new Set(["ISSUER:" + manifest.issuer.id]);
  for (const [type, { field }] of categories(schemas)) {
    for (const entry of manifest[field] ?? []) {
      const { file, data } = await checkedFile(root, entry);
      schemas.checkFile(type, data, file);
      for (const item of data.items)
        objects.add(item.object_type + ":" + item.id);
    }
  }
  return verifyExtensions(root, manifest, schemas, objects, options);
}

async function inputs(target, issuer) {
  if (target === "-" || !(await stat(target)).isDirectory()) return [target];
  const issuerPath = await realpath(issuer);
  const files = [];
  for (const entry of await readdir(target, { withFileTypes: true })) {
    if (!entry.isFile() || !/\.jsonl?$/i.test(entry.name)) continue;
    const path = join(target, entry.name);
    if ((await realpath(path)) !== issuerPath) files.push(path);
  }
  return files.sort();
}

export async function exportRecords(target, options, schemas) {
  const { issuer: issuerFile, out, "as-of": asOf } = options;
  if (!issuerFile || !out || !asOf)
    throw new Error(
      "export requires --issuer FILE --as-of YYYY-MM-DD --out DIR"
    );
  const destination = resolve(out);
  // Publishing by rename keeps a failed export from leaving half-written files.
  const existing = await lstat(destination).catch((error) => {
    if (error.code !== "ENOENT") throw error;
  });
  if (
    existing &&
    (!existing.isDirectory() || (await readdir(destination)).length)
  )
    throw new Error("Output must be a new or empty directory: " + out);

  const issuer = JSON.parse(await readFile(issuerFile, "utf8"));
  const manifestSchema = schemas.files.get(manifestType);
  const manifest = {
    file_type: manifestType,
    ocf_version: schemas.manifestVersion(),
    issuer,
    as_of: asOf,
    generated_at: new Date().toISOString(),
  };
  const groups = new Map();
  const fileCategories = categories(schemas);
  for (const file of await inputs(target, issuerFile)) {
    for (const { data, source } of await records(file, options.format)) {
      schemas.validate(data, source);
      const type = schemas.routes.get(data.object_type);
      if (!fileCategories.has(type))
        throw new Error(
          source + " cannot place " + data.object_type + " in an items file"
        );
      if (!groups.has(type)) groups.set(type, []);
      groups.get(type).push(data);
    }
  }
  await mkdir(dirname(destination), { recursive: true });
  const staged = await mkdtemp(join(dirname(destination), ".ocf-export-"));
  try {
    for (const [type, { field, filename }] of fileCategories) {
      const required = manifestSchema.required.includes(field);
      const needsFile =
        required && manifestSchema.properties[field].minItems > 0;
      if (groups.has(type) || needsFile) {
        const items = groups.get(type) ?? [];
        const bytes = serialized({ file_type: type, items });
        await writeFile(join(staged, filename), bytes);
        manifest[field] = [{ filepath: "./" + filename, md5: md5(bytes) }];
      } else if (required) manifest[field] = [];
    }
    await writeFile(join(staged, manifestName), serialized(manifest));
    await verifyDirectory(staged, schemas);
    await rename(staged, destination);
  } finally {
    await rm(staged, { recursive: true, force: true });
  }
}
