/**
 * Reads an extension's schema: the record types it declares, and where its
 * records sit in a payload.
 *
 * The schema is first held to OCF's approved patterns (DesignPatterns.md,
 * "Approved Patterns"), as a bundle: the root schema describes the payload,
 * and `definitions` holds the others. What follows reads only those patterns,
 * so it never has to guess at a shape it does not know.
 *
 * The `ocf` CLI reads every registered extension schema here, and so can any
 * tool that gates a registry: there is one reader, as there is one checker.
 */
import type { SchemaRegistry } from "./SchemaComposer.js";
import {
  checkSchemaSet,
  INHERITED,
  locate,
  propertiesOf,
  type SchemaDoc,
} from "./SchemaConventions.js";
import { schemaFolder, schemaPath } from "./SchemaIds.js";
import {
  discriminatorNames,
  isBareRef,
  isNode,
  pointer,
  schemaKind,
  type Node,
} from "./SchemaPatterns.js";

/** Where an extension's payload holds referenceable records. */
export interface RecordLocation {
  /** The payload's array property that holds them; null for the payload itself. */
  field: string | null;
  /** The object_type names a record there may carry. */
  types: Set<string>;
  /** The URI of the schema a record there matches. */
  uri: string;
}

/** What an extension's schema declares. */
export interface ExtensionSchema {
  /**
   * What is wrong with the schema, one line each. When there is anything,
   * nothing else is read from it: the other fields are empty.
   */
  violations: string[];
  /** The URI the schema is known by: its `$id`, without a fragment. */
  root: string;
  /**
   * Every object_type name the schema declares. Each is reserved.
   *
   * A name the core schemas declare too is listed here, and is not a
   * violation: whether a profile may share it depends on the graduation
   * pointer of its registry entry and on the OCF release of the package
   * (OCIP-0001 §5, §9), which the caller knows and this reader does not.
   */
  names: Set<string>;
  /** Each name of a renamed record, with the record's current name. */
  aliases: Map<string, string>;
  locations: RecordLocation[];
  /** The object types its narrowed references name. */
  namedReferences: Set<string>;
}

const OBJECT_TYPE = "enums/ObjectType.schema.json";

type Doc = SchemaDoc & { core?: boolean };
const names = (doc: Doc) => discriminatorNames(doc.node, "object_type");
const kind = (doc: Doc) => schemaKind(doc.node);

/**
 * Checks and reads `schema`, an extension's schema as its registry publishes
 * it. `core` maps each core schema's `$id` to the schema, for the OCF release
 * the extension is read against; the extension's `$ref`s name them as `core`
 * does.
 */
