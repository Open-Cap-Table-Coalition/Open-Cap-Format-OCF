import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { remoteSchemas } from "./remote.mjs";
import {
  buildSchemaRegistry,
  isBackwardsCompatibleWrapper,
} from "../build/SchemaComposer.js";
import { readExtensionSchema } from "../build/ExtensionSchema.js";
import { buildObjectTypeSchemaMap } from "../build/ObjectTypeSchemaMap.js";
import {
  errorsOf,
  fileSchemasOf,
  ocfAjv,
  ocfValidator,
} from "../build/OcfValidator.js";
import { rebaseRefs } from "../build/RefRebase.js";
import { dereferenceSchema } from "../build/SchemaDereferencer.js";

export async function localSchemas(root, prefix = "") {
  const schemas = {};
  for (const entry of await readdir(join(root, prefix), {
    withFileTypes: true,
  })) {
    const path = prefix + entry.name;
    if (entry.isDirectory())
      Object.assign(schemas, await localSchemas(root, path + "/"));
    if (entry.isFile() && path.endsWith(".schema.json"))
      schemas[path] = JSON.parse(await readFile(join(root, path), "utf8"));
  }
  return schemas;
}

export async function loadSchemas(options, reportSha) {
  const selected = ["schema-dir", "schema-ref", "ocf-version"].filter(
    (name) => options[name] !== undefined
  );
  if (selected.length > 1)
    throw new Error(
      "Choose one schema source: --schema-dir, --ocf-version, or --schema-ref"
    );
  if (selected.includes("schema-ref") || selected.includes("ocf-version"))
    return remoteSchemas(options, reportSha);
  if (options["schema-dir"]) return localSchemas(options["schema-dir"]);
  return JSON.parse(
    await readFile(new URL("../build/schemas.json", import.meta.url), "utf8")
  );
}

// The CLI validates with the repository's validator (OcfValidator.ts), so a
// file or a record is valid here exactly when it is valid there. It reports
// every error, and reads only an object's own properties.
const AJV = { allErrors: true, ownProperties: true };

// Refuses `source` if anything is wrong with it, one problem a line.
function fail(problems, source) {
  if (!problems.length) return;
  const errors = problems.map(({ at, keyword, message }) => ({
    source,
    path: at,
    keyword,
    message,
  }));
  throw Object.assign(
    new Error(
      errors
        .map((e) => [source, e.path, e.message].filter(Boolean).join(" "))
        .join("\n")
    ),
    { errors }
  );
}
function check(validate, data, source) {
  if (!validate(data)) fail(errorsOf(validate), source);
}

export function catalog(schemas) {
  const all = Object.values(schemas);
  const registry = buildSchemaRegistry(all);
  const partition = (name) =>
    Object.entries(schemas)
      .filter(([path]) => path.startsWith(name + "/"))
      .map(([, schema]) => schema);
  const types = schemas["enums/ObjectType.schema.json"]?.enum;
  if (!types)
    throw new Error("Schema source is missing enums/ObjectType.schema.json");
  const ids = buildObjectTypeSchemaMap(partition("objects"), types, {
    registry,
  });
  const validator = ocfValidator(all, AJV);
  function objectSchema(type) {
    if (typeof type !== "string" || !Object.hasOwn(ids, type))
      throw new Error("Unknown object_type: " + JSON.stringify(type));
    return registry[ids[type]];
  }
  const files = fileSchemasOf(all);
  const routes = new Map();
  const base = files.get("OCF_MANIFEST_FILE").$id.replace(/files\/[^/]+$/, "");
  const rebaseExtension = (schema) => rebaseRefs(schema, base);
  for (const [fileType, schema] of files) {
    const items = schema.properties.items?.items;
    if (!items) continue;
    const members = (items.oneOf ?? items.anyOf ?? [items]).map(
      (item) => registry[item.$ref]
    );
    const memberTypes = buildObjectTypeSchemaMap(members, types, { registry });
    for (const type of Object.keys(memberTypes)) routes.set(type, fileType);
  }
  return {
    files,
    manifestVersion() {
      const rule = files.get("OCF_MANIFEST_FILE").properties.ocf_version;
      // Older prereleases list recognized versions in chronological order.
      const version = rule.const ?? (registry[rule.$ref] ?? rule).enum?.at(-1);
      if (!version)
        throw new Error(
          "Cannot determine the export version from the manifest schema"
        );
      return version;
    },
    routes,
    // Checks a file as the type it is listed or named as. A file that says
    // it is another type is not that type's file, however valid.
    checkFile(expectedType, data, source) {
      if (!files.has(expectedType))
        throw new Error(source + " unknown file type " + expectedType);
      const named =
        data && typeof data === "object" && !Array.isArray(data)
          ? data.file_type
          : expectedType;
      fail(
        named === expectedType
          ? validator.check(data)
          : [
              {
                at: "/file_type",
                keyword: "const",
                message:
                  "must be equal to constant: " + JSON.stringify(expectedType),
              },
            ],
        source
      );
    },
    objectTypes: types,
    // Identifies an object for reference lookups. A compatibility wrapper
    // stands for the schema it wraps, so a record stored under the older or
    // newer name of its type is found by a reference that uses the other.
    referenceKey(type, id) {
      const schema = Object.hasOwn(ids, type) ? registry[ids[type]] : undefined;
      const kind = isBackwardsCompatibleWrapper(schema)
        ? schema.allOf[0].$ref
        : schema?.$id ?? type;
      return JSON.stringify([schema ? "core" : "extension", kind, id]);
    },
    // What an extension's schema declares. Refuses a schema that does not
    // follow the approved patterns, naming every place it does not.
    extensionRecords(schema) {
      const records = readExtensionSchema(rebaseExtension(schema), registry);
      if (records.violations.length)
        throw new Error(records.violations.join("\n"));
      return records;
    },
    // Only the compiler for extension payloads sees the package's extension names.
    compileExtension(schema, extensionTypes = [], records) {
      const objectType = "enums/ObjectType.schema.json";
      // A fresh compiler: different registries may reuse a profile $id.
      const compiler = ocfAjv(
        Object.values({
          ...schemas,
          [objectType]: {
            ...schemas[objectType],
            enum: [...types, ...extensionTypes],
          },
        }),
        AJV
      );
      const rebased = rebaseExtension(schema);
      if (!records) {
        const validate = compiler.compile(rebased);
        return (data, source) => check(validate, data, source);
      }
      compiler.addSchema(rebased, records.root);
      const validate = compiler.getSchema(records.root);
      const locations = records.locations.map((location) => ({
        ...location,
        matches: compiler.getSchema(location.uri),
      }));
      return (data, source, index) => {
        check(validate, data, source);
        const indexed = new Set();
        for (const { field, types, matches } of locations) {
          const rows = field === null ? [data] : data?.[field];
          if (!Array.isArray(rows)) continue;
          for (const row of rows)
            if (
              !indexed.has(row) &&
              types.has(row?.object_type) &&
              typeof row.id === "string" &&
              matches(row)
            ) {
              index(row.object_type, row.id);
              indexed.add(row);
            }
        }
      };
    },
    // Checks data against a schema that stands alone, such as the extension
    // registry's schema for its own index.
    compileStandalone(schema) {
      const validate = ocfAjv([], AJV).compile(schema);
      return (data, source) => check(validate, data, source);
    },
    describe: (type) => dereferenceSchema(objectSchema(type), registry),
    validate(data, source) {
      fail(validator.checkObject(data), source);
    },
  };
}
