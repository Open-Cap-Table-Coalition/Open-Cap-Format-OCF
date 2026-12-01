import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { remoteSchemas } from "./remote.mjs";
import Ajv from "ajv";
import addFormats from "ajv-formats";
import {
  buildSchemaRegistry,
  isBackwardsCompatibleWrapper,
  objectTypeValues,
  STABILITY_KEYWORD,
  STABILITY_LEVELS,
  VERSION_DISPATCHER_KEYWORD,
} from "../build/SchemaComposer.js";
import { buildObjectTypeSchemaMap } from "../build/ObjectTypeSchemaMap.js";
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

function schemaCompiler(schemas) {
  const ajv = new Ajv({
    schemas: Object.values(schemas),
    allErrors: true,
    strictTypes: false,
    ownProperties: true,
  });
  ajv.addKeyword({
    keyword: STABILITY_KEYWORD,
    metaSchema: { enum: [...STABILITY_LEVELS] },
  });
  ajv.addKeyword({
    keyword: VERSION_DISPATCHER_KEYWORD,
    metaSchema: { type: "boolean" },
  });
  addFormats(ajv);
  return ajv;
}

export function catalog(schemas) {
  const registry = buildSchemaRegistry(Object.values(schemas));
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
  const ajv = schemaCompiler(schemas);
  function objectSchema(type) {
    if (typeof type !== "string" || !Object.hasOwn(ids, type))
      throw new Error("Unknown object_type: " + JSON.stringify(type));
    return registry[ids[type]];
  }
  function check(validate, data, source) {
    if (validate(data)) return;
    const errors = validate.errors.map(
      ({ instancePath, keyword, params, message }) => {
        const property = params.missingProperty ?? params.additionalProperty;
        const path =
          property === undefined
            ? instancePath
            : instancePath +
              "/" +
              property.replaceAll("~", "~0").replaceAll("/", "~1");
        return { source, path, keyword, message };
      }
    );
    throw Object.assign(
      new Error(
        errors
          .map((e) => [source, e.path, e.message].filter(Boolean).join(" "))
          .join("\n")
      ),
      { errors }
    );
  }
  const files = new Map(
    partition("files").map((schema) => [
      schema.properties.file_type.const,
      schema,
    ])
  );
  const routes = new Map();
  const rebaseExtension = (schema) =>
    rebaseRefs(
      schema,
      files.get("OCF_MANIFEST_FILE").$id.replace(/files\/[^/]+$/, "")
    );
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
    checkFile(expectedType, data, source) {
      const schema = files.get(expectedType);
      if (!schema)
        throw new Error(source + " unknown file type " + expectedType);
      check(ajv.getSchema(schema.$id), data, source);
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
    // The object types an extension schema defines: those of records with an
    // id of their own. A reference narrowed to one type defines nothing.
    extensionTypes(schema) {
      schema = rebaseExtension(schema);
      const found = new Set();
      // Resolve local allOf references in this profile only. Two registries
      // can publish different schemas with the same $id in successive runs.
      let localRefs;
      const rootId = new URL(
        schema.$id || "",
        "https://extension.invalid/schema"
      ).href;
      function parent(ref) {
        if (Object.hasOwn(registry, ref)) return registry[ref];
        localRefs ??= schemaCompiler(schemas).addSchema(schema, rootId);
        return localRefs.getSchema(new URL(ref, rootId).href)?.schema;
      }
      // allOf applies each member to the same record. A core parent can
      // supply its id, but its discriminator belongs to the core catalog.
      function recordParts(node, parts, seen, core = false) {
        if (!node || typeof node !== "object" || seen.has(node)) return;
        seen.add(node);
        parts.push({ node, core });
        for (const member of node.allOf ?? []) {
          if (member.$ref) {
            recordParts(
              parent(member.$ref),
              parts,
              seen,
              core || Object.hasOwn(registry, member.$ref)
            );
          } else {
            recordParts(member, parts, seen, core);
          }
        }
      }
      const walk = (node) => {
        if (!node || typeof node !== "object") return;
        if (Array.isArray(node)) return node.forEach(walk);
        const parts = [];
        recordParts(node, parts, new Set());
        const local = parts
          .filter((part) => !part.core)
          .map((part) => part.node);
        if (parts.some((part) => part.node.properties?.id)) {
          const rules = local
            .map((part) => objectTypeValues(part.properties?.object_type))
            .filter((values) => values.length);
          for (const type of rules[0] ?? [])
            if (rules.every((values) => values.includes(type))) found.add(type);
        }
        for (const part of local) walkChildren(part);
      };
      const visited = new Set();
      const walkChildren = (node) => {
        if (visited.has(node)) return;
        visited.add(node);
        // Visit draft-07 subschemas that can describe records. Predicates
        // (not, if) and literal data (examples, const) do not declare types.
        for (const map of [
          node.properties,
          node.patternProperties,
          node.definitions,
          node.$defs,
          node.dependencies,
        ])
          Object.values(map ?? {}).forEach(walk);
        for (const child of [
          node.anyOf,
          node.oneOf,
          node.items,
          node.additionalItems,
          node.contains,
          node.additionalProperties,
          node.then,
          node.else,
        ])
          walk(child);
      };
      walk(schema);
      return [...found];
    },
    // Extension schemas come from the registry and refer to core types on the
    // main branch. Those references are pointed at the selected schemas. In
    // extension files, references may also name the given extension types.
    compileExtension(schema, extensionTypes = []) {
      const objectType = "enums/ObjectType.schema.json";
      const validate = schemaCompiler({
        ...schemas,
        [objectType]: {
          ...schemas[objectType],
          enum: [...types, ...extensionTypes],
        },
      }).compile(rebaseExtension(schema));
      return (data, source) => check(validate, data, source);
    },
    // Checks data against a schema that stands alone, such as the extension
    // registry's schema for its own index.
    compileStandalone(schema) {
      const validate = schemaCompiler({}).compile(schema);
      return (data, source) => check(validate, data, source);
    },
    describe: (type) => dereferenceSchema(objectSchema(type), registry),
    validate(data, source) {
      let schema;
      try {
        schema = objectSchema(data?.object_type);
      } catch (error) {
        throw new Error(source + " /object_type " + error.message);
      }
      check(ajv.getSchema(schema.$id), data, source);
    },
  };
}
