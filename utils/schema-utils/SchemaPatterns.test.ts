import { beforeAll, describe, expect, it } from "@jest/globals";
import { readFile } from "node:fs/promises";

import { getSchemaFilepaths } from "./Loaders.js";
import { main_schema_base } from "./RefRebase.js";
import {
  BUNDLE_PATTERNS,
  checkSchemaPatterns,
  FORMATS,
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
  oneOf: [
    { required: ["path"], not: { required: ["uri"] } },
    {
      $comment: "A named thing has a count.",
      properties: { name: { const: "counted" }, active: { const: true } },
      required: ["count"],
      anyOf: [{ required: ["uri"] }, { not: { required: ["path", "uri"] } }],
    },
  ],
  dependencies: { email: ["name"] },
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
const wrapper = (): Schema => ({
  title: "Old thing",
  allOf: [ref("objects/Thing")],
  properties: {
    object_type: { const: "OLD_THING", description: "The old name." },
  },
});
const renamed = (): Schema => ({
  type: "object",
  properties: {
    id: { type: "string" },
    object_type: { enum: ["OLD_THING", "THING"], description: "Both names." },
  },
  additionalProperties: false,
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
      wrapper(),
      renamed(),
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
    expect(at("inherited-property")).toEqual(["/properties/id"]);
    expect(at("constant")).toEqual(["/properties/object_type"]);
    expect(at("union")).toEqual([
      "/properties/events/items",
      "/properties/owner",
    ]);
    expect(at("rule")).toEqual(["/oneOf", "/oneOf/1/anyOf"]);
  });

  it("lists every $ref", () => {
    expect(checkSchemaPatterns(object()).refs).toEqual(
      [
        ["/allOf/0", "primitives/Object"],
        ["/properties/kind", "enums/Kind"],
        ["/properties/parts/items", "types/Part"],
        ["/properties/events/items/anyOf/0", "types/A"],
        ["/properties/events/items/anyOf/1", "types/B"],
        ["/properties/owner/oneOf/0", "types/A"],
      ].map(([at, name]) => ({ at, ref: "https://example.test/" + name }))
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
      unlisted((s) => (s.dependencies.nope = ["name"]), "/dependencies/nope");
      unlisted(
        (s) => s.dependencies.email.push("nope"),
        "/dependencies/email/1"
      );
      unlisted((s) => s.oneOf[0].required.push("nope"), "/oneOf/0/required/1");
      unlisted(
        (s) => s.oneOf[0].not.required.push("nope"),
        "/oneOf/0/not/required/1"
      );
      unlisted(
        (s) => (s.oneOf[1].properties.nope = { const: "x" }),
        "/oneOf/1/properties/nope"
      );
      unlisted(
        (s) => s.oneOf[1].anyOf[0].required.push("nope"),
        "/oneOf/1/anyOf/0/required/1"
      );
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
      delete primitive.oneOf;
      delete primitive.dependencies;
      expect(check(primitive, { open: true })).toEqual([
        expect.stringMatching(/^\/additionalProperties: .*primitive/),
      ]);
      delete primitive.additionalProperties;
      expect(check(primitive, { open: true })).toEqual([]);
    });

    // A tool that flattens a schema copies a primitive's properties and
    // required fields into it, and would leave a rule behind.
    it("hold no rule or dependency when they are primitives", () => {
      const primitive = object();
      delete primitive.additionalProperties;
      primitive.anyOf = primitive.oneOf;
      expect(check(primitive, { open: true })).toEqual(
        ["/oneOf", "/anyOf", "/dependencies"].map((at) =>
          expect.stringMatching(
            new RegExp(`^${at}: a primitive holds properties and required`)
          )
        )
      );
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

    it("is only used at the root of a schema", () => {
      broken(
        object,
        (s) => (s.properties.name = { allOf: [ref("types/A")] }),
        "/properties/name/allOf",
        "root"
      );
    });
  });

  describe("properties", () => {
    const property = (value: unknown, at: string, ...parts: string[]) =>
      broken(object, (s) => (s.properties.name = value), at, ...parts);

    it("are one of the approved kinds", () => {
      property({ description: "No type." }, "/properties/name", "$ref");
      property(true, "/properties/name");
    });

    it("define an object as its own schema", () => {
      property({ type: "object" }, "/properties/name", "own schema");
      property(
        { type: "object", properties: { a: { type: "string" } } },
        "/properties/name",
        "own schema"
      );
      property(
        { properties: { a: { type: "string" } } },
        "/properties/name",
        "own schema"
      );
    });

    it("use string, integer and boolean values only", () => {
      property({ type: "number" }, "/properties/name", "Numeric");
      property({ type: "null" }, "/properties/name");
      property({ type: ["string", "null"] }, "/properties/name");
    });

    it("constrain a value only with the keywords of its type", () => {
      property(
        { type: "string", minimum: 1 },
        "/properties/name/minimum",
        "string"
      );
      property(
        { type: "integer", pattern: "^1$" },
        "/properties/name/pattern",
        "integer"
      );
      property(
        { type: "integer", maximum: 5 },
        "/properties/name/maximum",
        "integer"
      );
      property(
        { type: "boolean", minLength: 1 },
        "/properties/name/minLength",
        "boolean"
      );
      property(
        { type: "string", format: "uri" },
        "/properties/name/format",
        "date-time"
      );
      property(
        { type: "string", enum: ["A"] },
        "/properties/name/enum",
        "enum"
      );
    });

    it("give a value a default of its own type", () => {
      const wrong = (name: string, value: unknown, type: string) =>
        broken(
          object,
          (s) => (s.properties[name].default = value),
          `/properties/${name}/default`,
          `must be ${type}`
        );
      wrong("name", 1, "a string");
      wrong("count", "1", "an integer");
      wrong("count", 1.5, "an integer");
      wrong("active", "false", "a boolean");
      wrong("active", null, "a boolean");
    });

    it("mark a deprecated value with true", () => {
      for (const flag of ["true", "false", false, 1])
        broken(
          object,
          (s) => (s.properties.old_name.deprecated = flag),
          "/properties/old_name/deprecated",
          "must be true"
        );
    });

    it("accept any integer as a minimum", () => {
      const schema = object();
      schema.properties.count.minimum = -5;
      expect(check(schema)).toEqual([]);
      property(
        { type: "integer", minimum: 0.5 },
        "/properties/name/minimum",
        "integer"
      );
    });

    it("do not use if, then, else or not", () => {
      property(
        { type: "string", else: { minLength: 1 } },
        "/properties/name/else",
        "if/then/else"
      );
      property(
        { type: "string", not: { const: "" } },
        "/properties/name/not",
        "rule"
      );
    });

    it("leave a reference bare apart from annotations", () => {
      property(
        { $ref: "https://example.test/types/A", minLength: 1 },
        "/properties/name/minLength",
        "reference"
      );
      property({ $ref: 5 }, "/properties/name/$ref");
    });

    it("are named in lower case, with underscores", () => {
      for (const name of [
        "stockClass",
        "Name",
        "stock-class",
        "",
        "2nd",
        "__proto__",
      ]) {
        const schema = JSON.parse(
          JSON.stringify(object()).replace(
            '"path":{',
            JSON.stringify(name) + ":{"
          )
        );
        expect(check(schema)).toContainEqual(
          expect.stringMatching(/: a property name is lower case words/)
        );
      }
    });

    it("preserves native field names only inside the Carta vesting types", () => {
      const record: Schema = {
        type: "object",
        additionalProperties: false,
        properties: {},
      };
      record.$id =
        main_schema_base + "types/vesting/carta/VestingSchedule.schema.json";
      record.properties.startDate = { type: "string" };
      expect(check(record)).toEqual([]);
      record.properties.start_date = { type: "string" };
      expect(check(record)).toContainEqual(
        expect.stringMatching(/start_date: .*camel case/)
      );
      record.$id = main_schema_base + "types/vesting/Other.schema.json";
      expect(check(record)).toContainEqual(
        expect.stringMatching(/startDate: .*lower case/)
      );
    });

    it("hold a constant as a string", () => {
      property({ const: 5 }, "/properties/name/const", "string");
      property({ const: "" }, "/properties/name/const", "not empty");
      property(
        { const: "A", type: "string" },
        "/properties/name/type",
        "constant"
      );
    });

    it("use an enum only for the names of a renamed schema", () => {
      property({ enum: ["A", "B"] }, "/properties/name/enum", "object_type");
      // Only an object is renamed, with a rename wrapper.
      broken(
        object,
        (s) => (s.properties.file_type = { enum: ["OLD_FILE", "FILE"] }),
        "/properties/file_type/enum",
        "object_type only"
      );
      broken(
        renamed,
        (s) => (s.properties.object_type.enum = ["A", "A"]),
        "/properties/object_type/enum",
        "distinct"
      );
      broken(
        renamed,
        (s) => (s.properties.object_type.const = "THING"),
        "/properties/object_type",
        "exactly one of const or enum"
      );
    });
  });

  describe("arrays", () => {
    const array = (value: Schema, at: string, ...parts: string[]) =>
      broken(object, (s) => (s.properties.tags = value), at, ...parts);

    it("declare their items", () => {
      array({ type: "array" }, "/properties/tags", "items");
    });

    it("hold strings, a referenced schema, or a union of them", () => {
      for (const items of [
        {},
        { type: "object" },
        { type: "integer" },
        { type: "object", properties: { id: { type: "string" } } },
        { type: "array", items: { type: "string" } },
      ])
        array({ type: "array", items }, "/properties/tags/items", "$ref");
      array(
        { type: "array", items: { type: "string", minLength: 1 } },
        "/properties/tags/items/minLength"
      );
      array(
        { type: "array", items: [{ type: "string" }] },
        "/properties/tags/items"
      );
      array(
        { type: "array", items: { oneOf: [ref("types/A"), { type: "null" }] } },
        "/properties/tags/items/oneOf/1",
        "bare $ref"
      );
    });

    it("use only minItems and uniqueItems as constraints", () => {
      const items = { type: "string" };
      array(
        { type: "array", items, maxItems: 2 },
        "/properties/tags/maxItems",
        "array"
      );
      array({ type: "array", items, minItems: 0 }, "/properties/tags/minItems");
      array(
        { type: "array", items, uniqueItems: false },
        "/properties/tags/uniqueItems"
      );
      array(
        { type: "array", items, contains: { const: "A" } },
        "/properties/tags/contains"
      );
    });
  });

  describe("unions", () => {
    const union = (value: Schema, at: string, ...parts: string[]) =>
      broken(object, (s) => (s.properties.owner = value), at, ...parts);

    it("list bare $refs, and may accept null", () => {
      union(
        { oneOf: [ref("types/A"), { type: "string" }] },
        "/properties/owner/oneOf/1",
        "bare $ref"
      );
      union(
        { oneOf: [{ ...ref("types/A"), description: "A." }] },
        "/properties/owner/oneOf/0",
        "bare $ref"
      );
      union({ oneOf: [] }, "/properties/owner/oneOf", "$ref");
      union({ oneOf: [{ type: "null" }] }, "/properties/owner/oneOf", "$ref");
    });

    it("list each schema once", () => {
      union(
        { oneOf: [ref("types/A"), ref("types/B"), ref("types/A")] },
        "/properties/owner/oneOf/2",
        "types/A a second time"
      );
      broken(
        object,
        (s) => s.allOf.push(ref("primitives/Object")),
        "/allOf/1",
        "a second time"
      );
    });

    it("rejects repeated null branches", () => {
      union(
        { oneOf: [ref("types/A"), { type: "null" }, { type: "null" }] },
        "/properties/owner/oneOf/2",
        "same branch a second time"
      );
    });

    it("use oneOf on a property", () => {
      union(
        { anyOf: [ref("types/A"), ref("types/B")] },
        "/properties/owner/anyOf",
        "a union on a property uses oneOf"
      );
    });

    it("use one of oneOf or anyOf, and nothing else", () => {
      union(
        { oneOf: [ref("types/A")], anyOf: [ref("types/B")] },
        "/properties/owner",
        "one of"
      );
      union(
        { oneOf: [ref("types/A")], type: "object" },
        "/properties/owner/type",
        "union"
      );
    });
  });

  describe("rules", () => {
    it("rejects duplicate oneOf branches regardless of object key order", () => {
      broken(
        object,
        (s) =>
          s.oneOf.push({
            not: { required: ["uri"] },
            required: ["path"],
          }),
        "/oneOf/2",
        "same branch a second time"
      );
      broken(
        object,
        (s) =>
          (s.oneOf[1].oneOf = [{ required: ["path"] }, { required: ["path"] }]),
        "/oneOf/1/oneOf/1",
        "same branch a second time"
      );
    });

    // A branch requires or forbids a set of fields, so the order it names
    // them in changes nothing.
    it("rejects duplicate oneOf branches whatever order they name fields in", () => {
      broken(
        object,
        (s) =>
          (s.oneOf = [
            { required: ["path", "uri"] },
            { required: ["uri", "path"] },
          ]),
        "/oneOf/1",
        "same branch a second time"
      );
      broken(
        object,
        (s) =>
          (s.oneOf = [
            { required: ["count"], not: { required: ["path", "uri"] } },
            { not: { required: ["uri", "path"] }, required: ["count"] },
          ]),
        "/oneOf/1",
        "same branch a second time"
      );
    });

    // A branch that constrains nothing matches every record: in a oneOf it
    // leaves no record a single match, and in an anyOf it makes the rule
    // always pass.
    it("constrain something in every branch", () => {
      broken(
        object,
        (s) => (s.oneOf[0] = { required: [] }),
        "/oneOf/0/required",
        "one or more"
      );
      broken(
        object,
        (s) => (s.oneOf[0] = { $comment: "Anything.", properties: {} }),
        "/oneOf/0/properties",
        "one or more"
      );
      broken(
        object,
        (s) => (s.oneOf[1].anyOf[0] = { required: [] }),
        "/oneOf/1/anyOf/0/required",
        "one or more"
      );
    });

    it("only require or forbid fields, selected by const", () => {
      broken(
        object,
        (s) => (s.oneOf[1].properties.name = { type: "string" }),
        "/oneOf/1/properties/name",
        "const"
      );
      broken(
        object,
        (s) => (s.oneOf[1].properties.name = { const: "a", minLength: 1 }),
        "/oneOf/1/properties/name",
        "const"
      );
      broken(
        object,
        (s) => (s.oneOf[0].not = { properties: { name: { const: "a" } } }),
        "/oneOf/0/not",
        "required"
      );
      broken(
        object,
        (s) => (s.oneOf[0].type = "object"),
        "/oneOf/0/type",
        "rule"
      );
      broken(object, (s) => s.oneOf.push(ref("types/A")), "/oneOf/2/$ref");
      broken(object, (s) => (s.oneOf[0] = {}), "/oneOf/0", "require");
      broken(object, (s) => (s.oneOf = []), "/oneOf", "branch");
    });

    it("do not use if, then or else", () => {
      broken(
        object,
        (s) => (s.oneOf[0].then = { required: ["uri"] }),
        "/oneOf/0/then",
        "if/then/else"
      );
    });

    it("sit at the root of an object schema", () => {
      broken(
        object,
        (s) => (s.properties.name = { oneOf: [{ required: ["a"] }] }),
        "/properties/name/oneOf/0",
        "root"
      );
    });
  });

  describe("property dependencies", () => {
    it("list property names", () => {
      broken(
        object,
        (s) => (s.dependencies.email = { required: ["name"] }),
        "/dependencies/email",
        "list of property names"
      );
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
      broken(
        object,
        (s) =>
          (s.properties.name = { type: "string", minLength: 2, maxLength: 1 }),
        "/properties/name",
        "minLength is greater"
      );
    });

    it("use only string constraints", () => {
      broken(enumeration, (s) => (s.minLength = 1), "/minLength", "enum");
      broken(stringType, (s) => (s.minimum = 1), "/minimum", "string type");
      broken(stringType, (s) => (s.format = "uuid"), "/format", "date");
    });
  });

  describe("rename wrappers", () => {
    it("wrap exactly one schema", () => {
      broken(
        wrapper,
        (s) => s.allOf.push(ref("objects/Other")),
        "/allOf",
        "one"
      );
    });

    it("declare nothing but the old name", () => {
      const titled = wrapper();
      titled.properties.object_type.title = "Old name";
      expect(check(titled)).toEqual([]);
      broken(
        wrapper,
        (s) => (s.properties.name = { type: "string" }),
        "/properties",
        "object_type"
      );
      broken(
        wrapper,
        (s) => (s.properties.object_type = { enum: ["OLD_THING"] }),
        "/properties",
        "const"
      );
      // The tools read a wrapper by its object_type. No file has been renamed.
      broken(
        wrapper,
        (s) => (s.properties = { file_type: { const: "OLD_FILE" } }),
        "/properties",
        "object_type"
      );
      broken(wrapper, (s) => delete s.properties, "", "object_type");
      broken(
        wrapper,
        (s) => (s.additionalProperties = false),
        "/additionalProperties",
        "rename wrapper"
      );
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
      for (const keyword of ["anyOf", "oneOf"])
        broken(
          object,
          (s) => {
            delete s.oneOf;
            s[keyword] = [ref("types/A"), ref("types/B")];
          },
          "/" + keyword,
          "whole shapes",
          "version dispatcher"
        );
      const marked = object();
      delete marked.oneOf;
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

// An extension keeps its schemas in one file. The same list applies, with two
// patterns that only a bundled schema uses.
describe("bundled schemas", () => {
  const OBJECT_REFERENCE =
    "https://example.test/types/ObjectReference.schema.json";
  const narrowed = (name = "TX_STOCK_TRANSFER"): Schema => ({
    allOf: [
      { $ref: OBJECT_REFERENCE },
      {
        type: "object",
        properties: { object_type: { const: name } },
        required: ["object_type"],
      },
    ],
  });
  const bundle = (): Schema => ({
    $schema: "http://json-schema.org/draft-07/schema",
    $id: "https://example.test/profiles/ocf.example/1.0.0/schema.json",
    title: "Example",
    type: "object",
    properties: {
      reasons: { type: "array", items: { $ref: "#/definitions/Reason" } },
      targets: { type: "array", items: narrowed() },
    },
    required: ["reasons"],
    additionalProperties: false,
    definitions: {
      Reason: {
        type: "object",
        properties: {
          id: { type: "string" },
          target: { ...narrowed(), description: "The transfer." },
          reason: { $ref: "#/definitions/ReasonType" },
        },
        required: ["id", "target"],
        additionalProperties: false,
      },
      ReasonType: { type: "string", enum: ["SALE", "GIFT"] },
    },
  });
  const root = (schema: Schema) => check(schema, { bundle: "root" });
  const definition = (schema: Schema) =>
    check(schema, { bundle: "definition" });

  it("accept the core patterns, definitions and narrowed references", () => {
    const schema = bundle();
    const { violations, uses, refs } = checkSchemaPatterns(schema, {
      bundle: "root",
    });
    expect(violations).toEqual([]);
    expect(uses.filter(({ pattern }) => pattern in BUNDLE_PATTERNS)).toEqual([
      { pattern: "bundled-definitions", at: "/definitions", node: schema },
      {
        pattern: "narrowed-reference",
        at: "/properties/targets/items",
        node: schema.properties.targets.items,
      },
    ]);
    expect(refs.map(({ ref }) => ref)).toEqual([
      "#/definitions/Reason",
      OBJECT_REFERENCE,
    ]);
    for (const entry of Object.values(schema.definitions))
      expect(definition(entry as Schema)).toEqual([]);
    expect(
      checkSchemaPatterns(schema.definitions.Reason, { bundle: "definition" })
        .uses
    ).toContainEqual(
      expect.objectContaining({
        pattern: "narrowed-reference",
        at: "/properties/target",
      })
    );
  });

  it("are the only schemas that use them", () => {
    expect(check(bundle())).toEqual([
      expect.stringMatching(/^\/properties\/targets\/items\/allOf: .*root/),
      expect.stringMatching(/^\/definitions: /),
    ]);
  });

  // The root describes a payload. An enum or a string type is an entry of
  // definitions, and a rename wrapper keeps an old name for one.
  it("have a root that is an object schema or a version dispatcher", () => {
    const payload =
      /^: a payload schema is an object schema, or a version dispatcher/;
    for (const schema of [
      { type: "string", enum: ["A"], definitions: {} },
      { type: "string", pattern: "^A" },
      {
        allOf: [{ $ref: "#/definitions/Reason" }],
        properties: { object_type: { const: "OLD" } },
        definitions: bundle().definitions,
      },
    ])
      expect(root(schema)).toContainEqual(expect.stringMatching(payload));
    expect(
      root({
        "x-ocf-version-dispatcher": true,
        anyOf: [{ $ref: "#/definitions/Reason" }],
        definitions: bundle().definitions,
      })
    ).toEqual([]);
    // An entry of definitions is any kind of schema.
    expect(definition({ type: "string", enum: ["A"] })).toEqual([]);
  });

  it("keep definitions at the root of the file, one schema each", () => {
    const schema = bundle();
    schema.definitions.Reason.definitions = { Inner: { type: "string" } };
    expect(definition(schema.definitions.Reason)).toEqual([
      expect.stringMatching(/^\/definitions: /),
    ]);
    expect(definition({ ...schema.definitions.ReasonType, $id: "x" })).toEqual([
      expect.stringMatching(/^\/\$id: /),
    ]);
    schema.definitions = { Reason: [] };
    expect(root(schema)).toEqual([
      expect.stringMatching(/^\/definitions\/Reason: .*schema/),
    ]);
    schema.definitions = { "a/b": { type: "string", enum: ["A"] } };
    expect(root(schema)).toEqual([
      expect.stringMatching(/^\/definitions\/a~1b: .*name uses only/),
    ]);
    schema.$defs = schema.definitions;
    delete schema.definitions;
    expect(root(schema)).toEqual([expect.stringMatching(/^\/\$defs: /)]);
  });

  it("still define objects and enums as schemas of their own", () => {
    const schema = bundle();
    schema.properties.reasons.items = schema.definitions.Reason;
    expect(root(schema)).toEqual([
      expect.stringMatching(/^\/properties\/reasons\/items: .*own schema/),
    ]);
    const reason = bundle().definitions.Reason;
    reason.properties.reason = { type: "string", enum: ["SALE"] };
    expect(definition(reason)).toEqual([
      expect.stringMatching(/^\/properties\/reason\/enum: .*enum schema/),
    ]);
  });

  describe("narrowed references", () => {
    const target = (change: (node: Schema) => void) => {
      const reason = bundle().definitions.Reason;
      change(reason.properties.target);
      return definition(reason);
    };
    const at = (pointer: string, ...parts: string[]) =>
      expect.stringMatching(
        new RegExp("^/properties/target" + pointer + ": .*" + parts.join(".*"))
      );

    it("narrow an ObjectReference to one object type", () => {
      expect(
        target((node) => (node.allOf[0].$ref = "https://example.test/types/A"))
      ).toEqual([at("/allOf/0", "ObjectReference")]);
      expect(
        target((node) => (node.allOf[1].properties.object_id = { const: "1" }))
      ).toEqual([at("/allOf/1", "object_type")]);
      // What is wrong with the type it names is reported where it is named.
      const held = "/allOf/1/properties/object_type";
      expect(
        target((node) => (node.allOf[1].properties.object_type = {}))
      ).toEqual([at(held, "const")]);
      expect(
        target(
          (node) =>
            (node.allOf[1].properties.object_type = { enum: ["A", "B"] })
        )
      ).toEqual([at(held, "const")]);
      expect(
        target(
          (node) =>
            (node.allOf[1].properties.object_type = { anyOf: [{ const: "A" }] })
        )
      ).toEqual([at(held, "const")]);
      expect(
        target((node) => (node.allOf[1].properties.object_type = { const: 7 }))
      ).toEqual([at(held + "/const", "a string that is not empty")]);
      // A type has a name, as a constant anywhere does.
      expect(
        target((node) => (node.allOf[1].properties.object_type = { const: "" }))
      ).toEqual([at(held + "/const", "a string that is not empty")]);
      expect(target((node) => (node.allOf[1].required = ["id"]))).toEqual([
        at("/allOf/1", "object_type"),
      ]);
      expect(target((node) => (node.allOf[1].anyOf = []))).toEqual([
        at("/allOf/1", "object_type"),
      ]);
    });

    it("have exactly the two entries", () => {
      expect(target((node) => node.allOf.pop())).toEqual([
        at("/allOf", "ObjectReference"),
      ]);
      expect(target((node) => node.allOf.push({ required: ["x"] }))).toEqual([
        at("/allOf", "ObjectReference"),
      ]);
    });

    it("add nothing but annotations", () => {
      expect(target((node) => (node.properties = {}))).toEqual([
        at("/properties", "narrowed reference"),
      ]);
      expect(target((node) => (node.anyOf = [{ required: ["a"] }]))).toEqual([
        at("/anyOf", "narrowed reference"),
      ]);
    });

    it("leave the fragment optional parts out or as written", () => {
      expect(
        target((node) => {
          delete node.allOf[1].type;
          delete node.allOf[1].required;
        })
      ).toEqual([]);
    });
  });
});
// Keywords the patterns approve that no schema in /schema uses yet. Each is
// here on purpose: the test below fails for an approved keyword that is
// neither used nor listed, so nothing is approved by accident.
const UNUSED = [
  // Annotations go on any property, whatever it holds.
  "a boolean value: title",
  "a constant: $comment",
  "a constant: title",
  "a reference: title",
  "a rename enum: $comment",
  "a rename enum: title",
  "a string value: $comment",
  "a union: $comment",
  "a union: title",
  "an array: $comment",
  "an integer value: $comment",
  "an integer value: title",
  // A default and a deprecation go on any value.
  "a boolean value: deprecated",
  "a string value: default",
  "an integer value: default",
  "an integer value: deprecated",
  // A rule nested in a branch takes the keywords of a rule at the root.
  "a rule branch: anyOf",
  // Any schema with versions or a successor can be flagged.
  "a string type: x-ocf-stability",
];

describe("the /schema tree", () => {
  const used = new Map<Pattern, string>();
  const formats = new Set<string>();
  const approved = new Set<string>();
  const held = new Set<string>();

  beforeAll(async () => {
    for (const file of await getSchemaFilepaths(false)) {
      const text = (await readFile(file)).toString();
      const report = checkSchemaPatterns(JSON.parse(text));
      for (const { pattern } of report.uses)
        if (!used.has(pattern)) used.set(pattern, file);
      for (const keyword of report.keywords.approved) approved.add(keyword);
      for (const keyword of report.keywords.used) held.add(keyword);
      // The reviver sees every key of the file, at any depth.
      JSON.parse(text, (key, value) => {
        if (key === "format" && typeof value === "string") formats.add(value);
        return value;
      });
    }
  });

  // An approved pattern is one OCF uses. A pattern no schema uses any more
  // should leave PATTERNS and DesignPatterns.md.
  it("uses every approved pattern", () => {
    expect([...used.keys()].sort()).toEqual(Object.keys(PATTERNS).sort());
  });

  // The same holds keyword by keyword. What is approved but unused is where
  // a schema could do something no tool has ever read.
  it("uses every approved keyword, apart from a stated few", () => {
    expect(
      [...approved].filter((keyword) => !held.has(keyword)).sort()
    ).toEqual([...UNUSED].sort());
  });

  it("uses every approved format", () => {
    expect([...formats].sort()).toEqual([...FORMATS].sort());
  });
});

describe("DesignPatterns.md", () => {
  it("has a section for every approved pattern", async () => {
    const doc = (
      await readFile("docs/explainers/DesignPatterns.md")
    ).toString();
    const headings = new Set(
      [...doc.matchAll(/^#### (.+)$/gm)].map(([, title]) => title)
    );
    for (const title of [
      ...Object.values(PATTERNS),
      ...Object.values(BUNDLE_PATTERNS),
    ])
      expect(headings).toContain(title);
  });

  it("lists every approved format", async () => {
    const doc = (
      await readFile("docs/explainers/DesignPatterns.md")
    ).toString();
    const [, list] = doc.match(/The formats in use are ([^.]+)\./) ?? [];
    const listed = [...(list ?? "").matchAll(/`([^`]+)`/g)].map(([, f]) => f);
    expect(listed.sort()).toEqual([...FORMATS].sort());
  });
});
