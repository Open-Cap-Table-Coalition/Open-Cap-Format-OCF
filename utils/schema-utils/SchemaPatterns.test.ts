import { describe, expect, it } from "@jest/globals";

import {
  checkSchemaPatterns,
  PATTERNS,
  type Pattern,
  type PatternOptions,
} from "./SchemaPatterns.js";

// docs/explainers/DesignPatterns.md ("Approved Patterns") describes each
// pattern. Anything a schema does that is not one of them is a violation.

type Schema = Record<string, any>;

const ref = (name: string) => ({ $ref: "https://example.test/" + name });

// One schema of each kind. Every approved pattern appears in this set.
const object = (): Schema => ({
  $schema: "http://json-schema.org/draft-07/schema",
  $id: "https://example.test/objects/Thing.schema.json",
  title: "Thing",
  description: "A thing.",
  $comment: "Copyright",
  "x-ocf-stability": "alpha",
  type: "object",
  allOf: [ref("primitives/Object")],
  properties: {
    id: {},
    object_type: { const: "THING" },
    name: { type: "string", description: "A name.", minLength: 1 },
    email: { type: "string", format: "email", title: "Email" },
    count: { type: "integer", minimum: 0, default: 0 },
    active: { type: "boolean", default: false, $comment: "A flag." },
    old_name: { type: "string", deprecated: true },
    kind: { $ref: "https://example.test/enums/Kind", default: "A" },
    tags: { type: "array", items: { type: "string" }, uniqueItems: true },
    parts: { type: "array", items: ref("types/Part"), minItems: 1 },
    events: {
      type: "array",
      items: { anyOf: [ref("types/A"), ref("types/B")] },
    },
    owner: { oneOf: [ref("types/A"), { type: "null" }], description: "Owner." },
    path: { type: "string" },
    uri: { type: "string" },
  },
  required: ["id", "object_type"],
  additionalProperties: false,
});
const enumeration = (): Schema => ({
  title: "Kind",
  type: "string",
  enum: ["A", "B"],
});
const stringType = (): Schema => ({
  title: "Code",
  type: "string",
  pattern: "^[A-Z]{2}$",
  minLength: 2,
  maxLength: 2,
});
const dispatcher = (): Schema => ({
  title: "Terms",
  "x-ocf-version-dispatcher": true,
  anyOf: [ref("versions/Terms.v1"), ref("versions/Terms.v2")],
});

function check(schema: Schema, options?: PatternOptions): string[] {
  return checkSchemaPatterns(schema, options).violations.map(
    ({ at, message }) => `${at}: ${message}`
  );
}
// The baseline with one change, which must produce exactly one violation.
function broken(
  base: () => Schema,
  change: (schema: Schema) => void,
  at: string,
  ...parts: string[]
) {
  const schema = base();
  change(schema);
  const violations = check(schema);
  expect(violations).toHaveLength(1);
  expect(violations[0].startsWith(at + ": ")).toBe(true);
  for (const part of parts) expect(violations[0]).toContain(part);
}

