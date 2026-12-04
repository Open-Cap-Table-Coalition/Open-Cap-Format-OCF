/**
 * Checks schemas against the composition rules in
 * docs/explainers/DesignPatterns.md ("Composition Rules"). The rules describe
 * the patterns OCF schemas use, so a schema that needs another pattern needs a
 * Technical Working Group decision and an update to that section and to this
 * file. Each violation names the schema file and, after `#`, the JSON pointer
 * of the offending keyword.
 *
 * Detection here is deliberately independent of the predicates the tooling
 * uses (isVersionWrapper, isBackwardsCompatibleWrapper): a schema the tooling
 * would silently treat as something else is exactly what these rules catch.
 */
import { main_schema_base } from "./RefRebase.js";
import type { RawSchemaJson } from "./SchemaComposer.js";

type Node = { [key: string]: unknown };

const MARKER = "x-ocf-version-dispatcher";
const VERSION_FILE = /\.v\d+\.schema\.json$/;
const ANNOTATIONS = new Set([
  "$schema",
  "$id",
  "title",
  "description",
  "$comment",
]);
const CONDITIONALS = ["if", "then", "else"];
const DISCRIMINATORS = [
  {
    field: "object_type",
    folder: "objects/",
    names: "enums/ObjectType.schema.json",
  },
  { field: "file_type", folder: "files/", names: "enums/FileType.schema.json" },
];

const isNode = (value: unknown): value is Node =>
  typeof value === "object" && value !== null && !Array.isArray(value);
const isBareRef = (value: unknown): value is { $ref: string } =>
  isNode(value) &&
  typeof value.$ref === "string" &&
  Object.keys(value).length === 1;
const isStringList = (value: unknown): value is string[] =>
  Array.isArray(value) && value.every((item) => typeof item === "string");
const pathOf = (id: unknown): string =>
  typeof id !== "string"
    ? "(schema without $id)"
    : id.startsWith(main_schema_base)
    ? id.slice(main_schema_base.length)
    : id;
