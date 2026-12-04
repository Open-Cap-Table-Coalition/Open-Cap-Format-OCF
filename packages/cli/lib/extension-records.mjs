// A payload can be a record itself, or contain named arrays of records.
// Only schemas at those locations declare names for the package reference index.
import {
  isBackwardsCompatibleWrapper,
  isVersionWrapper,
  objectTypeValues,
} from "../build/SchemaComposer.js";

const pointer = (key) =>
  encodeURIComponent(key.replaceAll("~", "~0").replaceAll("/", "~1"));
const isObject = (value) =>
  !!value && typeof value === "object" && !Array.isArray(value);

// OCF schemas do not use conditionals (DesignPatterns.md, Composition Rules).
// Only schema positions are read, so a property name or literal data that
// spells a keyword is not mistaken for one.
function rejectConditionals(node, uri) {
  if (!isObject(node)) return;
  for (const key of ["if", "then", "else"])
    if (Object.hasOwn(node, key))
      throw new Error(
        uri +
          "/" +
          key +
          " is a conditional; OCF schemas do not use if/then/else, so write a oneOf or anyOf rule instead"
      );
  if (isObject(node.dependencies))
    for (const [name, value] of Object.entries(node.dependencies))
      if (!Array.isArray(value))
        throw new Error(
          uri +
            "/dependencies/" +
            pointer(name) +
            " is a schema; a dependency must be a list of property names"
        );
  for (const key of ["properties", "patternProperties", "definitions", "$defs"])
    if (isObject(node[key]))
      for (const [name, value] of Object.entries(node[key]))
        rejectConditionals(value, uri + "/" + key + "/" + pointer(name));
  for (const key of [
    "additionalProperties",
    "additionalItems",
    "contains",
    "propertyNames",
    "not",
  ])
    rejectConditionals(node[key], uri + "/" + key);
  for (const key of ["items", "allOf", "anyOf", "oneOf"])
    if (Array.isArray(node[key]))
      node[key].forEach((value, i) =>
        rejectConditionals(value, uri + "/" + key + "/" + i)
      );
    else rejectConditionals(node[key], uri + "/" + key);
}

