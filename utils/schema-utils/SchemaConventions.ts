/**
 * Checks a set of schemas against OCF's approved patterns, described in
 * docs/explainers/DesignPatterns.md ("Approved Patterns").
 *
 * SchemaPatterns.ts checks what each schema may contain. This file adds the
 * rules that need more than one schema: what an allOf may reference, which
 * inherited properties a closed schema lists, what a rename wrapper wraps,
 * what a version dispatcher lists and where one is referenced, and which
 * schema owns each object_type.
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
  RENAMED,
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
  /** Set when a dispatcher outside the set lists the schema as a version. */
  version?: boolean;
}
export interface SchemaSet {
  /** The schemas to check. */
  docs: SchemaDoc[];
  /**
   * The schemas `docs` sit among, such as the core schemas an extension
   * builds on: read, but not checked. A version in `docs` may be listed by a
   * dispatcher here, and a schema here may already declare an object_type
   * one in `docs` declares. Each is the object `resolve` returns for it.
   * Without them, a schema outside `docs` is known only by the `$ref`s that
   * reach it.
   */
  context?: SchemaDoc[];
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
  /** Every `$ref` of the set that resolves, with the schema it points to. */
  refs: SchemaRef[];
}
export interface SchemaRef {
  doc: SchemaDoc;
  /** JSON pointer, within `doc`, of the node that holds the `$ref`. */
  at: string;
  target: SchemaDoc;
}

const VERSION_FILE = /\.v\d+\.schema\.json$/;
const FILE_PRIMITIVE = "primitives/files/File.schema.json";
// Where a schema lists a record: the items of one of its array properties,
// alone or as one of a union. (A property named `items` is not that.)
const LISTED_RECORD = /^\/properties\/[^/]+\/items(\/(anyOf|oneOf)\/\d+)?$/;
const FOLDERS = [
  {
    field: "object_type",
    folder: "objects/",
    names: "enums/ObjectType.schema.json",
  },
  { field: "file_type", folder: "files/", names: "enums/FileType.schema.json" },
];

// What the root of every schema file states. ($comment holds the copyright
// notice, which has a check of its own.)
const HEADER = ["$schema", "$id", "title", "description"];

// The kinds of schema each folder of /schema holds.
const FOLDER_KINDS: { [folder: string]: SchemaKind[] } = {
  "enums/": ["enum"],
  "files/": ["object"],
  "objects/": ["object", "rename-wrapper", "version-dispatcher"],
  "primitives/": ["object"],
  "types/": ["object", "string-type"],
};

// A schema's path under /schema: lower case folders, then a file named for the
// schema, with its version if it is one.
const PATH = /^([a-z_]+\/)+[A-Z][A-Za-z0-9]*(\.v\d+)?\.schema\.json$/;

const pathOf = (id: unknown): string =>
  typeof id !== "string"
    ? "(schema without $id)"
    : id.startsWith(main_schema_base)
    ? id.slice(main_schema_base.length)
    : id;
const isPrimitive = (path: string) => path.startsWith("primitives/");
// Where a schema holds a $ref it inherits from, in its allOf, and one it
// lists, in its root anyOf or oneOf.
const INHERITED = /^\/allOf\/\d+$/;
const LISTED = /^\/(anyOf|oneOf)\/\d+$/;
/** The properties a schema declares itself; none if it declares them badly. */
const propertiesOf = (doc: SchemaDoc): Node =>
  isNode(doc.node.properties) ? doc.node.properties : {};

/** How a violation names a schema, or a keyword inside it. */
export const locate = (doc: SchemaDoc, at = ""): string =>
  doc.at + at ? `${doc.name}#${doc.at}${at}` : doc.name;