const pointer = (...keys: (string | number)[]): string =>
  keys
    .map((key) => "/" + String(key).replace(/~/g, "~0").replace(/\//g, "~1"))
    .join("");
const isPrimitive = (path: string) => path.startsWith("primitives/");

// The names a schema's object_type declares, read the same way for const and enum.
function objectTypeNames(schema: Node): string[] {
  const rule = isNode(schema.properties)
    ? schema.properties.object_type
    : undefined;
  if (!isNode(rule)) return [];
  if (typeof rule.const === "string") return [rule.const];
  return isStringList(rule.enum) ? [...rule.enum] : [];
}

// A union lists $refs, and may accept null.
const isUnionBranch = (branch: unknown): boolean =>
  isBareRef(branch) ||
  (isNode(branch) &&
    Object.keys(branch).length === 1 &&
    branch.type === "null");

// A rule branch only requires or forbids fields, selected by const values. It
// never defines a property or changes a type.
function isRuleBranch(branch: unknown): boolean {
  if (!isNode(branch)) return false;
  return Object.entries(branch).every(([key, value]) => {
    switch (key) {
      case "$comment":
      case "description":
        return true;
      case "required":
        return isStringList(value);
      case "not":
        return (
          isNode(value) &&
          Object.keys(value).length === 1 &&
          isStringList(value.required)
        );
      case "properties":
        return (
          isNode(value) &&
          Object.values(value).every(
            (selector) =>
              isNode(selector) &&
              Object.keys(selector).length === 1 &&
              "const" in selector
          )
        );
      case "oneOf":
      case "anyOf":
        return (
          Array.isArray(value) && value.length > 0 && value.every(isRuleBranch)
        );
      default:
        return false;
    }
  });
}

export function checkSchemaConventions(schemas: RawSchemaJson[]): string[] {
  const violations: string[] = [];
  const report = (path: string, at: string, message: string) =>
    violations.push(`${at ? `${path}#${at}` : path}: ${message}`);

  const byPath = new Map<string, Node>();
  for (const schema of schemas) byPath.set(pathOf(schema.$id), schema as Node);
  const resolve = (ref: string) => byPath.get(pathOf(ref));

  // A dispatcher carries the marker. An unmarked root anyOf of version files
  // is still treated as one, so the missing marker is the only report.
  const isDispatcher = (schema: Node) =>
    MARKER in schema ||
    (Array.isArray(schema.anyOf) &&
      schema.anyOf.length > 0 &&
      schema.anyOf.every(
        (entry) => isBareRef(entry) && VERSION_FILE.test(entry.$ref)
      ));
  // Any allOf $ref outside primitives makes a schema a rename wrapper.
  const wrappedRefs = (schema: Node): string[] =>
    Array.isArray(schema.allOf)
      ? schema.allOf
          .filter(isBareRef)
          .map((entry) => entry.$ref)
          .filter((ref) => !isPrimitive(pathOf(ref)))
      : [];
  const isWrapper = (schema: Node) => wrappedRefs(schema).length > 0;
  const versionsOf = (schema: Node): Node[] =>
    Array.isArray(schema.anyOf)
      ? schema.anyOf
          .filter(isBareRef)
          .map((entry) => resolve(entry.$ref))
          .filter(isNode)
      : [];

  // Which dispatchers list each version file.
  const listedBy = new Map<string, string[]>();
  for (const [path, schema] of byPath) {
    if (!isDispatcher(schema) || !Array.isArray(schema.anyOf)) continue;
    for (const entry of schema.anyOf.filter(isBareRef)) {
      const version = pathOf(entry.$ref);
      listedBy.set(version, [...(listedBy.get(version) ?? []), path]);
    }
  }

  // ---- Keywords at every schema position --------------------------------

  // `root` is the schema itself; `inRule` is inside a root oneOf/anyOf rule.
  function walk(
    path: string,
    node: unknown,
    at: string,
    root: boolean,
    inRule: boolean
  ) {
    if (!isNode(node)) return;
    const schema = byPath.get(path)!;

    for (const key of CONDITIONALS)
      if (key in node)
        report(
          path,
          at + pointer(key),
          "OCF schemas do not use if/then/else; state a conditional requirement as a rule (DesignPatterns.md, Composition Rules)"
        );
    if (isNode(node.dependencies))
      for (const [name, value] of Object.entries(node.dependencies))
        if (!isStringList(value))
          report(
            path,
            at + pointer("dependencies", name),
            "a dependency must be a list of property names; a schema here is a conditional"
          );
    if ("not" in node && !inRule)
      report(
        path,
        at + pointer("not"),
        "not is only used inside a rule, a oneOf or anyOf at the schema root"
      );
    if (Array.isArray(node.allOf)) {
      if (!root)
        report(
          path,
          at + pointer("allOf"),
          "allOf is only used at the schema root"
        );
      else
        node.allOf.forEach((entry, i) => {
          if (!isBareRef(entry))
            report(
              path,
              at + pointer("allOf", i),
              "an allOf entry must be a bare $ref"
            );
        });
    }

    for (const keyword of ["oneOf", "anyOf"]) {
      const branches = node[keyword];
      if (!Array.isArray(branches)) continue;
      if (root && keyword === "anyOf" && isDispatcher(schema)) continue;
      let rule = false;
      if (branches.length > 0 && branches.every(isUnionBranch)) {
        // A union of $refs, possibly nullable.
      } else if ((root || inRule) && branches.every(isRuleBranch)) {
        rule = true;
      } else {
        report(
          path,
          at + pointer(keyword),
          `a ${keyword} either lists $refs (a union, which may also accept {"type": "null"}) or, at the schema root, is a rule that only uses required, not.required and const selectors`
        );
        rule = root || inRule;
      }
      branches.forEach((branch, i) =>
        walk(path, branch, at + pointer(keyword, i), false, rule)
      );
    }

    for (const keyword of ["properties", "patternProperties", "definitions"])
      if (isNode(node[keyword]))
        for (const [name, value] of Object.entries(node[keyword] as Node))
          walk(path, value, at + pointer(keyword, name), false, false);
    if (isNode(node.dependencies))
      for (const [name, value] of Object.entries(node.dependencies))
        walk(path, value, at + pointer("dependencies", name), false, false);
    for (const keyword of [
      "additionalProperties",
      "additionalItems",
      "contains",
      "propertyNames",
      ...CONDITIONALS,
    ])
      walk(path, node[keyword], at + pointer(keyword), false, false);
    if (Array.isArray(node.items))
      node.items.forEach((item, i) =>
        walk(path, item, at + pointer("items", i), false, false)
      );
    else walk(path, node.items, at + pointer("items"), false, false);
    walk(path, node.not, at + pointer("not"), false, inRule);
    if (Array.isArray(node.allOf))
      node.allOf.forEach((entry, i) =>
        walk(path, entry, at + pointer("allOf", i), false, false)
      );
  }
  for (const [path, schema] of byPath) walk(path, schema, "", true, false);

  // ---- Closed schemas and inherited properties --------------------------

  function inherited(
    schema: Node,
    found = new Map<string, string>(),
    seen = new Set<Node>()
  ): Map<string, string> {
    if (seen.has(schema) || !Array.isArray(schema.allOf)) return found;
    seen.add(schema);
    for (const entry of schema.allOf.filter(isBareRef)) {
      const parent = resolve(entry.$ref);
      if (!parent) continue;
      for (const name of Object.keys((parent.properties as Node) ?? {}))
        if (!found.has(name)) found.set(name, pathOf(entry.$ref));
      inherited(parent, found, seen);
    }
    return found;
  }

  for (const [path, schema] of byPath) {
    if (isPrimitive(path)) {
      if (schema.additionalProperties === false)
        report(
          path,
          "",
          "a primitive allows additional properties, so the schemas built from it can add theirs"
        );
      continue;
    }
    if (
      "properties" in schema &&
      !isWrapper(schema) &&
      !isDispatcher(schema) &&
      schema.additionalProperties !== false
    )
      report(path, "", "set additionalProperties to false");
    if (schema.additionalProperties === false) {
      const own = (schema.properties as Node) ?? {};
      for (const [name, source] of inherited(schema))
        if (!(name in own))
          report(
            path,
            pointer("properties"),
            `lists no "${name}", which ${source} defines; list each inherited property, as {} if unchanged`
          );
    }
  }

  // ---- Version dispatchers ----------------------------------------------

  for (const [path, schema] of byPath) {
    if (!isDispatcher(schema)) continue;
    if (!(MARKER in schema))
      report(path, "", `mark a version dispatcher with "${MARKER}": true`);
    else if (schema[MARKER] !== true)
      report(path, pointer(MARKER), "the marker must be true");
    const extra = Object.keys(schema).filter(
      (key) => !ANNOTATIONS.has(key) && key !== MARKER && key !== "anyOf"
    );
    if (extra.length)
      report(
        path,
        "",
        `a version dispatcher has only anyOf and annotations; remove ${extra.join(
          ", "
        )}`
      );
    if (!Array.isArray(schema.anyOf) || schema.anyOf.length === 0) {
      report(path, "", "a version dispatcher lists its versions in anyOf");
      continue;
    }
    const folder = path.slice(0, path.lastIndexOf("/") + 1) + "versions/";
    const name = path.slice(path.lastIndexOf("/") + 1, -".schema.json".length);
    const expected = new RegExp(
      `^${(folder + name).replace(
        /[.*+?^${}()|[\]\\]/g,
        "\\$&"
      )}\\.v\\d+\\.schema\\.json$`
    );
    schema.anyOf.forEach((entry, i) => {
      if (!isBareRef(entry))
        report(path, pointer("anyOf", i), "a version is listed as a bare $ref");
      else if (!expected.test(pathOf(entry.$ref)) || !resolve(entry.$ref))
        report(
          path,
          pointer("anyOf", i),
          `lists ${pathOf(
            entry.$ref
          )}; its versions are files at ${folder}${name}.vN.schema.json`
        );
    });
    const versions = versionsOf(schema).map((version) => ({
      path: pathOf(version.$id),
      names: objectTypeNames(version).sort().join(", ") || "none",
    }));
    if (new Set(versions.map(({ names }) => names)).size > 1)
      report(
        path,
        "",
        `its versions declare different object_type names (${versions
          .map(({ path, names }) => `${path}: ${names}`)
          .join("; ")})`
      );
  }

  for (const path of byPath.keys()) {
    if (!VERSION_FILE.test(path)) continue;
    const dispatchers = listedBy.get(path) ?? [];
    if (dispatchers.length === 0)
      report(path, "", "no version dispatcher lists this version file");
    else if (dispatchers.length > 1)
      report(
        path,
        "",
        `listed by more than one dispatcher: ${dispatchers.join(", ")}`
      );
  }

  // ---- Rename wrappers ----------------------------------------------------

  for (const [path, schema] of byPath) {
    if (!isWrapper(schema)) continue;
    const allOf = schema.allOf as unknown[];
    if (allOf.length !== 1)
      report(
        path,
        pointer("allOf"),
        "a rename wrapper wraps exactly one schema"
      );
    const extra = Object.keys(schema).filter(
      (key) => !ANNOTATIONS.has(key) && key !== "allOf" && key !== "properties"
    );
    if (extra.length)
      report(
        path,
        "",
        `a rename wrapper has only allOf, properties and annotations; remove ${extra.join(
          ", "
        )}`
      );
    const field = path.startsWith("files/") ? "file_type" : "object_type";
    const properties = isNode(schema.properties) ? schema.properties : {};
    const rule = properties[field];
    const oldName =
      Object.keys(properties).length === 1 &&
      isNode(rule) &&
      typeof rule.const === "string" &&
      Object.keys(rule).every((key) =>
        ["const", "description", "$comment"].includes(key)
      )
        ? rule.const
        : undefined;
    if (oldName === undefined) {
      report(
        path,
        "",
        `a rename wrapper declares only ${field}, as a const holding the old name`
      );
      continue;
    }
    const target = resolve(wrappedRefs(schema)[0]);
    if (!target) {
      report(
        path,
        pointer("allOf"),
        `${wrappedRefs(schema)[0]} does not resolve`
      );
      continue;
    }
    for (const shape of isDispatcher(target) ? versionsOf(target) : [target]) {
      const accepted = isNode(shape.properties)
        ? (shape.properties[field] as Node | undefined)?.enum
        : undefined;
      if (!isStringList(accepted) || !accepted.includes(oldName))
        report(
          path,
          "",
          `wraps ${pathOf(
            shape.$id
          )}, whose ${field} must be an enum that accepts ${oldName}`
        );
    }
  }

  // ---- object_type and file_type -----------------------------------------

  // Versions belong to their dispatcher, and a rename wrapper to the schema it
  // wraps. Only schemas with one owner may declare the same name.
  function ownerOf(path: string, seen = new Set<string>()): string {
    if (seen.has(path)) return path;
    seen.add(path);
    const dispatcher = listedBy.get(path)?.[0];
    if (dispatcher) return ownerOf(dispatcher, seen);
    const schema = byPath.get(path);
    const wrapped = schema && wrappedRefs(schema)[0];
    return wrapped && byPath.has(pathOf(wrapped))
      ? ownerOf(pathOf(wrapped), seen)
      : path;
  }

  for (const { field, folder, names } of DISCRIMINATORS) {
    const list = byPath.get(names)?.enum;
    if (!isStringList(list)) {
      report(names, "", "missing, or not an enum of strings");
      continue;
    }
    const allowed = new Set(list);
    const declarations: { path: string; values: string[]; viaEnum: boolean }[] =
      [];

    for (const [path, schema] of byPath) {
      const rule = isNode(schema.properties)
        ? schema.properties[field]
        : undefined;
      const at = pointer("properties", field);
      const declares = isNode(rule) && ("const" in rule || "enum" in rule);
      if (!declares) {
        if (path.startsWith(folder) && !isDispatcher(schema))
          report(
            path,
            "",
            `declare ${field} with a const, or with an enum for a rename`
          );
        continue;
      }
      if (!path.startsWith(folder)) {
        report(path, at, `only schemas in ${folder} declare ${field}`);
        continue;
      }
      if ("const" in rule && "enum" in rule)
        report(path, at, "use exactly one of const or enum");
      let values: string[] = [];
      if ("const" in rule) {
        if (typeof rule.const === "string") values = [rule.const];
        else report(path, at, "const must be a string");
      } else if (
        isStringList(rule.enum) &&
        rule.enum.length > 0 &&
        new Set(rule.enum).size === rule.enum.length
      )
        values = rule.enum;
      else report(path, at, "enum must list distinct strings");
      for (const value of values)
        if (!allowed.has(value))
          report(path, at, `${value} is not in ${names}`);
      declarations.push({ path, values, viaEnum: !("const" in rule) });
    }

    const declared = new Set(declarations.flatMap(({ values }) => values));
    for (const value of list)
      if (!declared.has(value))
        report(names, "", `no schema declares ${value}`);

    const owners = new Map<string, Map<string, string>>();
    for (const { path, values } of declarations)
      for (const value of values) {
        const byOwner = owners.get(value) ?? new Map<string, string>();
        byOwner.set(ownerOf(path), path);
        owners.set(value, byOwner);
      }
    for (const [value, byOwner] of owners)
      if (byOwner.size > 1)
        violations.push(
          `${value} is declared by ${[...byOwner.values()]
            .sort()
            .join(
              ", "
            )}; only the versions of one dispatcher, or a rename wrapper and the schema it wraps, share a name`
        );

    // An enum holds a renamed schema's current name and the old names its
    // rename wrappers declare.
    const oldNames = new Map<string, Set<string>>();
    for (const { path, values, viaEnum } of declarations)
      if (!viaEnum && isWrapper(byPath.get(path)!)) {
        const owner = ownerOf(path);
        oldNames.set(
          owner,
          new Set([...(oldNames.get(owner) ?? []), ...values])
        );
      }
    for (const { path, values, viaEnum } of declarations) {
      if (!viaEnum) continue;
      const wrapped = oldNames.get(ownerOf(path)) ?? new Set<string>();
      const current = values.filter((value) => !wrapped.has(value));
      if (current.length !== 1)
        report(
          path,
          pointer("properties", field),
          `an enum lists a renamed schema's current name and the old names its rename wrappers declare; found ${
            current.length
          } names without a rename wrapper (${current.join(", ")}); use a const`
        );
    }
  }

  return violations;
}
