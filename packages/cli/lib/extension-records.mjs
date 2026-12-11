// Reads the record types an extension's schema declares, and where its
// records sit in a payload.
//
// The schema is first held to OCF's approved patterns (DesignPatterns.md,
// "Approved Patterns"), as a bundle: the root schema describes the payload,
// and `definitions` holds the others. What follows reads only those patterns,
// so it never has to guess at a shape it does not know.
import { checkSchemaSet, locate } from "../build/SchemaConventions.js";
import {
  discriminatorNames,
  isBareRef,
  isNode,
  pointer,
  schemaKind,
} from "../build/SchemaPatterns.js";

const names = (doc) => discriminatorNames(doc.node, "object_type");

// `core` maps each core schema's $id to the schema. `base` is the URL its
// folders sit under, which tells a primitive from the schemas built on one.
export function extensionRecords(schema, core, base) {
  // A schema without a usable $id is still checked, under a placeholder.
  let root = "https://extension.invalid/schema";
  let badId = false;
  if (typeof schema?.$id === "string")
    try {
      const url = new URL(schema.$id, root);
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
  const file = root;
  const entry = { name: file, at: "", node: schema, primitive: false };
  const local = new Map();
  const docs = [{ ...entry, bundle: "root" }];
  if (isNode(schema?.definitions))
    for (const [name, node] of Object.entries(schema.definitions)) {
      // An entry that is not a schema is reported with the root.
      if (!isNode(node)) continue;
      const at = pointer("definitions", name);
      const doc = { ...entry, at, node, bundle: "definition" };
      local.set("#" + at, doc);
      docs.push(doc);
    }
  // A $ref names a schema of this file as #/definitions/<name>, or a core
  // schema by its URL.
  const external = new Map();
  // An extension's payloads are validated against an ObjectType enum that
  // also lists the names of the package's extensions (compileExtension), so
  // the names this schema declares are values of that enum here too.
  const objectType = base + "enums/ObjectType.schema.json";
  const own = docs.flatMap((doc) => (isNode(doc.node) ? names(doc) : []));
  function resolve(ref) {
    if (local.has(ref)) return local.get(ref);
    if (!Object.hasOwn(core, ref)) return undefined;
    if (!external.has(ref))
      external.set(ref, {
        name: ref,
        at: "",
        node:
          ref === objectType && Array.isArray(core[ref].enum)
            ? { ...core[ref], enum: [...core[ref].enum, ...own] }
            : core[ref],
        primitive: ref.startsWith(base + "primitives/"),
        core: true,
      });
    return external.get(ref);
  }

  // The core dispatchers say which core schemas are versions, so a reference
  // to one is reported as it is in /schema.
  const context = Object.keys(core)
    .filter((id) => schemaKind(core[id]) === "version-dispatcher")
    .map(resolve);
  const {
    violations,
    uses,
    refs: held,
  } = checkSchemaSet({ docs, context, resolve });
  const report = (doc, at, message) =>
    violations.push(locate(doc, at) + ": " + message);
  if (badId)
    report(docs[0], pointer("$id"), "an $id is a URL without a fragment");
  // An extension builds on core types and enums. It points to a core object
  // with an ObjectReference, as core objects point to each other by id.
  for (const { doc, at, target } of held)
    if (
      target.core &&
      !/^\/allOf\/\d+$/.test(at) &&
      /^(objects|files)\//.test(target.name.slice(base.length))
    )
      report(
        doc,
        at,
        `${target.name} is a core ${
          target.name.slice(base.length).startsWith("files/")
            ? "file"
            : "object"
        } schema; an extension holds core types and enums, and points to a core object with an ObjectReference`
      );
  const kind = (doc) => schemaKind(doc.node);
  const refs = (list) =>
    (Array.isArray(list) ? list : [])
      .filter(isBareRef)
      .map(({ $ref }) => resolve($ref))
      .filter(Boolean);
  // Core schemas hold core records, which an extension's file never does.
  const versions = (doc) => refs(doc.node.anyOf).filter((v) => !v.core);

  // ---- Records ---------------------------------------------------------------

  // A schema with an object_type is a record: it names its type, and carries
  // a string id that references can point to.
  function parts(doc, seen = new Set()) {
    if (seen.has(doc)) return [];
    seen.add(doc);
    return [doc, ...refs(doc.node.allOf).flatMap((p) => parts(p, seen))];
  }
  // An id is a string: declared so, or a reference to a string type.
  const isString = (property) =>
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
    // references() reads any object with an object_type and an object_id as
    // a reference, so a record cannot carry both.
    if (Object.hasOwn(doc.node.properties, "object_id"))
      report(
        doc,
        pointer("properties", "object_id"),
        "object_id belongs to an ObjectReference; a record that had one would be read as a reference to its own type"
      );
    const chain = parts(doc);
    const required = new Set(chain.flatMap(({ node }) => node.required ?? []));
    const stringId = chain.some(({ node }) => isString(node.properties?.id));
    if (!stringId || !required.has("id") || !required.has("object_type"))
      report(
        doc,
        "",
        "a record declares a string id, and requires id and object_type"
      );
  }

  // ---- Where records sit -----------------------------------------------------

  // The payload is one record, or an object whose arrays hold records.
  const locations = [];
  const types = (doc) =>
    doc.core
      ? []
      : kind(doc) === "version-dispatcher"
      ? versions(doc).flatMap(names)
      : names(doc);
  // The records each array of a schema holds, by the array's property name.
  function* arrays(node) {
    for (const [field, property] of Object.entries(
      isNode(node.properties) ? node.properties : {}
    )) {
      const items =
        isNode(property) && property.type === "array" && property.items;
      if (!isNode(items)) continue;
      const branches = [items.oneOf, items.anyOf].find(Array.isArray) ?? [];
      for (const doc of refs([items, ...branches]))
        if (types(doc).length) yield [field, doc];
    }
  }
  const at = (doc) => (doc.at ? file + "#" + doc.at : root);
  const [payload] = docs;
  switch (kind(payload)) {
    case "version-dispatcher":
      // A dispatcher has no properties, so it declares no arrays, and nothing
      // reads an array from inside a version. Each version is one record of
      // this extension that holds no arrays of records.
      if (
        refs(schema.anyOf).some(
          (version) =>
            !types(version).length || !arrays(version.node).next().done
        )
      )
        report(
          payload,
          "",
          "a payload that is a version dispatcher versions one record; declare arrays of records in the payload's own properties, and version each record in its array's items"
        );
      else
        locations.push({
          field: null,
          types: new Set(types(payload)),
          uri: root,
        });
      break;
    case "object":
      if (types(payload).length)
        locations.push({
          field: null,
          types: new Set(types(payload)),
          uri: root,
        });
      for (const [field, doc] of arrays(schema))
        locations.push({ field, types: new Set(types(doc)), uri: at(doc) });
      break;
    case undefined:
      // Reported above as not an approved kind of schema.
      break;
    default:
      report(
        payload,
        "",
        "a payload schema is an object schema, or a version dispatcher over one record"
      );
  }

  if (violations.length) throw new Error(violations.join("\n"));

  // ---- Names -----------------------------------------------------------------

  // Every declared name is reserved. A renamed record's enum lists its current
  // name and the old names its rename wrappers declare; all of them identify
  // the same records, under the current name.
  const declared = new Set(docs.flatMap(names));
  const old = new Set(
    docs.filter((doc) => kind(doc) === "rename-wrapper").flatMap(names)
  );
  const aliases = new Map();
  for (const doc of docs) {
    if (kind(doc) !== "object" || names(doc).length < 2) continue;
    const current = names(doc).find((name) => !old.has(name));
    for (const name of names(doc)) aliases.set(name, current);
  }
  // A narrowed reference names the type its target must have.
  const namedReferences = new Set(
    uses
      .filter(({ pattern }) => pattern === "narrowed-reference")
      .map(({ node }) => node.allOf[1].properties.object_type.const)
  );
  return { root, names: declared, aliases, locations, namedReferences };
}
