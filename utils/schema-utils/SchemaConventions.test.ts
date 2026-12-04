import { beforeAll, describe, expect, it } from "@jest/globals";
import { readFile } from "node:fs/promises";

import { getSchemaFilepaths } from "./Loaders.js";
import { main_schema_base } from "./RefRebase.js";
import type { RawSchemaJson } from "./SchemaComposer.js";
import { checkSchemaConventions } from "./SchemaConventions.js";

// The rules are documented in docs/explainers/DesignPatterns.md, under
// "Composition Rules". A schema that needs a pattern not listed there needs a
// Technical Working Group decision and an update to that section and to
// SchemaConventions.ts.

const id = (path: string) => main_schema_base + path;
const ref = (path: string) => ({ $ref: id(path) });

const OBJECT = "primitives/objects/Object.schema.json";
const STAKEHOLDER = "objects/Stakeholder.schema.json";
const CONTACT = "types/Contact.schema.json";
const PLACE = "types/Place.schema.json";
const NEW = "objects/New.schema.json";
const OLD = "objects/Old.schema.json";
const TERMS = "objects/Terms.schema.json";
const TERMS_V1 = "objects/versions/Terms.v1.schema.json";
const TERMS_V2 = "objects/versions/Terms.v2.schema.json";
const FILE = "files/ThingsFile.schema.json";

// One schema per supported pattern. Every rule passes on this set.
function baseline(): RawSchemaJson[] {
  return [
    {
      $id: id("enums/ObjectType.schema.json"),
      type: "string",
      enum: ["STAKEHOLDER", "TX_OLD", "TX_NEW", "TERMS"],
    },
    {
      $id: id("enums/FileType.schema.json"),
      type: "string",
      enum: ["OCF_THINGS_FILE"],
    },
    {
      $id: id(OBJECT),
      type: "object",
      properties: {
        id: { type: "string" },
        object_type: { $ref: id("enums/ObjectType.schema.json") },
      },
      required: ["id", "object_type"],
    },
    // Inheritance, a field-presence rule, and a nullable union.
    {
      $id: id(STAKEHOLDER),
      type: "object",
      allOf: [ref(OBJECT)],
      properties: {
        id: {},
        object_type: { const: "STAKEHOLDER" },
        path: { type: "string" },
        uri: { type: "string" },
        contact: { oneOf: [ref(CONTACT), { type: "null" }] },
      },
      oneOf: [{ required: ["path"] }, { required: ["uri"] }],
      additionalProperties: false,
    },
    // A conditional requirement and a property dependency.
    {
      $id: id(CONTACT),
      type: "object",
      properties: {
        kind: { type: "string" },
        email: { type: "string" },
        phone: { type: "string" },
      },
      anyOf: [
        { properties: { kind: { const: "EMAIL" } }, required: ["email"] },
        {
          $comment: "A phone contact carries no email.",
          properties: { kind: { const: "PHONE" } },
          required: ["phone"],
          not: { required: ["email"] },
        },
      ],
      dependencies: { phone: ["kind"] },
      additionalProperties: false,
    },
    // A nested rule: one of two fields, or neither.
    {
      $id: id(PLACE),
      type: "object",
      properties: { code: { type: "string" }, name: { type: "string" } },
      anyOf: [
        { oneOf: [{ required: ["code"] }, { required: ["name"] }] },
        { not: { required: ["code", "name"] } },
      ],
      additionalProperties: false,
    },
    // A rename: the old name wraps the new schema.
    {
      $id: id(NEW),
      type: "object",
      allOf: [ref(OBJECT)],
      properties: { id: {}, object_type: { enum: ["TX_OLD", "TX_NEW"] } },
      additionalProperties: false,
    },
    {
      $id: id(OLD),
      title: "Old",
      allOf: [ref(NEW)],
      properties: {
        object_type: { const: "TX_OLD", description: "The old name." },
      },
    },
    // A version dispatcher.
    {
      $id: id(TERMS),
      title: "Terms",
      "x-ocf-version-dispatcher": true,
      anyOf: [ref(TERMS_V1), ref(TERMS_V2)],
    },
    {
      $id: id(TERMS_V1),
      type: "object",
      allOf: [ref(OBJECT)],
      properties: { id: {}, object_type: { const: "TERMS" } },
      additionalProperties: false,
    },
    {
      $id: id(TERMS_V2),
      "x-ocf-stability": "alpha",
      type: "object",
      properties: {
        id: { type: "string" },
        object_type: { const: "TERMS" },
        extra: { type: "string" },
      },
      required: ["id", "object_type"],
      additionalProperties: false,
    },
    {
      $id: id(FILE),
      type: "object",
      properties: {
        file_type: { const: "OCF_THINGS_FILE" },
        items: {
          type: "array",
          items: { oneOf: [ref(STAKEHOLDER), ref(OLD), ref(NEW), ref(TERMS)] },
        },
      },
      required: ["file_type", "items"],
      additionalProperties: false,
    },
  ];
}

