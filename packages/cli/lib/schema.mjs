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
      // The schemas applied to one record: the node, the target of its $ref
      // (Ajv applies the keywords beside one), and its allOf members. A core
      // parent can supply the id, but its discriminator belongs to the core
      // catalog.
      function recordParts(node, parts, seen, core = false) {
        if (!node || typeof node !== "object" || seen.has(node)) return;
        seen.add(node);
        parts.push({ node, core });
        if (typeof node.$ref === "string")
          recordParts(
            parent(node.$ref),
            parts,
            seen,
            core || Object.hasOwn(registry, node.$ref)
          );
        for (const member of node.allOf ?? [])
          recordParts(member, parts, seen, core);
      }
      // The values each schema applied to an object_type allows.
      function typeRules(rule, inherited = new Set()) {
        const parts = [];
        recordParts(rule, parts, new Set());
        let alternatives = [[]];
        for (const { node, core } of parts) {
          if (core) continue;
          const values = objectTypeValues(node);
          if (values.length)
            alternatives = alternatives.map((rules) => [...rules, values]);
          if (inherited.has(node)) continue;
          const seen = new Set(inherited);
          for (const part of parts) seen.add(part.node);
          for (const branch of [node.anyOf, node.oneOf]) {
            if (branch === undefined) continue;
            const choices = [branch]
              .flat()
              .flatMap((choice) => typeRules(choice, seen));
            if (choices.length)
              alternatives = alternatives.flatMap((rules) =>
                choices.map((choice) => [...rules, ...choice])
              );
          }
        }
        return alternatives;
      }
      // anyOf, oneOf, then, and else also apply to the same record, so each
      // branch is read together with the parts around it.
      const record = (node, outer = []) => {
        const parts = [...outer];
        recordParts(node, parts, new Set(outer.map((part) => part.node)));
        const local = parts.filter((part) => !part.core);
        const choices = ["anyOf", "oneOf", "then", "else"];
        if (
          parts.some((part) => part.node.properties?.id) &&
          !parts
            .slice(outer.length)
            .some(
              ({ node: part, core }) =>
                !core && choices.some((choice) => part[choice] !== undefined)
            )
        ) {
          const rules = local
            .map((part) => typeRules(part.node.properties?.object_type))
            .filter((alternatives) =>
              alternatives.some((alternative) => alternative.length)
            );
          let combinations = [[]];
          for (const alternatives of rules)
            combinations = combinations.flatMap((combination) =>
              alternatives.map((alternative) => [
                ...combination,
                ...alternative,
              ])
            );
          for (const combination of combinations)
            for (const type of combination[0] ?? [])
              if (combination.every((values) => values.includes(type)))
                found.add(type);
        }
        for (const { node: part, core } of parts.slice(outer.length)) {
          if (core) continue;
          for (const keyword of choices) {
            const branch = part[keyword];
            if (branch === undefined) continue;
            for (const choice of [branch].flat()) record(choice, parts);
          }
          for (const [trigger, dependency] of Object.entries(
            part.dependencies ?? {}
          ))
            if (
              !Array.isArray(dependency) &&
              dependency &&
              typeof dependency === "object" &&
              parts.some(({ node: constraint }) =>
                constraint.required?.includes(trigger)
              )
            )
              record(dependency, parts);
          walkChildren(part);
        }
      };
      const walk = (node) =>
        Array.isArray(node) ? node.forEach(walk) : record(node);
      const visited = new Set();
      const walkChildren = (node) => {
        if (visited.has(node)) return;
        visited.add(node);
        // Visit draft-07 subschemas that describe other records. Predicates
        // (not, if) and literal data (examples, const) do not declare types.
        // Visit definitions through their $ref so the use site controls discovery.
        for (const map of [node.properties, node.patternProperties])
          Object.values(map ?? {}).forEach(walk);
        for (const child of [
          node.items,
          node.additionalItems,
          node.contains,
          node.additionalProperties,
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