export function extensionRecords(schema, core, compiler) {
  const root = new URL(schema.$id ?? "", "https://extension.invalid/schema")
    .href;
  rejectConditionals(schema, root.split("#")[0] + "#");
  let local;
  // Ajv may resolve a chain of bare $refs directly to its last schema. Keep
  // the physical pointer so its children can also be validated independently.
  const pointers = new WeakMap();
  function indexPointers(node, uri) {
    if (!node || typeof node !== "object") return;
    pointers.set(node, uri);
    for (const [key, value] of Object.entries(node))
      indexPointers(value, uri + "/" + pointer(key));
  }
  const names = new Set();
  const aliases = new Map();
  const locations = [];

  // Keep the schema URI with each use site so relative references in bundled
  // schemas resolve against the nearest $id, including in a version dispatcher.
  function child(part, ...keys) {
    const node = keys.reduce((parent, key) => parent?.[key], part.node);
    const uri =
      part.uri +
      (part.uri.includes("#") ? "" : "#") +
      "/" +
      keys.map((key) => pointer(String(key))).join("/");
    return {
      node,
      uri,
      base: node?.$id ? new URL(node.$id, part.base).href : part.base,
      core: part.core,
    };
  }
  function resolve(part, ref) {
    const uri = new URL(ref, part.base).href;
    if (Object.hasOwn(core, uri))
      return { node: core[uri], uri, base: uri, core: true };
    if (!local) {
      indexPointers(schema, root.split("#")[0] + "#");
      local = compiler().addSchema(schema, root);
    }
    const validate = local.getSchema(uri);
    if (!validate) throw new Error("Unknown extension schema reference " + uri);
    return {
      node: validate.schema,
      uri: pointers.get(validate.schema) ?? uri,
      base: validate.schemaEnv.baseId || uri,
      core: part.core || !pointers.has(validate.schema),
    };
  }
  // OCF composition can supply required fields and their string types.
  function parts(part, seen = new Set(), includeParents = true) {
    const node = part.node;
    if (!node || typeof node !== "object" || seen.has(node)) return [];
    seen.add(node);
    const result = [part];
    if (node.$ref)
      result.push(...parts(resolve(part, node.$ref), seen, includeParents));
    if (includeParents)
      for (const [i] of (node.allOf ?? []).entries())
        result.push(...parts(child(part, "allOf", i), seen));
    return result;
  }
  // oneOf and anyOf branches apply to the same instance. Literal data is
  // deliberately excluded from declaration and dependency checks, and
  // conditionals are rejected before this runs.
  function alternatives(p) {
    const result = [];
    for (const key of ["oneOf", "anyOf"])
      for (const [i] of (p.node[key] ?? []).entries())
        result.push(child(p, key, i));
    return result;
  }
  // Detect an attempted declaration in an unsupported position for the schema
  // diagnostic. Predicates and nested properties never declare a record.
  function mentions(part, field, seen = new Set()) {
    for (const p of parts(part, seen)) {
      if (p.core && field === "object_type") continue;
      const node = p.node;
      if (
        Object.hasOwn(node.properties ?? {}, field) ||
        node.required?.includes(field)
      )
        return true;
      if (alternatives(p).some((branch) => mentions(branch, field, seen)))
        return true;
    }
    return false;
  }
  function records(part, field, seen = new Set(), versionShape = false) {
    if (seen.has(part.node)) return;
    const next = new Set(seen).add(part.node);
    const shape = parts(part);
    // The core router composes version shapes before reading object_type.
    // Ordinary records and rename wrappers carry their own discriminator.
    const concrete = parts(part, new Set(), false);
    const declaration = (versionShape ? shape : concrete).find(
      (p) => !p.core && objectTypeValues(p.node.properties?.object_type).length
    );
    if (!declaration) {
      const list = concrete.find(({ node, core }) => {
        const choices = node.oneOf ?? node.anyOf;
        return (
          !core &&
          !node.properties &&
          choices?.length &&
          choices.every(
            (v) => typeof v?.$ref === "string" && Object.keys(v).length === 1
          )
        );
      });
      if (list) {
        const key = list.node.oneOf ? "oneOf" : "anyOf";
        for (const [i] of list.node[key].entries())
          records(
            child(list, key, i),
            field,
            next,
            isVersionWrapper(list.node)
          );
        return;
      }
    }
    if (!mentions(part, "id") || !mentions(part, "object_type")) return;
    const rule = declaration?.node.properties.object_type;
    const target =
      typeof rule?.const === "string" &&
      isBackwardsCompatibleWrapper(declaration.node)
        ? resolve(declaration, declaration.node.allOf[0].$ref)
        : undefined;
    const versions =
      target && isVersionWrapper(target.node)
        ? target.node.anyOf.flatMap(({ $ref }) => parts(resolve(target, $ref)))
        : [];
    const identity = [...shape, ...versions];
    const required = new Set(
      identity.flatMap(({ node }) => node.required ?? [])
    );
    const stringId = identity.some((p) =>
      parts(child(p, "properties", "id")).some(
        ({ node }) => node.type === "string"
      )
    );
    if (
      !declaration ||
      !required.has("id") ||
      !required.has("object_type") ||
      !stringId
    ) {
      throw new Error(
        part.uri +
          " must declare a string id and object_type as required, with a direct string const or enum at properties.object_type"
      );
    }
    // Check each source schema separately. A rename puts const on the
    // wrapper and enum on its target, where both names are valid.
    for (const p of identity) {
      if (p.core) continue;
      const discriminator = p.node.properties?.object_type;
      if (
        discriminator?.const !== undefined &&
        discriminator.enum !== undefined
      )
        throw new Error(
          child(p, "properties", "object_type").uri +
            " must use exactly one of const or enum"
        );
      if (
        Array.isArray(discriminator?.enum) &&
        !discriminator.enum.every((value) => typeof value === "string")
      )
        throw new Error(p.uri + " object_type.enum must contain only strings");
    }
    const types = objectTypeValues(rule);
    for (const name of types) names.add(name);
    locations.push({ field, types: new Set(types), uri: part.uri });
    if (target) {
      const targets = versions.length ? versions : parts(target);
      for (const p of targets) {
        const equivalents = p.node.properties?.object_type?.enum;
        if (!p.core && equivalents?.includes(rule.const))
          for (const name of equivalents) {
            names.add(name);
            aliases.set(name, equivalents[0]);
          }
      }
    }
  }
  // A narrowed ObjectReference in a reachable payload schema names a dependency.
  // Read its explicit names at the use site; an open core ObjectReference names none.
  const namedReferences = new Set();
  function typeNames(part, seen = new Set()) {
    for (const rule of parts(part, seen)) {
      if (rule.core) continue;
      for (const name of objectTypeValues(rule.node)) namedReferences.add(name);
      for (const branch of alternatives(rule)) typeNames(branch, seen);
    }
  }
  const visited = [new Set(), new Set(), new Set()];
  function referenceNames(part, inheritedReference = false) {
    const shape = parts(part);
    const reference =
      inheritedReference ||
      shape.some(({ node }) =>
        Object.hasOwn(node.properties ?? {}, "object_id")
      );
    // A choice branch can supply the object_id of a type narrowed outside it.
    const narrowed = reference || mentions(part, "object_id");
    const seen = visited[Number(reference) + Number(narrowed)];
    for (const p of shape) {
      if (p.core || seen.has(p.node)) continue;
      seen.add(p.node);
      if (narrowed) typeNames(child(p, "properties", "object_type"));
      for (const branch of alternatives(p)) referenceNames(branch, reference);
      for (const keyword of ["properties", "patternProperties"])
        for (const key of Object.keys(p.node[keyword] ?? {}))
          referenceNames(child(p, keyword, key));
      for (const keyword of [
        "items",
        "additionalItems",
        "additionalProperties",
        "contains",
      ]) {
        const value = p.node[keyword];
        if (Array.isArray(value))
          for (const [i] of value.entries())
            referenceNames(child(p, keyword, i));
        else if (value) referenceNames(child(p, keyword));
      }
    }
  }
  const entry = { node: schema, uri: root, base: root, core: false };
  records(entry, null);
  const own = new Set();
  for (const p of parts(entry)) {
    if (p.core) continue;
    for (const field of Object.keys(p.node.properties ?? {})) {
      for (const array of parts(child(p, "properties", field)))
        if (isObject(array.node.items)) {
          own.add(field);
          records(child(array, "items"), field);
        }
    }
  }
  // Named arrays are read from the payload's own properties. An array of
  // records declared only in a oneOf or anyOf branch, such as a version of a
  // payload-level dispatcher, would hide its records, so it is rejected.
  function rejectHiddenArrays(part, inBranch = false, seen = new Set()) {
    for (const p of parts(part)) {
      if (p.core || seen.has(p.node)) continue;
      seen.add(p.node);
      if (inBranch)
        for (const field of Object.keys(p.node.properties ?? {})) {
          if (own.has(field)) continue;
          const property = child(p, "properties", field);
          for (const array of parts(property)) {
            if (!isObject(array.node.items)) continue;
            const items = child(array, "items");
            if (mentions(items, "id") && mentions(items, "object_type"))
              throw new Error(
                property.uri +
                  " is an array of records in a oneOf or anyOf branch; declare it in the payload's own properties, and version each record in its items rather than the whole payload"
              );
          }
        }
      for (const branch of alternatives(p))
        rejectHiddenArrays(branch, true, seen);
    }
  }
  rejectHiddenArrays(entry);
  referenceNames(entry);
  return { root, names, aliases, locations, namedReferences };
}
