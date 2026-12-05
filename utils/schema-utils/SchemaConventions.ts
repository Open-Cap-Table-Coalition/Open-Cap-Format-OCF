/**
 * Checks a set of schemas against OCF's approved patterns, described in
 * docs/explainers/DesignPatterns.md ("Approved Patterns").
 *
 * SchemaPatterns.ts checks what each schema may contain. This file adds the
 * rules that need more than one schema: what an allOf may reference, which
 * inherited properties a closed schema lists, what a rename wrapper wraps,
 * what a version dispatcher lists, and which schema owns each object_type.
 * checkSchemaSet applies them to any set of schemas. checkSchemaConventions
 * applies them to /schema, with the rules that depend on its folders.
 *
 * Each violation names the schema and, after `#`, the JSON pointer of the
 * offending keyword. Detection is deliberately independent of the predicates
 * the tooling uses (isVersionWrapper, isBackwardsCompatibleWrapper): a schema
 * the tooling would silently treat as something else is what this catches.
 */
import { main_schema_base } from "./RefRebase.js";
import type { RawSchemaJson } from "./SchemaComposer.js";
import {
  checkSchemaPatterns,
  discriminatorNames,
  DISCRIMINATORS,
  isBareRef,
  isNode,
  isStringList,
  PATTERNS,
  pointer,
  schemaKind,
  type Node,
  type SchemaKind,
  type PatternUse,
} from "./SchemaPatterns.js";

/** One schema of a set. */
export interface SchemaDoc {
  /** How a violation names the schema's file: a path under /schema, or a URI. */
  name: string;
  /** JSON pointer of the schema within that file; empty when it is the file. */
  at: string;
  node: Node;
  /** A primitive is open, and is the only thing an object schema inherits from. */
  primitive: boolean;
  /** Set when the schema is the root of a bundle, or one of its definitions. */
  bundle?: "root" | "definition";
}
export interface SchemaSet {
  /** The schemas to check. */
  docs: SchemaDoc[];
  /**
   * The schema a `$ref` in `from` points to. It may lie outside `docs`, as a
   * core schema does for an extension. The same schema is always returned as
   * the same object.
   */
  resolve(ref: string, from: SchemaDoc): SchemaDoc | undefined;
}
export interface SchemaSetReport {
  violations: string[];
  /** Every place a schema of the set uses a pattern. */
  uses: (PatternUse & { doc: SchemaDoc })[];
}

const VERSION_FILE = /\.v\d+\.schema\.json$/;
const FOLDERS = [
  {
    field: "object_type",
    folder: "objects/",
    names: "enums/ObjectType.schema.json",
  },
  { field: "file_type", folder: "files/", names: "enums/FileType.schema.json" },
];

// The kinds of schema each folder of /schema holds.
const FOLDER_KINDS: { [folder: string]: SchemaKind[] } = {
  "enums/": ["enum", "version-dispatcher"],
  "files/": ["object"],
  "objects/": ["object", "rename-wrapper", "version-dispatcher"],
  "primitives/": ["object"],
  "types/": ["object", "string-type", "version-dispatcher"],
};

const pathOf = (id: unknown): string =>
  typeof id !== "string"
    ? "(schema without $id)"
    : id.startsWith(main_schema_base)
    ? id.slice(main_schema_base.length)
    : id;
const isPrimitive = (path: string) => path.startsWith("primitives/");

/** How a violation names a schema, or a keyword inside it. */
export const locate = (doc: SchemaDoc, at = ""): string =>
  doc.at + at ? `${doc.name}#${doc.at}${at}` : doc.name;