export function checkSchemaSet(set: SchemaSet): SchemaSetReport {
  const violations: string[] = [];
  const uses: (PatternUse & { doc: SchemaDoc })[] = [];
  const refs: SchemaRef[] = [];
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
  // The $refs each schema holds, read once however many rules ask for them.
  const held = new Map<SchemaDoc, { at: string; ref: string }[]>();
  const refsOf = (doc: SchemaDoc) => {
    if (!held.has(doc))
      held.set(
        doc,
        checkSchemaPatterns(doc.node, { open: doc.primitive }).refs
      );
    return held.get(doc)!;
  };

  // ---- Each schema by itself ----------------------------------------------

  for (const doc of set.docs) {
    const found = checkSchemaPatterns(doc.node, {
      open: doc.primitive,
      bundle: doc.bundle,
    });
    for (const { at, message } of found.violations) report(doc, at, message);
    for (const use of found.uses) uses.push({ ...use, doc });
    held.set(doc, found.refs);
    for (const { at, ref } of found.refs) {
      const target = set.resolve(ref, doc);
      if (target) refs.push({ doc, at, target });
      if (!target) report(doc, at, `${ref} does not resolve`);
      else if (target.primitive && !INHERITED.test(at))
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
  // The rules that relate schemas read the ones around the set too, and
  // report what involves a schema of the set.
  const checked = new Set(docs);
  const known = [
    ...new Set([
      ...docs,
      ...(set.context ?? []),
      ...refs.map(({ target }) => target),
    ]),
  ].filter((doc) => isNode(doc.node));
  const involves = (...each: SchemaDoc[]) =>
    each.some((doc) => checked.has(doc));

  // ---- Inheritance and closed schemas -------------------------------------

  const parentsOf = (doc: SchemaDoc) => resolved(doc, refsIn(doc, "allOf"));
  // No schema contains itself, whether it inherits from, holds, lists or wraps
  // the schemas that lead back to it. Composing or inlining such a schema
  // never ends. Each schema on the loop is reported.
  const referencedBy = new Map<SchemaDoc, SchemaDoc[]>();
  const pending = [...docs];
  while (pending.length) {
    const doc = pending.pop()!;
    if (referencedBy.has(doc) || !isNode(doc.node)) continue;
    const targets = resolved(
      doc,
      refsOf(doc).map(({ ref }) => ref)
    );
    referencedBy.set(doc, targets);
    pending.push(...targets);
  }
  for (const doc of docs) {
    // The shortest way back to `doc`, breadth first.
    const from = new Map<SchemaDoc, SchemaDoc>();
    const queue = [doc];
    let last: SchemaDoc | undefined;
    while (queue.length && !last) {
      const at = queue.shift()!;
      for (const next of referencedBy.get(at) ?? []) {
        if (next === doc) last = at;
        else if (!from.has(next)) {
          from.set(next, at);
          queue.push(next);
        }
      }
    }
    if (!last) continue;
    const path = [doc];
    for (let at = last; at !== doc; at = from.get(at)!) path.unshift(at);
    report(
      doc,
      "",
      `refers back to itself: ${[doc, ...path]
        .map((each) => locate(each))
        .join(" → ")}`
    );
  }

  // The properties a schema inherits, each with the schema that defines it.
  // `seen` stops at a schema already visited, which a diamond reaches twice.
  function inherited(
    doc: SchemaDoc,
    found = new Map<string, SchemaDoc>(),
    seen = new Set<SchemaDoc>()
  ): Map<string, SchemaDoc> {
    if (seen.has(doc)) return found;
    seen.add(doc);
    for (const parent of parentsOf(doc)) {
      for (const name of Object.keys(propertiesOf(parent)))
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
    const own = propertiesOf(doc);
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
  // Which dispatchers list each version. (A dispatcher that lists a version
  // twice is reported where it does.)
  const listedBy = new Map<SchemaDoc, SchemaDoc[]>();
  for (const doc of known)
    if (kindOf(doc) === "version-dispatcher")
      for (const version of new Set(versionsOf(doc)))
        listedBy.set(version, [...(listedBy.get(version) ?? []), doc]);
  for (const doc of known) {
    if (kindOf(doc) !== "version-dispatcher") continue;
    const versions = versionsOf(doc);
    if (!involves(doc, ...versions)) continue;
    for (const key of ["anyOf", "oneOf"])
      entriesIn(doc, key).forEach(({ ref, i }) => {
        const version = set.resolve(ref, doc);
        const kind = version && kindOf(version);
        if (
          version &&
          involves(doc, version) &&
          (kind !== "object" ||
            !discriminatorNames(version.node, RENAMED).length)
        )
          report(
            doc,
            pointer(key, i),
            `${locate(
              version
            )} is not a record; a version is an object schema that declares ${RENAMED}`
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
    if (dispatchers.length > 1 && involves(version, ...dispatchers))
      report(
        version,
        "",
        `listed by more than one dispatcher: ${dispatchers
          .map((dispatcher) => locate(dispatcher))
          .join(", ")}`
      );

  // ---- What a reference may point to --------------------------------------

  // A version is reached through its dispatcher, whose $id is the public one:
  // versions are added and withdrawn, and a build can leave one out. A rename
  // wrapper only keeps an old name valid, for the records that still use it.
  const wrapperReference = (doc: SchemaDoc, at: string, target: SchemaDoc) => {
    if (
      kindOf(target) === "rename-wrapper" &&
      !(LISTED.test(at) && kindOf(doc) === "version-dispatcher")
    )
      report(
        doc,
        at,
        `${locate(
          target
        )} is a rename wrapper, which only keeps an old name valid; reference the schema it wraps`
      );
  };
  for (const { doc, at, target } of refs) {
    const lists = LISTED.test(at);
    // A dispatcher versions a record, and is reached where a record is: as
    // the items of an array, alone or in a union, or through a rename wrapper.
    // No property holds one, so nothing that compares what a property allows
    // looks inside one.
    if (
      kindOf(target) === "version-dispatcher" &&
      !LISTED_RECORD.test(at) &&
      !(kindOf(doc) === "rename-wrapper" && INHERITED.test(at))
    )
      report(
        doc,
        at,
        `${locate(
          target
        )} is a version dispatcher, which versions a record; list it in the items of an array of records, alone or in a union`
      );
    const dispatchers = listedBy.get(target) ?? [];
    if (target.version)
      report(
        doc,
        at,
        `${locate(
          target
        )} is a version; reference its dispatcher, which stays in place as versions are added and withdrawn`
      );
    else if (dispatchers.length && !(lists && dispatchers.includes(doc)))
      report(
        doc,
        at,
        `${locate(target)} is a version of ${locate(
          dispatchers[0]
        )}; reference the dispatcher, which stays in place as versions are added and withdrawn`
      );
    else wrapperReference(doc, at, target);
  }
  // A schema around the set may reference a wrapper in it.
  for (const doc of known) {
    if (checked.has(doc)) continue;
    for (const { at, ref } of refsOf(doc)) {
      const target = set.resolve(ref, doc);
      if (target && checked.has(target)) wrapperReference(doc, at, target);
    }
  }

  // ---- Rename wrappers ----------------------------------------------------

  // The schema a rename wrapper wraps.
  const wrappedBy = (doc: SchemaDoc): SchemaDoc | undefined =>
    kindOf(doc) === "rename-wrapper"
      ? resolved(doc, refsIn(doc, "allOf")).find((target) => !target.primitive)
      : undefined;

  // A wrapper around the set still keeps its old name valid for a schema in
  // it, so it is checked whenever it, what it wraps, or a version of that is.
  for (const doc of known) {
    if (kindOf(doc) !== "rename-wrapper" || refsIn(doc, "allOf").length !== 1)
      continue;
    const targets = resolved(doc, refsIn(doc, "allOf"));
    if (
      !involves(
        doc,
        ...targets,
        ...targets.flatMap((target) =>
          kindOf(target) === "version-dispatcher" ? versionsOf(target) : []
        )
      )
    )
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
    const [oldName] = discriminatorNames(doc.node, RENAMED);
    if (oldName === undefined) continue;
    const shapes =
      kind === "version-dispatcher" ? versionsOf(target) : [target];
    for (const shape of shapes) {
      if (!involves(doc, target, shape)) continue;
      const rule = propertiesOf(shape)[RENAMED];
      const accepted = isNode(rule) ? rule.enum : undefined;
      if (!isStringList(accepted) || !accepted.includes(oldName))
        report(
          doc,
          "",
          `wraps ${locate(
            shape
          )}, whose ${RENAMED} must be an enum that accepts ${oldName}`
        );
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
    const declarations = known
      .map((doc) => {
        const rule = propertiesOf(doc)[field];
        return {
          doc,
          values: discriminatorNames(doc.node, field),
          viaEnum: isNode(rule) && !("const" in rule),
        };
      })
      .filter(({ values }) => values.length);

    // Each owner is named by one schema that declares the name, one of the
    // set where it can be.
    const owners = new Map<string, Map<SchemaDoc, SchemaDoc>>();
    for (const { doc, values } of declarations)
      for (const value of values) {
        const byOwner = owners.get(value) ?? new Map<SchemaDoc, SchemaDoc>();
        const owner = ownerOf(doc);
        if (!byOwner.has(owner) || checked.has(doc)) byOwner.set(owner, doc);
        owners.set(value, byOwner);
      }
    for (const [value, byOwner] of owners)
      if (byOwner.size > 1 && involves(...byOwner.keys(), ...byOwner.values()))
        violations.push(
          `${value} is declared by ${[...byOwner.values()]
            .map((doc) => locate(doc))
            .sort()
            .join(
              ", "
            )}; only the versions of one dispatcher, or a rename wrapper and the schema it wraps, share a name`
        );

    // An enum holds a renamed schema's current name and the old names its
    // rename wrappers declare. One wrapper keeps each old name. (Only an
    // object is renamed; an enum elsewhere is reported with its schema.)
    if (field !== RENAMED) continue;
    const wrappers = new Map<string, SchemaDoc[]>();
    for (const { doc, values } of declarations)
      if (kindOf(doc) === "rename-wrapper")
        for (const value of values)
          wrappers.set(value, [...(wrappers.get(value) ?? []), doc]);
    for (const [value, both] of wrappers)
      if (
        both.length > 1 &&
        involves(
          ...both,
          ...both.flatMap((wrapper) => {
            const owner = ownerOf(wrapper);
            return [
              owner,
              ...(kindOf(owner) === "version-dispatcher"
                ? versionsOf(owner)
                : []),
            ];
          })
        )
      )
        violations.push(
          `${value} is the old name in more than one rename wrapper: ${both
            .map((doc) => locate(doc))
            .sort()
            .join(", ")}`
        );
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
      const owner = ownerOf(doc);
      const relatedWrappers = [...wrappers.values()]
        .flat()
        .filter((wrapper) => ownerOf(wrapper) === owner);
      if (!involves(doc, owner, ...relatedWrappers)) continue;
      const wrapped = oldNames.get(owner) ?? new Set<string>();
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

  // ---- Values a schema names ----------------------------------------------

  // The values an enum accepts; for a dispatcher of enums, those of any version.
  const valuesOf = (doc: SchemaDoc): string[] | undefined => {
    return kindOf(doc) === "enum" && isStringList(doc.node.enum)
      ? doc.node.enum
      : undefined;
  };
  // What a property holds: its own definition, or the one it inherits.
  const definition = (
    doc: SchemaDoc,
    name: string,
    seen = new Set<SchemaDoc>()
  ): { doc: SchemaDoc; node: Node } | undefined => {
    if (seen.has(doc)) return undefined;
    seen.add(doc);
    const own = propertiesOf(doc);
    const node = Object.hasOwn(own, name) ? own[name] : undefined;
    if (isNode(node) && Object.keys(node).length) return { doc, node };
    const parent = inherited(doc).get(name);
    return parent && definition(parent, name, seen);
  };
  const referenced = (from: { doc: SchemaDoc; node: Node }) =>
    typeof from.node.$ref === "string"
      ? set.resolve(from.node.$ref, from.doc)
      : undefined;

  // What a property defines, apart from what it is called and described as;
  // and what it allows, which its default and deprecation do not change.
  const NOTES = ["title", "description", "$comment"];
  const ANNOTATIONS = [...NOTES, "default", "deprecated"];
  const identities = new WeakMap<SchemaDoc, number>();
  let nextIdentity = 0;
  const identity = (doc: SchemaDoc): number => {
    let value = identities.get(doc);
    if (value === undefined) {
      value = nextIdentity++;
      identities.set(doc, value);
    }
    return value;
  };
  const normalizeData = (current: unknown): unknown => {
    if (Array.isArray(current))
      return current.map((item) => normalizeData(item));
    if (!isNode(current)) return current;
    return Object.fromEntries(
      Object.keys(current)
        .sort()
        .map((key) => [key, normalizeData(current[key])])
    );
  };
  const canonicalData = (value: unknown) =>
    JSON.stringify(normalizeData(value)) ?? "undefined";
  const canonical = (
    value: unknown,
    from: SchemaDoc,
    ignored: string[] = []
  ): string => {
    const normalize = (current: unknown, root = false): unknown => {
      if (Array.isArray(current)) return current.map((item) => normalize(item));
      if (!isNode(current)) return current;
      const entries = Object.keys(current)
        .filter((key) => !(root && ignored.includes(key)))
        .sort()
        .map((key) => {
          const value = current[key];
          if (key === "$ref" && typeof value === "string") {
            const target = set.resolve(value, from);
            return [
              key,
              target ? { target: identity(target) } : { unresolved: value },
            ];
          }
          const normalized = ["const", "default", "enum", "examples"].includes(
            key
          )
            ? normalizeData(value)
            : normalize(value);
          if (
            ["allOf", "anyOf", "enum", "oneOf", "required", "type"].includes(
              key
            ) &&
            Array.isArray(normalized)
          )
            normalized.sort((left, right) =>
              JSON.stringify(left).localeCompare(JSON.stringify(right))
            );
          return [key, normalized];
        });
      return Object.fromEntries(entries);
    };
    return JSON.stringify(normalize(value, true)) ?? "undefined";
  };
  const defines = (node: Node, doc: SchemaDoc) => canonical(node, doc, NOTES);
  const allows = (node: Node, doc: SchemaDoc) =>
    canonical(node, doc, ANNOTATIONS);
  const branches = (node: Node): unknown[] | undefined =>
    [node.oneOf, node.anyOf].find(Array.isArray);
  const branchKeyword = (node: Node) =>
    Array.isArray(node.oneOf) ? "oneOf" : "anyOf";

  const finiteValues = (
    node: unknown,
    from: SchemaDoc,
    seen = new Set<SchemaDoc>()
  ): unknown[] | undefined => {
    if (!isNode(node)) return undefined;
    if (Object.hasOwn(node, "const")) return [node.const];
    if (Array.isArray(node.enum)) return node.enum;
    if (typeof node.$ref !== "string") return undefined;
    const target = set.resolve(node.$ref, from);
    if (!target || seen.has(target)) return undefined;
    seen.add(target);
    return finiteValues(target.node, target, seen);
  };
  const jsonType = (value: unknown): string =>
    value === null
      ? "null"
      : Array.isArray(value)
      ? "array"
      : typeof value === "object"
      ? "object"
      : typeof value === "number"
      ? Number.isInteger(value)
        ? "integer"
        : "number"
      : typeof value;
  const typesOf = (
    node: unknown,
    from: SchemaDoc,
    seen = new Set<SchemaDoc>()
  ): string[] | undefined => {
    if (!isNode(node)) return undefined;
    if (typeof node.type === "string") return [node.type];
    if (isStringList(node.type)) return node.type;
    if (typeof node.$ref === "string") {
      const target = set.resolve(node.$ref, from);
      if (!target || seen.has(target)) return undefined;
      seen.add(target);
      return typesOf(target.node, target, seen);
    }
    const values = finiteValues(node, from);
    return values ? [...new Set(values.map(jsonType))] : undefined;
  };
  const requiredAlternatives = (
    node: unknown,
    from: SchemaDoc,
    seen = new Set<SchemaDoc>(),
    memo = new Map<SchemaDoc, Set<string>[] | undefined>()
  ): Set<string>[] | undefined => {
    if (!isNode(node)) return undefined;
    if (typeof node.$ref === "string" && Object.keys(node).length === 1) {
      const target = set.resolve(node.$ref, from);
      if (!target || seen.has(target)) return undefined;
      if (memo.has(target)) return memo.get(target);
      seen.add(target);
      const result = requiredAlternatives(target.node, target, seen, memo);
      memo.set(target, result);
      return result;
    }
    let alternatives = [
      new Set(isStringList(node.required) ? node.required : []),
    ];
    for (const key of ["allOf", "anyOf", "oneOf"]) {
      if (!Array.isArray(node[key])) continue;
      const listed = node[key] as unknown[];
      if (!listed.length) return undefined;
      const branchAlternatives = listed.map((branch) =>
        requiredAlternatives(branch, from, new Set(seen), memo)
      );
      if (branchAlternatives.some((each) => !each)) return undefined;
      const choices =
        key === "allOf"
          ? (branchAlternatives as Set<string>[][]).reduce<Set<string>[]>(
              (combined, next) => {
                const result = combined.flatMap((left) =>
                  next.map((right) => new Set([...left, ...right]))
                );
                return result.length <= 64 ? result : [];
              },
              [new Set()]
            )
          : (branchAlternatives as Set<string>[][]).flat();
      if (!choices.length) return undefined;
      alternatives = alternatives.flatMap((left) =>
        choices.map((right) => new Set([...left, ...right]))
      );
      if (alternatives.length > 64) return undefined;
    }
    return alternatives;
  };
  const closedObjectProperties = (
    node: unknown,
    from: SchemaDoc,
    seen = new Set<SchemaDoc>()
  ): Set<string> | undefined => {
    if (!isNode(node)) return undefined;
    if (typeof node.$ref === "string" && Object.keys(node).length === 1) {
      const target = set.resolve(node.$ref, from);
      if (!target || seen.has(target)) return undefined;
      seen.add(target);
      return closedObjectProperties(target.node, target, seen);
    }
    if (
      node.type !== "object" ||
      node.additionalProperties !== false ||
      isNode(node.patternProperties)
    )
      return undefined;
    return new Set(isNode(node.properties) ? Object.keys(node.properties) : []);
  };
  const disjoint = (
    left: unknown,
    leftDoc: SchemaDoc,
    right: unknown,
    rightDoc: SchemaDoc
  ): boolean => {
    const leftValues = finiteValues(left, leftDoc);
    const rightValues = finiteValues(right, rightDoc);
    if (leftValues && rightValues)
      return leftValues.every(
        (value) =>
          !rightValues.some(
            (other) => canonicalData(value) === canonicalData(other)
          )
      );
    const leftTypes = leftValues
      ? [...new Set(leftValues.map(jsonType))]
      : typesOf(left, leftDoc);
    const rightTypes = rightValues
      ? [...new Set(rightValues.map(jsonType))]
      : typesOf(right, rightDoc);
    const typesOverlap = (a: string, b: string) =>
      a === b ||
      (a === "integer" && b === "number") ||
      (a === "number" && b === "integer");
    if (
      leftTypes &&
      rightTypes &&
      !leftTypes.some((a) => rightTypes.some((b) => typesOverlap(a, b)))
    )
      return true;
    const leftProperties = closedObjectProperties(left, leftDoc);
    const rightProperties = closedObjectProperties(right, rightDoc);
    if (!leftProperties || !rightProperties) return false;
    const excludesRequired = (required: Set<string>[], allowed: Set<string>) =>
      required.every((branch) =>
        [...branch].some((name) => !allowed.has(name))
      );
    const leftRequired = requiredAlternatives(left, leftDoc);
    const rightRequired = requiredAlternatives(right, rightDoc);
    return (
      (!!leftRequired && excludesRequired(leftRequired, rightProperties)) ||
      (!!rightRequired && excludesRequired(rightRequired, leftProperties))
    );
  };
  // What is wrong with `own` as an override of `from`, if anything. Three
  // overrides allow only what `from` allows: a const or a rename enum that
  // names values of the enum `from` references, and a union of some of the
  // schemas `from` lists.
  const widening = (
    own: Node,
    ownDoc: SchemaDoc,
    from: { doc: SchemaDoc; node: Node }
  ): string | undefined => {
    if (allows(own, ownDoc) === allows(from.node, from.doc)) return undefined;
    const names =
      typeof own.const === "string"
        ? [own.const]
        : isStringList(own.enum)
        ? own.enum
        : undefined;
    const target = referenced(from);
    const values = target && valuesOf(target);
    const [fewer, all] = [branches(own), branches(from.node)];
    const listed = (branch: unknown, other: unknown) =>
      canonical(branch, ownDoc) === canonical(other, from.doc);
    if (names && values) {
      const missing = names.filter((name) => !values.includes(name));
      return missing.length
        ? `${missing.join(", ")} is not in ${locate(target!)}, which ${locate(
            from.doc
          )} references`
        : undefined;
    }
    const remaining = fewer && all ? [...all] : undefined;
    let matched = Boolean(remaining);
    if (remaining && fewer)
      for (const branch of fewer) {
        const index = remaining.findIndex((other) => listed(branch, other));
        if (index < 0) {
          matched = false;
          break;
        }
        remaining.splice(index, 1);
      }
    const safelyNarrowed =
      matched &&
      remaining &&
      (branchKeyword(from.node) !== "oneOf" ||
        fewer!.every((branch) =>
          remaining.every((other) => disjoint(branch, ownDoc, other, from.doc))
        ));
    return safelyNarrowed
      ? undefined
      : `changes what ${locate(
          from.doc
        )} defines; a schema only narrows an inherited property, to a const or names from the enum it references, or to some of the schemas of its union`;
  };

  for (const doc of docs) {
    if (kindOf(doc) !== "object") continue;
    // Two primitives that give one property different definitions leave the
    // tools to pick one, and they do not all pick the same.
    const given = new Map<string, { doc: SchemaDoc; node: Node }>();
    for (const parent of parentsOf(doc))
      for (const name of new Set([
        ...Object.keys(propertiesOf(parent)),
        ...inherited(parent).keys(),
      ])) {
        const from = definition(parent, name);
        const other = given.get(name);
        if (!from) continue;
        if (!other) given.set(name, from);
        else if (
          other.doc !== from.doc &&
          defines(other.node, other.doc) !== defines(from.node, from.doc)
        )
          report(
            doc,
            pointer("allOf"),
            `${locate(other.doc)} and ${locate(
              from.doc
            )} define ${name} differently; a property has one definition`
          );
      }
    // A schema may narrow a property it inherits, and never widen or replace
    // it: allOf applies the inherited definition as well.
    for (const [name, node] of Object.entries(propertiesOf(doc))) {
      const from = given.get(name);
      if (!isNode(node) || !Object.keys(node).length || !from) continue;
      const problem = doc.primitive
        ? defines(node, doc) === defines(from.node, from.doc)
          ? undefined
          : `${locate(doc)} and ${locate(
              from.doc
            )} define ${name} differently; a property has one definition`
        : widening(node, doc, from);
      if (problem) report(doc, pointer("properties", name), problem);
    }
    // A default on a reference is one of the values of the enum it references.
    // (A default on a value is checked with the value.)
    for (const [name, node] of Object.entries(propertiesOf(doc))) {
      if (!isNode(node) || !("$ref" in node) || !("default" in node)) continue;
      const target = referenced({ doc, node });
      const values = target && valuesOf(target);
      if (target && !values?.includes(node.default as string))
        report(
          doc,
          pointer("properties", name, "default"),
          values
            ? `${JSON.stringify(node.default)} is not a value of ${locate(
                target
              )}`
            : "a default on a reference names a value of the enum it references"
        );
    }
    // A rule selects on a boolean, or on one of the values of an enum. A
    // selector for a value the enum lacks is a branch no record can take.
    const selectors = (branches: unknown, at: string) => {
      if (!Array.isArray(branches)) return;
      branches.forEach((branch, i) => {
        if (!isNode(branch)) return;
        for (const key of ["oneOf", "anyOf"])
          selectors(branch[key], at + pointer(i, key));
        for (const [name, selector] of Object.entries(
          isNode(branch.properties) ? branch.properties : {}
        )) {
          const chosen = isNode(selector) ? selector.const : undefined;
          const property = definition(doc, name);
          if (chosen === undefined || !property) continue;
          const target = referenced(property);
          const values = target && valuesOf(target);
          const fits =
            property.node.type === "boolean"
              ? typeof chosen === "boolean"
              : values?.includes(chosen as string);
          if (!fits && (target || !("$ref" in property.node)))
            report(
              doc,
              at + pointer(i, "properties", name),
              values
                ? `${JSON.stringify(chosen)} is not a value of ${locate(
                    target!
                  )}, which ${name} holds`
                : property.node.type === "boolean"
                ? `${JSON.stringify(
                    chosen
                  )} is not a boolean literal, which a rule needs to select on ${name}`
                : `a rule selects on a boolean or on a reference to an enum, with one of its values; ${name} is neither`
            );
        }
      });
    };
    for (const key of ["oneOf", "anyOf"])
      selectors(doc.node[key], pointer(key));
  }

  return { violations, uses, refs };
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
    else if (!doc.node.$id.startsWith(main_schema_base) || !PATH.test(doc.name))
      unnamed.push(
        `${doc.name}: an $id is ${main_schema_base} followed by the file's path under /schema, such as objects/Stakeholder.schema.json`
      );
    else if (byId.has(doc.node.$id))
      unnamed.push(`${doc.name}: another schema has the same $id`);
    else {
      byId.set(doc.node.$id, doc);
      byPath.set(doc.name, doc);
    }
  }
  const { violations, refs } = checkSchemaSet({
    docs: all,
    resolve: (ref) => byId.get(ref),
  });
  violations.push(...unnamed);
  const docs = [...byPath.values()];
  const report = (path: string, at: string, message: string) =>
    violations.push(`${at ? `${path}#${at}` : path}: ${message}`);
  // Whether a violation is already reported at a place, or with `inside`
  // anywhere within it. A second one there would say the same thing twice.
  const reported = (path: string, at: string, inside = false) =>
    violations.some(
      (found) =>
        found.startsWith(`${path}#${at}: `) ||
        (inside && found.startsWith(`${path}#${at}/`))
    );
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

  // ---- What every schema file states --------------------------------------

  for (const doc of docs)
    for (const keyword of HEADER)
      if (!(keyword in doc.node))
        report(doc.name, "", `a schema file states its ${keyword}`);

  // ---- Which folders a reference may reach into ---------------------------

  // An object stands alone in its file: other objects point to it by id, and
  // only a file schema holds objects. Nothing holds a file.
  // (A reference already reported, as one to a version is, is left at that.)
  for (const { doc, at, target } of refs) {
    const composition = INHERITED.test(at) || LISTED.test(at);
    if (composition && !target.name.startsWith("files/")) continue;
    if (reported(doc.name, at)) continue;
    if (target.name.startsWith("files/"))
      report(
        doc.name,
        at,
        `${target.name} is a file schema, which nothing references`
      );
    else if (
      target.name.startsWith("objects/") &&
      !doc.name.startsWith("files/")
    )
      report(
        doc.name,
        at,
        `${target.name} is an object, which only a file schema holds; hold its id in a string, or reference a type`
      );
  }

  // A file schema is a schema built on the common file primitive. Merely
  // placing an otherwise valid object schema in files/ does not make it one.
  for (const doc of docs) {
    if (!doc.name.startsWith("files/")) continue;
    const seen = new Set<SchemaDoc>();
    const inherits = (from: SchemaDoc): boolean => {
      if (seen.has(from)) return false;
      seen.add(from);
      return (
        from.name === FILE_PRIMITIVE ||
        refs.some(
          ({ doc: owner, at, target }) =>
            owner === from && INHERITED.test(at) && inherits(target)
        )
      );
    };
    const inheritsFile = inherits(doc);
    if (!inheritsFile)
      report(
        doc.name,
        pointer("allOf"),
        `a file schema inherits ${FILE_PRIMITIVE}`
      );
  }

  // A file's items are its objects.
  for (const doc of docs) {
    const items = propertiesOf(doc).items;
    const at = pointer("properties", "items");
    if (!doc.name.startsWith("files/")) continue;
    if (reported(doc.name, at, true)) continue;
    if (!isNode(items)) {
      if (
        !discriminatorNames(doc.node, "file_type").includes("OCF_MANIFEST_FILE")
      )
        report(
          doc.name,
          at,
          "a file's items is an array of objects, each a $ref"
        );
      continue;
    }
    const held = refs.filter(
      (ref) => ref.doc === doc && ref.at.startsWith(at + "/items")
    );
    if (items.type !== "array" || !held.length)
      report(
        doc.name,
        at,
        "a file's items is an array of objects, each a $ref"
      );
    for (const { at, target } of held)
      if (!target.name.startsWith("objects/"))
        report(
          doc.name,
          at,
          `${target.name} is not an object; a file's items are schemas in objects/`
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
      const rule = propertiesOf(doc)[field];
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
        // (An inherited object_type that misses the enum is reported above.)
        if (!allowed.has(value) && !reported(path, at))
          report(path, at, `${value} is not in ${names}`);
      }
    }
    for (const value of list)
      if (!declared.has(value))
        report(names, "", `no schema declares ${value}`);
  }

  return violations;
}
