/**
 * Checks a set of schemas against OCF's approved patterns, described in
 * docs/explainers/DesignPatterns.md ("Approved Patterns").
 *
 * SchemaPatterns.ts checks what each schema may contain. This file adds the
 * rules that need more than one schema: that every $ref resolves, and that a
 * primitive is reached only through allOf.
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
  isNode,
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
  /** Every `$ref` of the set that resolves, with the schema it points to. */
  refs: SchemaRef[];
}
export interface SchemaRef {
  doc: SchemaDoc;
  /** JSON pointer, within `doc`, of the node that holds the `$ref`. */
  at: string;
  target: SchemaDoc;
}

// What the root of every schema file states. ($comment holds the copyright
// notice, which has a check of its own.)
const HEADER = ["$schema", "$id", "title", "description"];

// The kinds of schema each folder of /schema holds.
const FOLDER_KINDS: { [folder: string]: SchemaKind[] } = {
  "enums/": ["enum", "version-dispatcher"],
  "files/": ["object"],
  "objects/": ["object", "rename-wrapper", "version-dispatcher"],
  "primitives/": ["object"],
  "types/": ["object", "string-type", "version-dispatcher"],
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

/** How a violation names a schema, or a keyword inside it. */
export const locate = (doc: SchemaDoc, at = ""): string =>
  doc.at + at ? `${doc.name}#${doc.at}${at}` : doc.name;

export function checkSchemaSet(set: SchemaSet): SchemaSetReport {
  const violations: string[] = [];
  const uses: (PatternUse & { doc: SchemaDoc })[] = [];
  const refs: SchemaRef[] = [];
  const report = (doc: SchemaDoc, at: string, message: string) =>
    violations.push(`${locate(doc, at)}: ${message}`);

  // ---- Each schema by itself ----------------------------------------------

  for (const doc of set.docs) {
    const found = checkSchemaPatterns(doc.node, { open: doc.primitive });
    for (const { at, message } of found.violations) report(doc, at, message);
    for (const use of found.uses) uses.push({ ...use, doc });
    for (const { at, ref } of found.refs) {
      const target = set.resolve(ref, doc);
      if (target) refs.push({ doc, at, target });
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

  return violations;
}