export function checkSchemaSet(set: SchemaSet): SchemaSetReport {
  const violations: string[] = [];
  const uses: (PatternUse & { doc: SchemaDoc })[] = [];
  const report = (doc: SchemaDoc, at: string, message: string) =>
    violations.push(`${locate(doc, at)}: ${message}`);
  const kindOf = (doc: SchemaDoc) => schemaKind(doc.node);
  // The bare $refs a keyword lists, each with its place in the list.
  const entriesIn = (doc: SchemaDoc, keyword: string) => {
    const list = doc.node[keyword];
    return (Array.isArray(list) ? list : []).flatMap((entry, i) =>
      isBareRef(entry) ? [{ ref: entry.$ref, i }] : []
    );
  };
  const refsIn = (doc: SchemaDoc, keyword: string): string[] =>
    entriesIn(doc, keyword).map(({ ref }) => ref);
  const resolved = (doc: SchemaDoc, refs: string[]): SchemaDoc[] =>
    refs
      .map((ref) => set.resolve(ref, doc))
      .filter((target): target is SchemaDoc => target !== undefined);

  // ---- Each schema by itself ----------------------------------------------

  for (const doc of set.docs) {
    const found = checkSchemaPatterns(doc.node, {
      open: doc.primitive,
      bundle: doc.bundle,
    });
    for (const { at, message } of found.violations) report(doc, at, message);
    for (const use of found.uses) uses.push({ ...use, doc });
    for (const { at, ref } of found.refs) {
      const target = set.resolve(ref, doc);
      if (!target) report(doc, at, `${ref} does not resolve`);
      else if (target.primitive && !/^\/allOf\/\d+$/.test(at))
        report(
          doc,
          at,
          `${locate(
            target
          )} is a primitive, which is open and only inherited from, through allOf; reference a schema built on it`
        );
    }
  }
  // A schema that is not an object has been reported, and has nothing to read.
  const docs = set.docs.filter((doc) => isNode(doc.node));

  // ---- Inheritance and closed schemas -------------------------------------

  // The properties a schema inherits, each with the schema that defines it.
  function inherited(
    doc: SchemaDoc,
    found = new Map<string, SchemaDoc>(),
    seen = new Set<SchemaDoc>()
  ): Map<string, SchemaDoc> {
    if (seen.has(doc)) return found;
    seen.add(doc);
    for (const parent of resolved(doc, refsIn(doc, "allOf"))) {
      for (const name of Object.keys((parent.node.properties as Node) ?? {}))
        if (!found.has(name)) found.set(name, parent);
      inherited(parent, found, seen);
    }
    return found;
  }

  for (const doc of docs) {
    if (kindOf(doc) !== "object") continue;
    entriesIn(doc, "allOf").forEach(({ ref, i }) => {
      const parent = set.resolve(ref, doc);
      if (parent && !parent.primitive)
        report(
          doc,
          pointer("allOf", i),
          `${locate(
            parent
          )} is not a primitive; an object schema inherits from primitives only, and a rename wrapper (allOf without a type) keeps an old name valid`
        );
    });
    const own = isNode(doc.node.properties) ? doc.node.properties : {};
    const parents = inherited(doc);
    if (!doc.primitive)
      for (const [name, source] of parents)
        if (!Object.hasOwn(own, name))
          report(
            doc,
            pointer("properties"),
            `lists no "${name}", which ${locate(
              source
            )} defines; list each inherited property, as {} if unchanged`
          );
    for (const [name, value] of Object.entries(own))
      if (isNode(value) && !Object.keys(value).length && !parents.has(name))
        report(
          doc,
          pointer("properties", name),
          "{} keeps an inherited property unchanged, and this schema inherits no such property; say what it holds"
        );
  }

  // ---- Version dispatchers ------------------------------------------------

  const versionsOf = (doc: SchemaDoc): SchemaDoc[] =>
    resolved(doc, [...refsIn(doc, "anyOf"), ...refsIn(doc, "oneOf")]);
  // Which dispatchers list each version.
  const listedBy = new Map<SchemaDoc, SchemaDoc[]>();
  for (const doc of docs) {
    if (kindOf(doc) !== "version-dispatcher") continue;
    const versions = versionsOf(doc);
    for (const version of versions)
      listedBy.set(version, [...(listedBy.get(version) ?? []), doc]);
    for (const key of ["anyOf", "oneOf"])
      entriesIn(doc, key).forEach(({ ref, i }) => {
        const version = set.resolve(ref, doc);
        const kind = version && kindOf(version);
        if (kind === "version-dispatcher" || kind === "rename-wrapper")
          report(
            doc,
            pointer(key, i),
            `${locate(version!)} is another ${PATTERNS[
              kind
            ].toLowerCase()}; a version is an object schema, an enum or a string type`
          );
      });
    for (const field of DISCRIMINATORS) {
      const names = versions.map((version) => ({
        version,
        names: discriminatorNames(version.node, field).sort(),
      }));
      if (new Set(names.map(({ names }) => JSON.stringify(names))).size > 1)
        report(
          doc,
          "",
          `its versions declare different ${field} names (${names
            .map(
              ({ version, names }) =>
                `${locate(version)}: ${names.join(", ") || "none"}`
            )
            .join("; ")})`
        );
    }
  }
  for (const [version, dispatchers] of listedBy)
    if (dispatchers.length > 1)
      report(
        version,
        "",
        `listed by more than one dispatcher: ${dispatchers
          .map((dispatcher) => locate(dispatcher))
          .join(", ")}`
      );

  // ---- Rename wrappers ----------------------------------------------------

  // The schema a rename wrapper wraps.
  const wrappedBy = (doc: SchemaDoc): SchemaDoc | undefined =>
    kindOf(doc) === "rename-wrapper"
      ? resolved(doc, refsIn(doc, "allOf")).find((target) => !target.primitive)
      : undefined;

  for (const doc of docs) {
    if (kindOf(doc) !== "rename-wrapper" || refsIn(doc, "allOf").length !== 1)
      continue;
    const target = wrappedBy(doc);
    const kind = target && kindOf(target);
    if (!target) {
      if (set.resolve(refsIn(doc, "allOf")[0], doc))
        report(
          doc,
          pointer("allOf", 0),
          "a rename wrapper wraps the renamed schema, not a primitive"
        );
      continue;
    }
    if (kind !== "object" && kind !== "version-dispatcher") {
      report(
        doc,
        pointer("allOf", 0),
        "a rename wrapper wraps an object schema or a version dispatcher"
      );
      continue;
    }
    for (const field of DISCRIMINATORS) {
      const [oldName] = discriminatorNames(doc.node, field);
      if (oldName === undefined) continue;
      const shapes =
        kind === "version-dispatcher" ? versionsOf(target) : [target];
      for (const shape of shapes) {
        const rule = isNode(shape.node.properties)
          ? shape.node.properties[field]
          : undefined;
        const accepted = isNode(rule) ? rule.enum : undefined;
        if (!isStringList(accepted) || !accepted.includes(oldName))
          report(
            doc,
            "",
            `wraps ${locate(
              shape
            )}, whose ${field} must be an enum that accepts ${oldName}`
          );
      }
    }
  }

  // ---- object_type and file_type ------------------------------------------

  // Versions belong to their dispatcher, and a rename wrapper to the schema it
  // wraps. Only schemas with one owner may declare the same name.
  function ownerOf(doc: SchemaDoc, seen = new Set<SchemaDoc>()): SchemaDoc {
    if (seen.has(doc)) return doc;
    seen.add(doc);
    const next = listedBy.get(doc)?.[0] ?? wrappedBy(doc);
    return next ? ownerOf(next, seen) : doc;
  }

  for (const field of DISCRIMINATORS) {
    const declarations = docs
      .map((doc) => {
        const rule = isNode(doc.node.properties)
          ? doc.node.properties[field]
          : undefined;
        return {
          doc,
          values: discriminatorNames(doc.node, field),
          viaEnum: isNode(rule) && !("const" in rule),
        };
      })
      .filter(({ values }) => values.length);

    const owners = new Map<string, Map<SchemaDoc, SchemaDoc>>();
    for (const { doc, values } of declarations)
      for (const value of values) {
        const byOwner = owners.get(value) ?? new Map<SchemaDoc, SchemaDoc>();
        byOwner.set(ownerOf(doc), doc);
        owners.set(value, byOwner);
      }
    for (const [value, byOwner] of owners)
      if (byOwner.size > 1)
        violations.push(
          `${value} is declared by ${[...byOwner.values()]
            .map((doc) => locate(doc))
            .sort()
            .join(
              ", "
            )}; only the versions of one dispatcher, or a rename wrapper and the schema it wraps, share a name`
        );

    // An enum holds a renamed schema's current name and the old names its
    // rename wrappers declare.
    const oldNames = new Map<SchemaDoc, Set<string>>();
    for (const { doc, values } of declarations)
      if (kindOf(doc) === "rename-wrapper") {
        const owner = ownerOf(doc);
        oldNames.set(
          owner,
          new Set([...(oldNames.get(owner) ?? []), ...values])
        );
      }
    for (const { doc, values, viaEnum } of declarations) {
      if (!viaEnum) continue;
      const wrapped = oldNames.get(ownerOf(doc)) ?? new Set<string>();
      const current = values.filter((value) => !wrapped.has(value));
      if (values.length < 2)
        report(
          doc,
          pointer("properties", field),
          "an enum lists the old and new names of a renamed schema; for one name, use a const"
        );
      else if (current.length !== 1)
        report(
          doc,
          pointer("properties", field),
          `an enum lists a renamed schema's current name and the old names its rename wrappers declare; found ${
            current.length
          } names without a rename wrapper (${current.join(", ")}); use a const`
        );
    }
  }

  return { violations, uses };
}

