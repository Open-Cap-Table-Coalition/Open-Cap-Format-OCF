import { beforeAll, describe, expect, it } from "@jest/globals";
import { readFile } from "node:fs/promises";

import { getSchemaFilepaths } from "./Loaders.js";
import { main_schema_base } from "./RefRebase.js";
import type { RawSchemaJson } from "./SchemaComposer.js";
import { checkSchemaConventions } from "./SchemaConventions.js";

// The rules are documented in docs/explainers/DesignPatterns.md, under
// "Approved Patterns". SchemaPatterns.test.ts covers what one schema may
// contain. These tests cover the rules that need more than one schema, and
// the /schema tree as a whole.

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
              type: "string",
              default: { if: {}, not: {} },
            };
          s.anyOf[0].properties.kind.const = "if";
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
        "root of a schema"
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

    it("references primitives only", () => {
      one(
        check(STAKEHOLDER, (s) => {
          s.allOf.push(ref(PLACE));
          s.properties.code = {};
          s.properties.name = {};
        }),
        STAKEHOLDER + "#/allOf/1",
        PLACE,
        "primitive"
      );
    });

    it("keeps {} for inherited properties", () => {
      one(
        check(CONTACT, (s) => {
          s.properties.email = {};
        }),
        CONTACT + "#/properties/email",
        "inherit"
      );
    });

    it("lists inherited properties whatever they are called", () => {
      const violations = check(OBJECT, (s) => {
        s.properties.toString = { type: "string" };
      });
      expect(violations).toContainEqual(
        expect.stringContaining('lists no "toString"')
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

    it("uses a const for a schema with one name", () => {
      one(
        check(STAKEHOLDER, (s) => {
          s.properties.object_type = { enum: ["STAKEHOLDER"] };
        }),
        STAKEHOLDER + "#/properties/object_type",
        "use a const"
      );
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

  describe("$ref", () => {
    it("resolves to a schema of the set", () => {
      one(
        check(STAKEHOLDER, (s) => {
          s.properties.contact.oneOf[0] = ref("types/Missing.schema.json");
        }),
        STAKEHOLDER + "#/properties/contact/oneOf/0",
        "types/Missing.schema.json",
        "does not resolve"
      );
    });
  });

  describe("$ref (continued)", () => {
    it("names a schema by its full $id", () => {
      one(
        check(STAKEHOLDER, (s) => {
          s.properties.contact.oneOf[0] = { $ref: CONTACT };
        }),
        STAKEHOLDER + "#/properties/contact/oneOf/0",
        "does not resolve"
      );
    });

    it("reaches a primitive only through allOf", () => {
      one(
        check(CONTACT, (s) => {
          s.properties.owner = ref(OBJECT);
        }),
        CONTACT + "#/properties/owner",
        "primitive",
        "allOf"
      );
    });

    it("is located by its place in the list it sits in", () => {
      const violations = check(STAKEHOLDER, (s) => {
        s.allOf = [{ ...ref(OBJECT), description: "Not bare." }, ref(PLACE)];
      });
      expect(violations).toContainEqual(
        expect.stringMatching(
          /^objects\/Stakeholder\.schema\.json#\/allOf\/1: .*not a primitive/
        )
      );
    });
  });

  describe("$id", () => {
    const contact = () =>
      (baseline() as Schema[]).find((schema) => schema.$id === id(CONTACT))!;

    it("names one schema", () => {
      expect(
        checkSchemaConventions([...baseline(), contact() as RawSchemaJson])
      ).toEqual([
        expect.stringMatching(/^types\/Contact\.schema\.json: .*same \$id/),
      ]);
    });

    it("is set on every schema", () => {
      const { $id, ...anonymous } = contact();
      const schemas = (baseline() as Schema[]).filter(
        (schema) => schema.$id !== $id
      );
      expect(
        checkSchemaConventions([...schemas, anonymous] as RawSchemaJson[])
      ).toContainEqual("(schema without $id): a schema has an $id");
    });
  });

  describe("folders", () => {
    it("hold the kinds of schema they are named for", () => {
      const closed = {
        type: "object",
        properties: {},
        additionalProperties: false,
      };
      for (const [path, schema] of [
        ["enums/Thing.schema.json", closed],
        ["types/Kind.schema.json", { type: "string", enum: ["A"] }],
        ["primitives/Kind.schema.json", { type: "string", enum: ["A"] }],
        ["files/Code.schema.json", { type: "string", pattern: "^A$" }],
      ] as [string, Schema][])
        expect(check(path, schema)).toContainEqual(
          expect.stringMatching(
            new RegExp(
              "^" + path.replace(/\./g, "\\.") + ": .*" + path.split("/")[0]
            )
          )
        );
      expect(check("other/Thing.schema.json", closed)).toEqual([
        expect.stringMatching(/^other\/Thing\.schema\.json: .*lives in one of/),
      ]);
    });
  });

  describe("rename wrappers", () => {
    it("wrap an object schema or a version dispatcher", () => {
      for (const [target, reason] of [
        [OBJECT, "not a primitive"],
        ["enums/ObjectType.schema.json", "object schema"],
      ])
        expect(
          check(OLD, (s) => {
            s.allOf = [ref(target)];
          })
        ).toContainEqual(
          expect.stringMatching(
            new RegExp("^" + OLD + "#/allOf/0: .*" + reason)
          )
        );
    });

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

    it("list shapes, not other dispatchers or rename wrappers", () => {
      for (const [target, kind] of [
        [TERMS, "version dispatcher"],
        [OLD, "rename wrapper"],
      ])
        expect(
          check("objects/Other.schema.json", {
            "x-ocf-version-dispatcher": true,
            anyOf: [ref(target)],
          })
        ).toContainEqual(
          expect.stringMatching(
            new RegExp(
              "^objects/Other\\.schema\\.json#/anyOf/0: " +
                target +
                " is another " +
                kind
            )
          )
        );
    });

    it("list each version once across dispatchers", () => {
      const violations = check("objects/Other.schema.json", {
        "x-ocf-version-dispatcher": true,
        anyOf: [ref(TERMS_V1)],
      });
      expect(violations).toContainEqual(
        expect.stringMatching(
          /^objects\/versions\/Terms\.v1\.schema\.json: listed by more than one/
        )
      );
    });

    // A schema with properties of its own cannot also choose between whole
    // shapes, marked or not. A file's records are versioned in its items.
    it("are the only root union of $refs", () => {
      const payload = (name: string) => "types/" + name + ".schema.json";
      const hidden = (marked: boolean) => {
        const schemas = baseline() as Schema[];
        const file = schemas.find((schema) => schema.$id === id(FILE))!;
        if (marked) file["x-ocf-version-dispatcher"] = true;
        file.anyOf = [ref(payload("ThingsA")), ref(payload("ThingsB"))];
        for (const name of ["ThingsA", "ThingsB"])
          schemas.push({
            $id: id(payload(name)),
            type: "object",
            properties: {
              items: { type: "array", items: ref(STAKEHOLDER) },
            },
            additionalProperties: false,
          });
        return checkSchemaConventions(schemas as RawSchemaJson[]);
      };
      expect(hidden(false)).toEqual([
        expect.stringMatching(
          /^files\/ThingsFile\.schema\.json#\/anyOf: an object schema does not choose between whole shapes/
        ),
      ]);
      expect(hidden(true)).toContainEqual(
        expect.stringMatching(
          /^files\/ThingsFile\.schema\.json#\/properties: a version dispatcher does not use properties/
        )
      );
    });

    it("compare the names of their versions one by one", () => {
      const schemas = baseline() as Schema[];
      const version = (path: string) =>
        schemas.find((schema) => schema.$id === id(path))!;
      version(TERMS_V1).properties.object_type = { enum: ["TERMS", "X"] };
      version(TERMS_V2).properties.object_type = { const: "TERMS, X" };
      expect(checkSchemaConventions(schemas as RawSchemaJson[])).toContainEqual(
        expect.stringMatching(
          /^objects\/Terms\.schema\.json: its versions declare different object_type names/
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
          s.properties.contact = { oneOf: [{ required: ["a"] }] };
        }),
        STAKEHOLDER + "#/properties/contact/oneOf/0",
        "root"
      );
    });

    // A branch that says what an array holds would hide its records from
    // anything that reads the array from the schema's own properties.
    it("rejects a rule branch that says what an array holds", () => {
      for (const items of [{}, { type: "object" }]) {
        const violations = check(FILE, (s) => {
          s.properties.items = { type: "array", items };
          s.anyOf = [{ properties: { items: { items: ref(STAKEHOLDER) } } }];
        });
        expect(violations).toEqual([
          expect.stringContaining(FILE + "#/properties/items/items: "),
          expect.stringContaining(FILE + "#/anyOf/0/properties/items: "),
        ]);
      }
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

describe("a schema that is not an object", () => {
  it("is reported, not read", () => {
    for (const schema of [[], "schema", null])
      expect(
        checkSchemaConventions([
          ...baseline(),
          schema as unknown as RawSchemaJson,
        ])
      ).toEqual(["(schema without $id): a schema is an object"]);
  });

  it("is not something a $ref can reach", () => {
    expect(
      checkSchemaConventions([
        ...baseline(),
        null as unknown as RawSchemaJson,
        {
          $id: id("types/Other.schema.json"),
          type: "object",
          allOf: [{ $ref: "(schema without $id)" }],
          properties: {},
          additionalProperties: false,
        } as RawSchemaJson,
      ])
    ).toContainEqual(
      "types/Other.schema.json#/allOf/0: (schema without $id) does not resolve"
    );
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