export function readExtensionSchema(
  schema: unknown,
  core: SchemaRegistry
): ExtensionSchema {
  // A schema without a usable $id is still checked, under a placeholder.
  let root = "https://extension.invalid/schema";
  let badId = false;
  const id = isNode(schema) ? schema.$id : undefined;
  // An $id is a URL of its own: one that only means something beside another
  // URL names nothing here. (An $id that is not a string is reported with
  // the root.)
  if (typeof id === "string")
    try {
      const url = new URL(id);
      if (url.hash) badId = true;
      else {
        // An $id may end in "#", as draft-07's own does. It names the same
        // schema, and a record's location is a fragment added to this.
        url.hash = "";
        root = url.href;
      }
    } catch {
      badId = true;
    }
  const refused = (violations: string[]): ExtensionSchema => ({
    violations,
    root,
    names: new Set(),
    aliases: new Map(),
    locations: [],
    namedReferences: new Set(),
  });
  const entry = { name: root, at: "", node: schema as Node, primitive: false };
  const local = new Map<string, Doc>();
  const docs: Doc[] = [{ ...entry, bundle: "root" }];
  if (isNode(schema) && isNode(schema.definitions))
    for (const [name, node] of Object.entries(schema.definitions)) {
      // An entry that is not a schema is reported with the root.
      if (!isNode(node)) continue;
      const at = pointer("definitions", name);
      const doc: Doc = { ...entry, at, node, bundle: "definition" };
      local.set("#" + at, doc);
      docs.push(doc);
    }
  // A $ref names a schema of this file as #/definitions/<name>, or a core
  // schema by its URL.
  const external = new Map<string, Doc>();
  // An extension's payloads are validated against an ObjectType enum that
  // also lists the names of the package's extensions, so the names this
  // schema declares are values of that enum here too.
  const own = docs.flatMap((doc) => (isNode(doc.node) ? names(doc) : []));
  function resolve(ref: string): Doc | undefined {
    const found = local.get(ref);
    if (found) return found;
    if (!Object.hasOwn(core, ref)) return undefined;
    if (!external.has(ref)) {
      const node = core[ref] as Node;
      external.set(ref, {
        name: ref,
        at: "",
        node:
          schemaPath(ref) === OBJECT_TYPE && Array.isArray(node.enum)
            ? { ...node, enum: [...node.enum, ...own] }
            : node,
        primitive: schemaFolder(ref) === "primitives",
        core: true,
      });
    }
    return external.get(ref);
  }

  // The core dispatchers say which core schemas are versions, so a reference
  // to one is reported as it is in /schema.
  const context = Object.keys(core)
    .filter((ref) => schemaKind(core[ref]) === "version-dispatcher")
    .map((ref) => resolve(ref)!);
  let found: ReturnType<typeof checkSchemaSet>;
  try {
    found = checkSchemaSet({ docs, context, resolve });
  } catch (error) {
    // The checker recurses, and a schema too deep for the call stack is refused.
    if (!(error instanceof RangeError)) throw error;
    return refused([root + ": nests or chains its schemas too deep to check"]);
  }
  const { violations, uses, refs: held } = found;
  const report = (doc: Doc, at: string, message: string) =>
    violations.push(locate(doc, at) + ": " + message);
  if (badId)
    report(docs[0], pointer("$id"), "an $id is a URL without a fragment");
  // An extension builds on core types and enums. It points to a core object
  // with an ObjectReference, as core objects point to each other by id.
  for (const { doc, at, target } of held as {
    doc: Doc;
    at: string;
    target: Doc;
  }[]) {
    const folder = target.core ? schemaFolder(target.name) : undefined;
    if ((folder === "objects" || folder === "files") && !INHERITED.test(at))
      report(
        doc,
        at,
        `${target.name} is a core ${
          folder === "files" ? "file" : "object"
        } schema; an extension holds core types and enums, and points to a core object with an ObjectReference`
      );
  }
  const refs = (list: unknown): Doc[] =>
    (Array.isArray(list) ? list : [])
      .filter(isBareRef)
      .map(({ $ref }) => resolve($ref))
      .filter((doc): doc is Doc => doc !== undefined);
  // Core schemas hold core records, which an extension's file never does.
  const versions = (doc: Doc) => refs(doc.node.anyOf).filter((v) => !v.core);

  // ---- Records -------------------------------------------------------------

  // A schema with an object_type is a record: it names its type, and carries
  // a string id that references can point to.
  // A set is read in the order it grows, so a chain of any length is followed.
  function parts(doc: Doc): Doc[] {
    const found = new Set([doc]);
    for (const part of found)
      for (const parent of refs(part.node.allOf)) found.add(parent);
    return [...found];
  }
  // An id is a string: declared so, or a reference to a string type.
  const isString = (property: unknown) =>
    isNode(property) &&
    (property.type === "string" ||
      (typeof property.$ref === "string" &&
        schemaKind(resolve(property.$ref)?.node) === "string-type"));
  for (const doc of docs) {
    if (kind(doc) !== "object" || !isNode(doc.node.properties)) continue;
    if (!Object.hasOwn(doc.node.properties, "object_type")) continue;
    if (!names(doc).length) {
      report(
        doc,
        pointer("properties", "object_type"),
        "declare a record's object_type with a string const, or with an enum for a rename"
      );
      continue;
    }
    // A validator reads any object with an object_type and an object_id as a
    // reference, so a record cannot carry both.
    if (Object.hasOwn(doc.node.properties, "object_id"))
      report(
        doc,
        pointer("properties", "object_id"),
        "object_id belongs to an ObjectReference; a record that had one would be read as a reference to its own type"
      );
    const chain = parts(doc);
    const required = new Set(
      chain.flatMap(({ node }) =>
        Array.isArray(node.required) ? node.required : []
      )
    );
    const stringId = chain.some((part) => isString(propertiesOf(part).id));
    if (!stringId || !required.has("id") || !required.has("object_type"))
      report(
        doc,
        "",
        "a record declares a string id, and requires id and object_type"
      );
  }

  // ---- Where records sit ---------------------------------------------------

  // The payload is one record, or an object whose arrays hold records.
  const locations: RecordLocation[] = [];
  const types = (doc: Doc): string[] =>
    doc.core
      ? []
      : kind(doc) === "version-dispatcher"
      ? versions(doc).flatMap(names)
      : names(doc);
  // The records each array of a schema holds, by the array's property name.
  function arrays(holder: Doc): [string, Doc][] {
    const found: [string, Doc][] = [];
    for (const [field, property] of Object.entries(propertiesOf(holder))) {
      const items =
        isNode(property) && property.type === "array" && property.items;
      if (!isNode(items)) continue;
      const branches = [items.oneOf, items.anyOf].find(Array.isArray) ?? [];
      for (const doc of refs([items, ...branches]))
        if (types(doc).length) found.push([field, doc]);
    }
    return found;
  }
  const [payload] = docs;
  const whole = (): RecordLocation => ({
    field: null,
    types: new Set(types(payload)),
    uri: root,
  });
  switch (kind(payload)) {
    case "version-dispatcher":
      // A dispatcher has no properties, so it declares no arrays, and nothing
      // reads an array from inside a version. Each version is one record of
      // this extension that holds no arrays of records.
      if (
        refs(payload.node.anyOf).some(
          (version) => !types(version).length || arrays(version).length
        )
      )
        report(
          payload,
          "",
          "a payload that is a version dispatcher versions one record; declare arrays of records in the payload's own properties, and version each record in its array's items"
        );
      else locations.push(whole());
      break;
    case "object":
      if (types(payload).length) locations.push(whole());
      for (const [field, doc] of arrays(payload))
        locations.push({
          field,
          types: new Set(types(doc)),
          uri: root + "#" + doc.at,
        });
      break;
    default:
    // Any other root is reported above: as not an approved kind of schema,
    // or as a kind that is not a payload.
  }
  // Version one record at a time. A version of a record in an array holds no
  // arrays of records either: give those records a dispatcher of their own.
  for (const doc of docs)
    if (
      doc !== payload &&
      kind(doc) === "version-dispatcher" &&
      versions(doc).some((version) => arrays(version).length)
    )
      report(
        doc,
        "",
        "a version dispatcher versions one record, and a version holds no arrays of records; declare arrays of records in the payload's own properties, and version each record in its array's items"
      );

  if (violations.length) return refused(violations);

  // ---- Names ---------------------------------------------------------------

  // Every declared name is reserved. A renamed record's enum lists its current
  // name and the old names its rename wrappers declare; all of them identify
  // the same records, under the current name.
  const declared = new Set(docs.flatMap(names));
  const old = new Set(
    docs.filter((doc) => kind(doc) === "rename-wrapper").flatMap(names)
  );
  const aliases = new Map<string, string>();
  for (const doc of docs) {
    if (kind(doc) !== "object" || names(doc).length < 2) continue;
    const current = names(doc).find((name) => !old.has(name))!;
    for (const name of names(doc)) aliases.set(name, current);
  }
  // A narrowed reference names the type its target must have. The checker
  // has confirmed its shape.
  const namedReferences = new Set(
    uses
      .filter(({ pattern }) => pattern === "narrowed-reference")
      .map(
        ({ node }) =>
          (
            node as {
              allOf: { properties: { object_type: { const: string } } }[];
            }
          ).allOf[1].properties.object_type.const
      )
  );
  return {
    violations,
    root,
    names: declared,
    aliases,
    locations,
    namedReferences,
  };
}