/** Checks the schemas of /schema, identified by their `$id`. */
export function checkSchemaConventions(schemas: RawSchemaJson[]): string[] {
  const all: SchemaDoc[] = schemas.map((schema) => {
    const name = pathOf(isNode(schema) ? schema.$id : undefined);
    return { name, at: "", node: schema as Node, primitive: isPrimitive(name) };
  });
  // A $ref names a schema by its full $id.
  const byId = new Map<string, SchemaDoc>();
  const byPath = new Map<string, SchemaDoc>();
  const unnamed: string[] = [];
  for (const doc of all) {
    if (!isNode(doc.node)) continue;
    if (typeof doc.node.$id !== "string")
      unnamed.push(`${doc.name}: a schema has an $id`);
    else if (byId.has(doc.node.$id))
      unnamed.push(`${doc.name}: another schema has the same $id`);
    else {
      byId.set(doc.node.$id, doc);
      byPath.set(doc.name, doc);
    }
  }
  const { violations } = checkSchemaSet({
    docs: all,
    resolve: (ref) => byId.get(ref),
  });
  violations.push(...unnamed);
  const docs = [...byPath.values()];
  const report = (path: string, at: string, message: string) =>
    violations.push(`${at ? `${path}#${at}` : path}: ${message}`);
  const isDispatcher = (doc: SchemaDoc) =>
    schemaKind(doc.node) === "version-dispatcher";
  const listed = (doc: SchemaDoc): unknown[] =>
    [doc.node.anyOf, doc.node.oneOf].find(Array.isArray) ?? [];

  // ---- Which folders hold which kinds of schema ---------------------------

  for (const doc of docs) {
    const kind = schemaKind(doc.node);
    const folder = Object.keys(FOLDER_KINDS).find((name) =>
      doc.name.startsWith(name)
    );
    if (!folder)
      report(
        doc.name,
        "",
        `a schema lives in one of ${Object.keys(FOLDER_KINDS).join(", ")}`
      );
    else if (kind && !FOLDER_KINDS[folder].includes(kind))
      report(
        doc.name,
        "",
        `${folder} holds ${FOLDER_KINDS[folder]
          .map((kind) => PATTERNS[kind].toLowerCase() + "s")
          .join(", ")}; this is ${
          kind === "object" || kind === "enum" ? "an" : "a"
        } ${PATTERNS[kind].toLowerCase()}`
      );
  }

  // ---- Where version files live -------------------------------------------

  const versions = new Set<string>();
  for (const doc of docs) {
    if (!isDispatcher(doc)) continue;
    const path = doc.name;
    const folder = path.slice(0, path.lastIndexOf("/") + 1) + "versions/";
    const name = path.slice(path.lastIndexOf("/") + 1, -".schema.json".length);
    const expected = new RegExp(
      `^${(folder + name).replace(
        /[.*+?^${}()|[\]\\]/g,
        "\\$&"
      )}\\.v\\d+\\.schema\\.json$`
    );
    listed(doc).forEach((entry, i) => {
      if (!isBareRef(entry)) return;
      versions.add(pathOf(entry.$ref));
      if (!expected.test(pathOf(entry.$ref)))
        report(
          path,
          pointer(Array.isArray(doc.node.anyOf) ? "anyOf" : "oneOf", i),
          `lists ${pathOf(
            entry.$ref
          )}; its versions are files at ${folder}${name}.vN.schema.json`
        );
    });
  }
  for (const path of byPath.keys())
    if (VERSION_FILE.test(path) && !versions.has(path))
      report(path, "", "no version dispatcher lists this version file");

  // ---- Which folders declare object_type and file_type --------------------

  for (const { field, folder, names } of FOLDERS) {
    const list = byPath.get(names)?.node.enum;
    if (!isStringList(list)) {
      report(names, "", "missing, or not an enum of strings");
      continue;
    }
    const allowed = new Set(list);
    const declared = new Set<string>();
    for (const doc of docs) {
      const path = doc.name;
      const rule = isNode(doc.node.properties)
        ? doc.node.properties[field]
        : undefined;
      const at = pointer("properties", field);
      if (!isNode(rule) || !("const" in rule || "enum" in rule)) {
        if (path.startsWith(folder) && !isDispatcher(doc))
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
      for (const value of discriminatorNames(doc.node, field)) {
        declared.add(value);
        if (!allowed.has(value))
          report(path, at, `${value} is not in ${names}`);
      }
    }
    for (const value of list)
      if (!declared.has(value))
        report(names, "", `no schema declares ${value}`);
  }

  return violations;
}
