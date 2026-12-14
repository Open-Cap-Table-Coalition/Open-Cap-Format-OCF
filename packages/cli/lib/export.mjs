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
import semver from "semver";
import { records } from "./input.mjs";
import { fetchJson, resolveCommit } from "./remote.mjs";

export const manifestType = "OCF_MANIFEST_FILE";
export const manifestName = "Manifest.ocf.json";
export const md5 = (bytes) => createHash("md5").update(bytes).digest("hex");
export const serialized = (data) => JSON.stringify(data, null, 2) + "\n";
function parsed(bytes, name) {
  try {
    return JSON.parse(bytes);
  } catch (error) {
    throw new Error(name + " is not valid JSON: " + error.message);
  }
}
const registryRepository = "Open-Cap-Table-Coalition/OCF-Extensions-DRAFT";
const registryAt = (ref) =>
  "https://raw.githubusercontent.com/" + registryRepository + "/" + ref + "/";
// Manifest declarations, their file lists, package directory, and namespace.
const extensions = [
  ["profiles", "profile_files", "profiles", "ocf."],
  ["vendor_extensions", "vendor_extension_files", "vendor", "com."],
];
// Registry ranges compare release numbers only: 1.3.0-alpha+main satisfies >=1.3.0.
const release = (version) => version.split(/[-+]/, 1)[0];
function satisfies(version, range) {
  if (!range || !/^[0-9><=\s.*-]+$/.test(range) || !semver.validRange(range))
    throw new Error("Unsupported version range " + range);
  // The registry range grammar also permits numeric prereleases on bounds.
  const bounds = range.replace(/(\d+\.\d+\.\d+)-[\d.-]+/g, "$1");
  return semver.satisfies(release(version), bounds);
}

// References can appear anywhere in a validated extension payload.
function references(node, found = []) {
  if (!node || typeof node !== "object") return found;
  if (
    typeof node.object_type === "string" &&
    typeof node.object_id === "string"
  )
    found.push([node.object_type, node.object_id]);
  for (const value of Object.values(node)) references(value, found);
  return found;
}