type Schema = Record<string, any>;

// The baseline with one schema changed, added, or removed.
function check(
  path: string,
  change: ((schema: Schema) => void) | Schema | null
): string[] {
  const schemas = baseline() as Schema[];
  const index = schemas.findIndex((schema) => schema.$id === id(path));
  if (change === null) schemas.splice(index, 1);
  else if (typeof change === "function") change(schemas[index]);
  else if (index === -1) schemas.push({ $id: id(path), ...change });
  else schemas[index] = { $id: id(path), ...change };
  return checkSchemaConventions(schemas as RawSchemaJson[]);
}

const one = (violations: string[], ...parts: string[]) => {
  expect(violations).toHaveLength(1);
  for (const part of parts) expect(violations[0]).toContain(part);
};

describe("checkSchemaConventions", () => {
  it("accepts one schema of each supported pattern", () => {
    expect(checkSchemaConventions(baseline())).toEqual([]);
  });

  describe("conditionals", () => {
    it("rejects if/then/else at the schema root", () => {
      const violations = check(CONTACT, (s) => {
        s.if = { properties: { kind: { const: "EMAIL" } } };
        s.then = { required: ["email"] };
      });
      expect(violations).toEqual([
        expect.stringContaining(CONTACT + "#/if"),
        expect.stringContaining(CONTACT + "#/then"),
      ]);
      expect(violations[0]).toContain("if/then/else");
    });

    it("rejects if/then/else in a nested property", () => {
      one(
        check(STAKEHOLDER, (s) => {
          s.properties.path.else = { minLength: 1 };
        }),
        STAKEHOLDER + "#/properties/path/else",
        "if/then/else"
      );
    });

    it("rejects if/then/else inside a rule branch", () => {
      const violations = check(STAKEHOLDER, (s) => {
        s.oneOf[0].then = { required: ["uri"] };
      });
      expect(violations).toContainEqual(
        expect.stringContaining(STAKEHOLDER + "#/oneOf/0/then")
      );
    });

    it("rejects a dependency that is a schema", () => {
      one(
        check(CONTACT, (s) => {
          s.dependencies.phone = { required: ["kind"] };
        }),
        CONTACT + "#/dependencies/phone",
        "list of property names"
      );
    });

    it("ignores property names and data that spell keywords", () => {
      expect(
        check(CONTACT, (s) => {
          for (const name of ["if", "then", "else", "not", "allOf"])
            s.properties[name] = {
              type: "object",
              default: { if: {}, not: {} },
              examples: [{ then: 1 }],
            };
          s.properties.kind.enum = ["if", "then"];
        })
      ).toEqual([]);
    });
  });

  describe("allOf", () => {
    it("is only used at the schema root", () => {
      one(
        check(CONTACT, (s) => {
          s.properties.email = { allOf: [{ type: "string" }] };
        }),
        CONTACT + "#/properties/email/allOf",
        "schema root"
      );
    });

    it("lists only bare $refs", () => {
      one(
        check(STAKEHOLDER, (s) => {
          s.allOf.push({ required: ["path"] });
        }),
        STAKEHOLDER + "#/allOf/1",
        "bare $ref"
      );
    });

    it("requires a closed schema to list every inherited property", () => {
      one(
        check(STAKEHOLDER, (s) => {
          delete s.properties.id;
        }),
        STAKEHOLDER,
        '"id"',
        OBJECT
      );
    });
  });

  describe("additionalProperties", () => {
    it("is false on every schema outside primitives that has properties", () => {
      one(
        check(CONTACT, (s) => {
          delete s.additionalProperties;
        }),
        CONTACT,
        "additionalProperties"
      );
    });

    it("is never false on a primitive", () => {
      one(
        check(OBJECT, (s) => {
          s.additionalProperties = false;
        }),
        OBJECT,
        "primitive"
      );
    });
  });

  describe("object_type and file_type", () => {
    it("is declared by every object", () => {
      const violations = check(STAKEHOLDER, (s) => {
        s.properties.object_type = {};
      });
      expect(violations).toContainEqual(
        expect.stringMatching(
          /^objects\/Stakeholder\.schema\.json.*object_type/
        )
      );
    });

    it("is declared by every file", () => {
      const violations = check(FILE, (s) => {
        delete s.properties.file_type;
        s.required = ["items"];
      });
      expect(violations).toContainEqual(
        expect.stringMatching(/^files\/ThingsFile\.schema\.json.*file_type/)
      );
    });

    it("uses exactly one of const or enum", () => {
      one(
        check(STAKEHOLDER, (s) => {
          s.properties.object_type.enum = ["STAKEHOLDER"];
        }),
        STAKEHOLDER + "#/properties/object_type",
        "exactly one of const or enum"
      );
    });

    it("uses names from ObjectType.schema.json", () => {
      const violations = check(STAKEHOLDER, (s) => {
        s.properties.object_type.const = "STAKEHOLDR";
      });
      expect(violations).toContainEqual(
        expect.stringMatching(/STAKEHOLDR.*ObjectType\.schema\.json/)
      );
    });

    it("declares every name in ObjectType.schema.json", () => {
      one(
        check("enums/ObjectType.schema.json", (s) => {
          s.enum.push("UNUSED");
        }),
        "enums/ObjectType.schema.json",
        "UNUSED"
      );
    });

    it("is not declared outside objects and files", () => {
      const violations = check(CONTACT, (s) => {
        s.properties.object_type = { const: "STAKEHOLDER" };
      });
      expect(violations).toContainEqual(
        expect.stringContaining(CONTACT + "#/properties/object_type")
      );
    });

    it("gives each name one owner", () => {
      const violations = check("objects/Other.schema.json", {
        type: "object",
        allOf: [ref(OBJECT)],
        properties: { id: {}, object_type: { const: "STAKEHOLDER" } },
        additionalProperties: false,
      });
      one(violations, "STAKEHOLDER", STAKEHOLDER, "objects/Other.schema.json");
    });

    it("uses an enum only to accept a renamed schema's old name", () => {
      const violations = check(STAKEHOLDER, (s) => {
        s.properties.object_type = { enum: ["STAKEHOLDER", "TX_NEW"] };
      });
      expect(violations).toContainEqual(
        expect.stringContaining(STAKEHOLDER + "#/properties/object_type")
      );
      expect(violations.join("\n")).toContain("rename");
    });
  });

  describe("rename wrappers", () => {
    it("wrap a schema that accepts the old name", () => {
      const violations = check(NEW, (s) => {
        s.properties.object_type = { const: "TX_NEW" };
      });
      expect(violations).toContainEqual(
        expect.stringMatching(/Old\.schema\.json.*TX_OLD/)
      );
    });

    it("declare nothing but the old name", () => {
      one(
        check(OLD, (s) => {
          s.properties.name = { type: "string" };
        }),
        OLD,
        "object_type"
      );
    });

    it("wrap exactly one schema", () => {
      one(
        check(OLD, (s) => {
          s.allOf.unshift(ref(OBJECT));
        }),
        OLD + "#/allOf",
        "one"
      );
    });
  });

  describe("version dispatchers", () => {
    it("carry nothing but anyOf and annotations", () => {
      one(
        check(TERMS, (s) => {
          s.properties = { id: {} };
        }),
        TERMS,
        "properties"
      );
    });

    it("use anyOf", () => {
      const violations = check(TERMS, (s) => {
        s.oneOf = s.anyOf;
        delete s.anyOf;
      });
      expect(violations).toContainEqual(
        expect.stringMatching(/Terms\.schema\.json.*anyOf/)
      );
    });

    it("set the marker to true", () => {
      one(
        check(TERMS, (s) => {
          s["x-ocf-version-dispatcher"] = "yes";
        }),
        TERMS + "#/x-ocf-version-dispatcher",
        "true"
      );
    });

    it("must be marked", () => {
      one(
        check(TERMS, (s) => {
          delete s["x-ocf-version-dispatcher"];
        }),
        TERMS,
        "x-ocf-version-dispatcher"
      );
    });

    it("list versions from their own versions folder", () => {
      const violations = check(TERMS, (s) => {
        s.anyOf[1] = ref("objects/Terms.v2.schema.json");
      });
      expect(violations).toContainEqual(
        expect.stringContaining(TERMS + "#/anyOf/1")
      );
    });

    it("list every version file", () => {
      const violations = check(TERMS, (s) => {
        s.anyOf.pop();
      });
      expect(violations).toContainEqual(
        expect.stringMatching(
          /^objects\/versions\/Terms\.v2\.schema\.json.*dispatcher/
        )
      );
    });

    it("keep the object_type of their versions", () => {
      const violations = check(TERMS_V2, (s) => {
        s.properties.object_type.const = "STAKEHOLDER";
      });
      expect(violations).toContainEqual(
        expect.stringMatching(/Terms\.schema\.json.*object_type/)
      );
    });
  });

  describe("oneOf and anyOf", () => {
    it("rejects a union with an inline branch", () => {
      one(
        check(STAKEHOLDER, (s) => {
          s.properties.contact.oneOf.push({ type: "string" });
        }),
        STAKEHOLDER + "#/properties/contact/oneOf"
      );
    });

    it("rejects a rule below the schema root", () => {
      one(
        check(STAKEHOLDER, (s) => {
          s.properties.contact = {
            type: "object",
            oneOf: [{ required: ["a"] }, { required: ["b"] }],
          };
        }),
        STAKEHOLDER + "#/properties/contact/oneOf"
      );
    });

    it("rejects a rule branch that defines a property", () => {
      one(
        check(CONTACT, (s) => {
          s.anyOf[0].properties.kind = { type: "string" };
        }),
        CONTACT + "#/anyOf"
      );
    });

    it("rejects not outside a rule", () => {
      one(
        check(STAKEHOLDER, (s) => {
          s.properties.path.not = { const: "" };
        }),
        STAKEHOLDER + "#/properties/path/not"
      );
    });
  });
});

describe("the /schema tree", () => {
  let schemas: RawSchemaJson[];

  beforeAll(async () => {
    const filepaths = await getSchemaFilepaths(false);
    schemas = await Promise.all(
      filepaths.map(
        async (file) =>
          JSON.parse((await readFile(file)).toString()) as RawSchemaJson
      )
    );
  });

  it("follows the composition rules in DesignPatterns.md", () => {
    expect(checkSchemaConventions(schemas)).toEqual([]);
  });

  it("is checked at every depth", () => {
    const document = id("objects/Document.schema.json");
    const changed = schemas.map((schema) =>
      schema.$id === document
        ? (() => {
            const copy = structuredClone(schema) as Schema;
            copy.properties.related_objects.items.if = {};
            return copy as RawSchemaJson;
          })()
        : schema
    );
    one(
      checkSchemaConventions(changed),
      "objects/Document.schema.json#/properties/related_objects/items/if"
    );
  });
});