describe("checkSchemaPatterns", () => {
  it("accepts one schema of each kind, and together they use every pattern", () => {
    const used = new Set<Pattern>();
    for (const schema of [
      object(),
      enumeration(),
      stringType(),
      dispatcher(),
    ]) {
      const { violations, uses } = checkSchemaPatterns(schema);
      expect(violations).toEqual([]);
      for (const { pattern } of uses) used.add(pattern);
    }
    expect([...used].sort()).toEqual(Object.keys(PATTERNS).sort());
  });

  it("reports where each pattern is used", () => {
    const { uses } = checkSchemaPatterns(object());
    const at = (pattern: Pattern) =>
      uses.filter((use) => use.pattern === pattern).map((use) => use.at);
    expect(at("object")).toEqual([""]);
    expect(at("inheritance")).toEqual(["/allOf"]);
  });

  it("lists every $ref", () => {
    expect(checkSchemaPatterns(object()).refs).toEqual(
      [["/allOf/0", "primitives/Object"]].map(([at, name]) => ({
        at,
        ref: "https://example.test/" + name,
      }))
    );
  });

  describe("schema kinds", () => {
    it("rejects a schema that is none of the kinds", () => {
      expect(check({ type: "array", items: { type: "string" } })).toEqual([
        expect.stringMatching(/^: .*object schema.*enum.*string type/),
      ]);
      expect(check({ title: "Nothing" })).toHaveLength(1);
      expect(check({ type: "integer" })).toHaveLength(1);
    });

    it("requires draft-07", () => {
      broken(
        object,
        (s) => (s.$schema = "https://json-schema.org/draft/2020-12/schema"),
        "/$schema",
        "draft-07"
      );
    });
  });

  describe("object schemas", () => {
    it("declare properties", () => {
      expect(check({ type: "object", additionalProperties: false })).toEqual([
        ": an object schema declares its properties",
      ]);
    });

    it("require, forbid and select only the properties they list", () => {
      const unlisted = (change: (s: Schema) => void, at: string) =>
        broken(object, change, at, "nope is not one of this schema's");
      unlisted((s) => s.required.push("nope"), "/required/2");
      // A name that every JavaScript object has is still not a property.
      broken(
        object,
        (s) => s.required.push("toString"),
        "/required/2",
        "toString is not one of"
      );
    });

    it("are closed unless they are primitives", () => {
      broken(
        object,
        (s) => delete s.additionalProperties,
        "",
        "additionalProperties"
      );
      broken(
        object,
        (s) => (s.additionalProperties = true),
        "",
        "additionalProperties"
      );
      const primitive = object();
      expect(check(primitive, { open: true })).toEqual([
        expect.stringMatching(/^\/additionalProperties: .*primitive/),
      ]);
      delete primitive.additionalProperties;
      expect(check(primitive, { open: true })).toEqual([]);
    });

    it("use no keyword outside the approved list", () => {
      for (const keyword of [
        "patternProperties",
        "propertyNames",
        "minProperties",
        "definitions",
        "$defs",
        "const",
        "examples",
      ])
        broken(object, (s) => (s[keyword] = {}), "/" + keyword, keyword);
    });

    it("do not use if, then or else", () => {
      for (const keyword of ["if", "then", "else"])
        broken(
          object,
          (s) => (s[keyword] = { required: ["name"] }),
          "/" + keyword,
          "if/then/else",
          "rule"
        );
    });

    it("list required property names once", () => {
      broken(object, (s) => (s.required = "id"), "/required", "names");
      broken(object, (s) => s.required.push("id"), "/required", "names");
    });

    it("flag stability with a known level", () => {
      broken(
        object,
        (s) => (s["x-ocf-stability"] = "experimental"),
        "/x-ocf-stability",
        "alpha"
      );
    });
  });

  describe("inheritance", () => {
    it("lists bare $refs", () => {
      broken(
        object,
        (s) => s.allOf.push({ required: ["name"] }),
        "/allOf/1",
        "bare $ref"
      );
      broken(object, (s) => (s.allOf = []), "/allOf", "bare $ref");
    });
  });

  describe("enums and string types", () => {
    it("list distinct strings", () => {
      broken(enumeration, (s) => (s.enum = ["A", 1]), "/enum", "distinct");
      broken(enumeration, (s) => (s.enum = []), "/enum", "distinct");
      broken(enumeration, (s) => (s.enum = ["A", ""]), "/enum", "empty");
    });

    it("constrain a string type, with a pattern that compiles", () => {
      // The documentation and the generated types tell a string type from
      // free text by its pattern or format.
      for (const lengths of [
        {},
        { minLength: 1 },
        { minLength: 1, maxLength: 9 },
      ])
        expect(check({ title: "Code", type: "string", ...lengths })).toEqual([
          expect.stringMatching(/^: a string type sets a pattern or a format/),
        ]);
      broken(stringType, (s) => (s.pattern = "("), "/pattern", "regular");
    });

    it("leave room for a string between minLength and maxLength", () => {
      broken(stringType, (s) => (s.minLength = 3), "", "minLength is greater");
    });

    it("use only string constraints", () => {
      broken(enumeration, (s) => (s.minLength = 1), "/minLength", "enum");
      broken(stringType, (s) => (s.minimum = 1), "/minimum", "string type");
      broken(stringType, (s) => (s.format = "uuid"), "/format", "date");
    });
  });

  describe("version dispatchers", () => {
    it("carry nothing but the marker, anyOf and annotations", () => {
      broken(
        dispatcher,
        (s) => (s.properties = { id: {} }),
        "/properties",
        "version dispatcher"
      );
      broken(
        dispatcher,
        (s) => (s["x-ocf-version-dispatcher"] = "yes"),
        "/x-ocf-version-dispatcher",
        "true"
      );
      broken(
        dispatcher,
        (s) => s.anyOf.push({ type: "object" }),
        "/anyOf/2",
        "bare $ref"
      );
    });

    it("list each version once", () => {
      broken(
        dispatcher,
        (s) => s.anyOf.push(ref("versions/Terms.v1")),
        "/anyOf/2",
        "versions/Terms.v1 a second time"
      );
    });

    it("are any typeless root union of $refs, which must be marked", () => {
      broken(
        dispatcher,
        (s) => delete s["x-ocf-version-dispatcher"],
        "",
        "x-ocf-version-dispatcher"
      );
    });

    // An object schema cannot also choose between whole shapes.
    it("have no properties of their own", () => {
      const marked = object();
      marked.anyOf = [ref("types/A")];
      marked["x-ocf-version-dispatcher"] = true;
      expect(check(marked)).toContainEqual(
        expect.stringMatching(
          /^\/properties: a version dispatcher does not use/
        )
      );
    });

    it("use anyOf", () => {
      const schema = dispatcher();
      schema.oneOf = schema.anyOf;
      delete schema.anyOf;
      expect(check(schema)).toEqual([
        expect.stringMatching(/^\/oneOf: .*anyOf/),
      ]);
    });
  });
});