export function categories(schemas) {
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

export async function checkedFile(root, { filepath, md5: expected }) {
  const file = await containedFile(root, filepath);
  const bytes = await readFile(file);
  if (md5(bytes) !== expected.toLowerCase())
    throw new Error(filepath + " MD5 checksum mismatch");
  return { file, data: parsed(bytes, filepath) };
}

// Check every payload under the reserved directory, including nested files.
async function checkInventory(root, schemas, dir, filesField, listed) {
  // The directory is reserved once the manifest schema has its file list.
  if (!schemas.files.get(manifestType).properties[filesField]) return;
  const path = join(root, dir);
  const info = await lstat(path).catch((error) => {
    if (error.code !== "ENOENT") throw error;
  });
  if (!info) return;
  if (!info.isDirectory())
    throw new Error("Expected extension directory: " + dir);
  async function walk(prefix) {
    for (const entry of await readdir(join(root, prefix), {
      withFileTypes: true,
    })) {
      const file = prefix + "/" + entry.name;
      // Ownership is decided by where a file is listed, so it must be there.
      if (entry.isSymbolicLink())
        throw new Error("Symbolic link in extension directory: " + file);
      if (entry.isDirectory()) await walk(file);
      else if (!listed.has(file))
        throw new Error(file + " is not listed in " + filesField);
    }
  }
  await walk(dir);
}

// The listed files of one kind of extension. Each sits in the folder of an
// extension its own list declares: <directory>/<id>/<file>.
function ownedFiles(root, manifest, [field, filesField, dir]) {
  const declared = new Set((manifest[field] ?? []).map(({ id }) => id));
  return (manifest[filesField] ?? []).map((entry) => {
    const path = relative(root, resolve(root, entry.filepath))
      .split(sep)
      .join("/");
    const [folder, id, filename] = path.split("/");
    if (folder !== dir || !declared.has(id) || !filename)
      throw new Error(
        entry.filepath + " does not belong to a declared extension"
      );
    return { entry, id, path };
  });
}

async function extensionFiles(root, manifest, schemas) {
  const groups = new Map();
  for (const [field, , , namespace] of extensions) {
    for (const { id, version } of manifest[field] ?? []) {
      if (groups.has(id)) throw new Error("Duplicate extension ID: " + id);
      if (!id.startsWith(namespace))
        throw new Error(
          field + ' IDs must start with "' + namespace + '": ' + id
        );
      groups.set(id, { field, id, version, files: [] });
    }
  }
  for (const extension of extensions) {
    const [field, filesField, dir] = extension;
    const listed = new Set();
    for (const { entry, id, path } of ownedFiles(root, manifest, extension)) {
      groups.get(id).files.push(entry);
      listed.add(path);
    }
    for (const { id, version } of manifest[field] ?? []) {
      if (!groups.get(id).files.length)
        throw new Error(id + " " + version + " has no " + filesField);
    }
    await checkInventory(root, schemas, dir, filesField, listed);
  }
  return groups;
}

// An extension is valid when the registry lists its exact id and version and
// has not rejected it. Returns warnings for entries that are not yet accepted.
async function verifyExtensions(
  root,
  manifest,
  schemas,
  groups,
  objects,
  options
) {
  const { get = fetchJson, registryDir, registryRef = "main" } = options;
  const registryRoot =
    registryDir === undefined ? undefined : await realpath(registryDir);
  // The ref is resolved once, on the first read, so every file in a run comes
  // from one commit and packages without extensions stay offline.
  let commit;
  const load = async (path) => {
    if (registryRoot !== undefined) {
      const file = await containedFile(registryRoot, path, "registry");
      return parsed(await readFile(file, "utf8"), path);
    }
    if (!commit) {
      commit = await resolveCommit(registryRepository, registryRef, get);
      options.reportCommit?.(commit);
    }
    return get(registryAt(commit) + path);
  };
  const warnings = [];
  const loaded = [];
  // Core object types, then those of each included extension.
  const coreTypes = new Set(schemas.objectTypes);
  const owners = new Map();
  // How each extension type name is looked up: as a type of its extension, or
  // as the core type it was promoted to.
  const extensionKeys = new Map();
  function referenceKey(type, id) {
    const key = extensionKeys.get(type);
    if (!key) return schemas.referenceKey(type, id);
    return key.core
      ? schemas.referenceKey(key.core, id)
      : JSON.stringify(["extension", key.id, key.name, id]);
  }
  // The declared extensions each one requires.
  const requires = new Map();
  const index = await load("registry.json");
  // The registry publishes the schema of its index beside it. The index is
  // checked against it before anything is read from the index.
  schemas.compileStandalone(await load("registry.schema.json"))(
    index,
    "registry.json"
  );
  if (!/^1\./.test(index?.version) || !Array.isArray(index.profiles))
    throw new Error("Unsupported extension registry " + index?.version);
  for (const { field, id, version, files } of groups.values()) {
    const name = id + " " + version;
    const row = index.profiles.find(
      (row) => row.id === id && row.version === version
    );
    if (!row)
      throw new Error(field + " declares unregistered extension " + name);
    // Registry format 1 requires every row field read below. They are checked
    // here as well, because a registry can loosen the schema it publishes.
    const dependency = (needed) =>
      typeof needed?.id === "string" && typeof needed.version === "string";
    const invalid = ["status", "schema", "requires_ocf", "min_ocf_version"]
      .filter((key) => typeof row[key] !== "string")
      .concat(
        Array.isArray(row.requires_profiles) &&
          row.requires_profiles.every(dependency)
          ? []
          : ["requires_profiles"]
      );
    if (invalid.length)
      throw new Error(
        "Registry row " +
          name +
          " has no valid " +
          invalid.join(", ") +
          ", which registry format 1 requires"
      );
    if (row.status === "rejected")
      throw new Error(name + " was rejected by the extension registry");
    if (row.status !== "accepted") {
      const by = row.superseded_by;
      const successor = by && (by.ocf ? "OCF " : by.id + " ") + by.version;
      const status =
        name +
        " has registry status " +
        row.status +
        (successor ? ", superseded by " + successor : "");
      if (options.acceptedOnly)
        throw new Error(status + "; --accepted-only requires accepted");
      if (row.status !== "vendor") warnings.push(status);
    }
    // The registry's version pattern allows what semver does not, such as
    // leading zeros.
    if (!semver.valid(release(row.min_ocf_version)))
      throw new Error(
        name + " has unsupported min_ocf_version " + row.min_ocf_version
      );
    if (
      !semver.gte(release(manifest.ocf_version), release(row.min_ocf_version))
    )
      throw new Error(name + " requires OCF >=" + row.min_ocf_version);
    if (!satisfies(manifest.ocf_version, row.requires_ocf))
      throw new Error(name + " requires OCF " + row.requires_ocf);
    for (const needed of row.requires_profiles) {
      if (field === "profiles" && !needed.id.startsWith("ocf."))
        throw new Error(
          name + " cannot depend on vendor extension " + needed.id
        );
      const other = groups.get(needed.id);
      if (!other || !satisfies(other.version, needed.version))
        throw new Error(name + " requires " + needed.id + " " + needed.version);
    }
    requires.set(
      id,
      row.requires_profiles.map((needed) => needed.id)
    );
    // Normalize the schema path against a registry URL to catch escapes.
    const base = registryAt("main");
    const url = new URL(row.schema, base).href;
    if (!url.startsWith(base))
      throw new Error("Extension schema outside the registry: " + row.schema);
    const schema = await load(url.slice(base.length));
    const records = schemas.extensionRecords(schema);
    // A graduation pointer names the types its OCF release promoted. From
    // that release on, each is one type with the core type of that name
    // (OCIP-0001 §5, §9). A pointer that names none promoted fields only.
    const graduation = row.superseded_by;
    const promoted = new Set(
      graduation?.ocf &&
      semver.valid(release(graduation.version)) &&
      semver.gte(release(manifest.ocf_version), release(graduation.version))
        ? graduation.object_types
        : []
    );
    for (const type of records.names) {
      if (owners.has(type) || (coreTypes.has(type) && !promoted.has(type)))
        throw new Error(name + " redefines object type " + type);
      owners.set(type, id);
      // The names of a renamed record identify the same records. If one of
      // them is a promoted core type, they are all that type, so they cannot
      // be the names of two.
      const current = records.aliases.get(type) ?? type;
      const cores = [...records.names].filter(
        (other) =>
          coreTypes.has(other) &&
          (records.aliases.get(other) ?? other) === current
      );
      if (new Set(cores.map((core) => schemas.referenceKey(core, ""))).size > 1)
        throw new Error(
          name +
            " gives one record the names of different core object types: " +
            cores.join(", ")
        );
      if (!coreTypes.has(type))
        extensionKeys.set(
          type,
          cores.length ? { core: cores[0] } : { id, name: current }
        );
    }
    loaded.push({ files, schema, records, row });
  }
  // A dependency that leads back to the extension that declared it never
  // resolves (OCIP-0001 §10). Each extension is walked once: one whose
  // dependencies are known to end is not walked again.
  const settled = new Set();
  const visit = (id, path) => {
    if (settled.has(id)) return;
    const at = path.indexOf(id);
    if (at >= 0)
      throw new Error(
        "Circular requires_profiles dependency: " +
          [...path.slice(at), id].join(" → ")
      );
    path.push(id);
    for (const next of requires.get(id) ?? []) visit(next, path);
    path.pop();
    settled.add(id);
  };
  for (const start of requires.keys()) visit(start, []);
  // References in an extension file may name core objects and the objects of
  // any included extension, so every file is read before references are checked.
  const found = [];
  for (const { files, schema, records, row } of loaded) {
    for (const type of records.namedReferences) {
      if (coreTypes.has(type)) continue;
      const owner = owners.get(type);
      if (!owner)
        throw new Error(row.id + " references undeclared object type " + type);
      if (
        owner !== row.id &&
        !row.requires_profiles.some((dependency) => dependency.id === owner)
      )
        throw new Error(
          row.id +
            " must list " +
            owner +
            " in requires_profiles for object type " +
            type
        );
    }
    const validate = schemas.compileExtension(
      schema,
      extensionKeys.keys(),
      records
    );
    for (const entry of files) {
      const { file, data } = await checkedFile(root, entry);
      validate(data, file, (type, id) => {
        const key = referenceKey(type, id);
        if (objects.has(key))
          throw new Error(
            entry.filepath + " duplicate object " + type + ":" + id
          );
        objects.add(key);
      });
      found.push([entry.filepath, references(data)]);
    }
  }
  for (const [filepath, pairs] of found) {
    const missing = pairs.find(
      ([type, id]) => !objects.has(referenceKey(type, id))
    );
    if (missing)
      throw new Error(
        filepath + " references missing object " + missing.join(":")
      );
  }
  return warnings;
}

export function checkExtensionOptions({
  includeExtensions,
  acceptedOnly,
  registryDir,
  registryRef,
}) {
  if (registryDir !== undefined && registryRef !== undefined)
    throw new Error(
      "Choose one registry source: --registry-dir or --registry-ref"
    );
  if (
    !includeExtensions &&
    (registryDir !== undefined || registryRef !== undefined)
  )
    throw new Error("Registry source options require --include-extensions");
  if (acceptedOnly && !includeExtensions)
    throw new Error("--accepted-only requires --include-extensions");
}

export async function verifyDirectory(dir, schemas, options = {}) {
  checkExtensionOptions(options);
  const root = await realpath(dir);
  const path = await containedFile(root, manifestName);
  const manifest = parsed(await readFile(path, "utf8"), manifestName);
  schemas.checkFile(manifestType, manifest, path);
  const groups = options.includeExtensions
    ? await extensionFiles(root, manifest, schemas)
    : undefined;
  const objects = groups?.size
    ? new Set([schemas.referenceKey("ISSUER", manifest.issuer.id)])
    : undefined;
  for (const [type, { field }] of categories(schemas)) {
    for (const entry of manifest[field] ?? []) {
      const { file, data } = await checkedFile(root, entry);
      schemas.checkFile(type, data, file);
      if (objects)
        for (const { object_type, id } of data.items) {
          // Two records with one type and ID leave a reference ambiguous.
          const key = schemas.referenceKey(object_type, id);
          if (objects.has(key))
            throw new Error(
              entry.filepath + " duplicate object " + object_type + ":" + id
            );
          objects.add(key);
        }
    }
  }
  if (objects)
    return verifyExtensions(root, manifest, schemas, groups, objects, options);
  // The checks that need no registry still apply: each listed file belongs to
  // a declared extension, nothing unlisted sits in the extension directories,
  // and the listed files pass the containment, checksum, and JSON checks.
  const listed = extensions.map((extension) =>
    ownedFiles(root, manifest, extension)
  );
  for (const [index, [, filesField, dir]] of extensions.entries())
    await checkInventory(
      root,
      schemas,
      dir,
      filesField,
      new Set(listed[index].map(({ path }) => path))
    );
  for (const { entry } of listed.flat()) await checkedFile(root, entry);
  // A declared extension that was not checked is reported, not passed over.
  return extensions.flatMap(([field]) =>
    (manifest[field] ?? []).map(
      ({ id, version }) =>
        id +
        " " +
        version +
        " was not checked against the extension registry; pass --include-extensions"
    )
  );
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
  await checkDestination(out);
  const issuer = JSON.parse(await readFile(issuerFile, "utf8"));
  const rows = [];
  for (const file of await inputs(target, issuerFile))
    for (const row of await records(file, options.format)) rows.push(row);
  return writePackage(out, { issuer, asOf, rows }, schemas);
}

export async function checkDestination(out) {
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
  return destination;
}

// Writes a package of the issuer and the records { data, source } to a new or
// empty directory. It is published by rename only once it validates.
export async function writePackage(out, { issuer, asOf, rows }, schemas) {
  const destination = await checkDestination(out);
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
  for (const { data, source } of rows) {
    schemas.validate(data, source);
    const type = schemas.routes.get(data.object_type);
    if (!fileCategories.has(type))
      throw new Error(
        source + " cannot place " + data.object_type + " in an items file"
      );
    if (!groups.has(type)) groups.set(type, []);
    groups.get(type).push(data);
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
