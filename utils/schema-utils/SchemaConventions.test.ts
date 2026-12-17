import { beforeAll, describe, expect, it } from "@jest/globals";
import { readdir, readFile } from "node:fs/promises";
import { join, sep } from "node:path";

import { readSchemas } from "./Loaders.js";
import { main_schema_base } from "./RefRebase.js";
import {
  applyExperimentalMode,
  EXPERIMENTAL_MODES,
  type RawSchemaJson,
} from "./SchemaComposer.js";
import {
  checkSchemaConventions,
  checkSchemaSet,
  type SchemaDoc,
} from "./SchemaConventions.js";

// The rules are documented in docs/explainers/DesignPatterns.md, under
// "Approved Patterns". SchemaPatterns.test.ts covers what one schema may
// contain. These tests cover the rules that need more than one schema, and
// the /schema tree as a whole.

type Schema = Record<string, any>;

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
const FILE_PRIMITIVE = "primitives/files/File.schema.json";
const FILE = "files/ThingsFile.schema.json";
const KIND = "enums/ContactKind.schema.json";

// What the root of every schema file states.
const headed = (schema: Schema): Schema =>
  typeof schema !== "object" || schema === null || Array.isArray(schema)
    ? schema
    : {
        $schema: "http://json-schema.org/draft-07/schema",
        title: "A title",
        description: "A description.",
        ...schema,
      };

// One schema per supported pattern. Every rule passes on this set.
const baseline = (): RawSchemaJson[] => bare().map(headed) as RawSchemaJson[];
function bare(): Schema[] {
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
      $id: id(FILE_PRIMITIVE),
      type: "object",
      properties: {
        file_type: ref("enums/FileType.schema.json"),
      },
      required: ["file_type"],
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
        kind: ref(KIND),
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
    { $id: id(KIND), type: "string", enum: ["EMAIL", "PHONE"] },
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
      allOf: [ref(FILE_PRIMITIVE)],
      properties: {
        file_type: { const: "OCF_THINGS_FILE" },
        items: {
          type: "array",
          items: { oneOf: [ref(STAKEHOLDER), ref(NEW), ref(TERMS)] },
        },
      },
      required: ["file_type", "items"],
      additionalProperties: false,
    },
  ];
}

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
  return checkSchemaConventions(schemas.map(headed) as RawSchemaJson[]);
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
          for (const name of ["if", "then", "else", "not", "items"])
            s.properties[name] = { type: "string", default: "if" };
          s.required = ["if", "not"];
          s.dependencies.then = ["else", "items"];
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
      expect(violations).toEqual([
        `${STAKEHOLDER}#/properties/object_type: STAKEHOLDR is not in enums/ObjectType.schema.json, which ${OBJECT} references`,
        "enums/ObjectType.schema.json: no schema declares STAKEHOLDER",
      ]);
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

    // The documentation and the release are laid out by $id, so an $id that
    // is not the file's path writes a page somewhere else, or over another.
    it("is the base URL followed by a path under /schema", () => {
      const named = ($id: string) => {
        const schemas = (baseline() as Schema[]).filter(
          (schema) => schema.$id !== id(PLACE)
        );
        const place = (baseline() as Schema[]).find(
          (schema) => schema.$id === id(PLACE)
        )!;
        return checkSchemaConventions([
          ...schemas,
          { ...place, $id },
        ] as RawSchemaJson[]);
      };
      expect(named(id("types/geo/Place.schema.json"))).toEqual([]);
      expect(named(id("types/Place.v3.schema.json"))).toEqual([
        "types/Place.v3.schema.json: no version dispatcher lists this version file",
      ]);
      for (const $id of [
        "types/Place.schema.json",
        "https://example.test/schema/types/Place.schema.json",
        id("types/Place"),
        id("types/Place.json"),
        id("types/../../README.schema.json"),
        id("types/./Place.schema.json"),
        id("types//Place.schema.json"),
        id("types/Place.schema.json#/properties"),
        id("types/My Place.schema.json"),
        id("types/place.schema.json"),
        id("types/409Place.schema.json"),
        id("Place.schema.json"),
      ])
        expect(named($id)).toEqual([
          expect.stringMatching(/: an \$id is .* followed by the file's path/),
        ]);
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
          expect.stringContaining(`${path}: ${path.split("/")[0]}/ holds `)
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

    // Each old name routes to one schema, so one wrapper keeps it.
    it("keep each old name once", () => {
      const AGAIN = "objects/OldAgain.schema.json";
      expect(
        checkAll((find, schemas) =>
          schemas.push({ ...find(OLD), $id: id(AGAIN) })
        )
      ).toEqual([
        `TX_OLD is the old name in more than one rename wrapper: ${OLD}, ${AGAIN}`,
      ]);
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
      const misplaced = "objects/Terms.v2.schema.json";
      const schemas = baseline() as Schema[];
      schemas.push({
        ...schemas.find((s) => s.$id === id(TERMS_V2)),
        $id: id(misplaced),
      });
      schemas.find((s) => s.$id === id(TERMS))!.anyOf[1] = ref(misplaced);
      const violations = checkSchemaConventions(
        schemas.map(headed) as RawSchemaJson[]
      );
      expect(violations).toContainEqual(
        expect.stringMatching(
          new RegExp(
            `^${TERMS}#/anyOf/1: .*${misplaced}.*versions are files at`
          )
        )
      );
      expect(violations.join("\n")).not.toContain("does not resolve");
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

    // A dispatcher versions a record: an object schema that declares
    // object_type. Types and enums are not versioned, and neither is a
    // dispatcher or a rename wrapper.
    it("list records, and nothing else", () => {
      for (const target of [TERMS, OLD, KIND, PLACE, "types/Day.schema.json"])
        expect(
          checkAll((_find, schemas) =>
            schemas.push(
              {
                $id: id("types/Day.schema.json"),
                type: "string",
                format: "date",
              },
              {
                $id: id("objects/Other.schema.json"),
                "x-ocf-version-dispatcher": true,
                anyOf: [ref(target)],
              }
            )
          )
        ).toContainEqual(
          `objects/Other.schema.json#/anyOf/0: ${target} is not a record; a version is an object schema that declares object_type`
        );
    });

    it("live in /schema/objects", () => {
      const dispatcher = (path: string) =>
        check(path, {
          "x-ocf-version-dispatcher": true,
          anyOf: [ref(TERMS_V1)],
        });
      expect(dispatcher("types/Terms.schema.json")).toContainEqual(
        "types/Terms.schema.json: types/ holds object schemas, string types; this is a version dispatcher"
      );
      expect(dispatcher("enums/Terms.schema.json")).toContainEqual(
        "enums/Terms.schema.json: enums/ holds enums; this is a version dispatcher"
      );
    });

    // The three places a dispatcher is referenced: alone as an array's
    // items, as one of a union of records there, and by a rename wrapper.
    it("are listed where records are, or wrapped by a rename wrapper", () => {
      // The baseline's file lists the dispatcher in a union of records.
      expect(
        check(FILE, (s) => (s.properties.items.items = ref(TERMS)))
      ).toEqual([]);
      expect(
        checkAll((find, schemas) => {
          find("enums/ObjectType.schema.json").enum.push("OLD_TERMS");
          for (const version of [TERMS_V1, TERMS_V2])
            find(version).properties.object_type = {
              enum: ["OLD_TERMS", "TERMS"],
            };
          schemas.push({
            $id: id("objects/OldTerms.schema.json"),
            allOf: [ref(TERMS)],
            properties: { object_type: { const: "OLD_TERMS" } },
          });
        })
      ).toEqual([]);
    });

    // A property that held a dispatcher would have its value compared with
    // what it inherits, version by version. No property holds one.
    it("are never what a property holds", () => {
      const held = (path: string, at: string) =>
        `${path}#${at}: ${TERMS} is a version dispatcher, which versions a record; list it in the items of an array of records, alone or in a union`;
      expect(
        check(CONTACT, (s) => (s.properties.terms = ref(TERMS)))
      ).toContainEqual(held(CONTACT, "/properties/terms"));
      expect(
        check(CONTACT, (s) => {
          s.properties.terms = { oneOf: [ref(TERMS), { type: "null" }] };
        })
      ).toContainEqual(held(CONTACT, "/properties/terms/oneOf/0"));
      // A property named `items` is a property like any other.
      expect(
        check(FILE, (s) => (s.properties.items = ref(TERMS)))
      ).toContainEqual(held(FILE, "/properties/items"));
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

    // Listing a version twice is one mistake, in one dispatcher.
    it("list each version once", () => {
      one(
        check(TERMS, (s) => s.anyOf.push(ref(TERMS_V1))),
        `${TERMS}#/anyOf/2: lists ${id(TERMS_V1)} a second time`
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
              items: { type: "array", items: { type: "string" } },
            },
            additionalProperties: false,
          });
        return checkSchemaConventions(schemas.map(headed) as RawSchemaJson[]);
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

// The baseline with any number of schemas changed or added.
function checkAll(
  change: (find: (path: string) => Schema, schemas: Schema[]) => void
): string[] {
  const schemas = baseline() as Schema[];
  change((path) => schemas.find((schema) => schema.$id === id(path))!, schemas);
  return checkSchemaConventions(schemas.map(headed) as RawSchemaJson[]);
}

describe("checkSchemaConventions (what the tools rely on)", () => {
  describe("inheritance", () => {
    // Composing a schema follows allOf to the end, so a loop has no end.
    it("never leads back to the schema it starts from", () => {
      one(
        check(OBJECT, (s) => (s.allOf = [ref(OBJECT)])),
        `${OBJECT}: refers back to itself: ${OBJECT} → ${OBJECT}`
      );
      const BASE = "primitives/Base.schema.json";
      const loop = checkAll((find, schemas) => {
        find(OBJECT).allOf = [ref(BASE)];
        schemas.push({
          $id: id(BASE),
          type: "object",
          allOf: [ref(OBJECT)],
          properties: {},
        });
      });
      expect(loop).toEqual([
        `${OBJECT}: refers back to itself: ${OBJECT} → ${BASE} → ${OBJECT}`,
        `${BASE}: refers back to itself: ${BASE} → ${OBJECT} → ${BASE}`,
      ]);
    });

    it("may reach one primitive along two paths", () => {
      const LEFT = "primitives/Left.schema.json";
      const RIGHT = "primitives/Right.schema.json";
      expect(
        checkAll((find, schemas) => {
          for (const path of [LEFT, RIGHT])
            schemas.push({
              $id: id(path),
              type: "object",
              allOf: [ref(OBJECT)],
              properties: {},
            });
          find(STAKEHOLDER).allOf = [ref(LEFT), ref(RIGHT)];
        })
      ).toEqual([]);
    });
  });

  describe("$ref", () => {
    // Inlining a schema into the schemas that use it has no end either.
    it("never leads back to the schema that holds it", () => {
      one(
        check(PLACE, (s) => (s.properties.within = ref(PLACE))),
        `${PLACE}: refers back to itself: ${PLACE} → ${PLACE}`
      );
      for (const held of [
        { type: "array", items: ref(CONTACT) },
        { oneOf: [ref(CONTACT), { type: "null" }] },
      ])
        expect(
          checkAll((find) => {
            find(CONTACT).properties.place = ref(PLACE);
            find(PLACE).properties.contact = held;
          })
        ).toEqual([
          `${CONTACT}: refers back to itself: ${CONTACT} → ${PLACE} → ${CONTACT}`,
          `${PLACE}: refers back to itself: ${PLACE} → ${CONTACT} → ${PLACE}`,
        ]);
    });

    // A version comes and goes, and a build can leave it out. Its
    // dispatcher's $id is the one that stays.
    it("reaches a version only through its dispatcher", () => {
      const version =
        TERMS_V1 + " is a version of " + TERMS + "; reference the dispatcher";
      one(
        check(CONTACT, (s) => (s.properties.terms = ref(TERMS_V1))),
        CONTACT + "#/properties/terms: " + version
      );
      one(
        check(FILE, (s) => s.properties.items.items.oneOf.push(ref(TERMS_V2))),
        FILE + "#/properties/items/items/oneOf/3: " + TERMS_V2
      );
      expect(check(OLD, (s) => (s.allOf = [ref(TERMS_V1)]))).toContainEqual(
        OLD +
          "#/allOf/0: " +
          version +
          ", which stays in place as versions are added and withdrawn"
      );
    });

    it("never points to a rename wrapper", () => {
      one(
        check(FILE, (s) => s.properties.items.items.oneOf.push(ref(OLD))),
        FILE + "#/properties/items/items/oneOf/3: " + OLD,
        "is a rename wrapper",
        "reference the schema it wraps"
      );
    });

    // Objects point to each other by id. Only a file holds objects.
    it("reaches an object only from a file schema", () => {
      for (const from of [STAKEHOLDER, CONTACT])
        one(
          check(from, (s) => (s.properties.other = ref(NEW))),
          from + "#/properties/other: " + NEW,
          "only a file schema holds"
        );
      one(
        check(CONTACT, (s) => {
          s.properties.others = { type: "array", items: ref(TERMS) };
        }),
        CONTACT + "#/properties/others/items: " + TERMS
      );
      expect(check(FILE, (s) => (s.properties.first = ref(NEW)))).toEqual([]);
    });

    it("never points to a file schema", () => {
      one(
        check(PLACE, (s) => (s.properties.file = ref(FILE))),
        PLACE + "#/properties/file: " + FILE,
        "which nothing references"
      );
      // The wrapper's own rules also report what it no longer wraps.
      expect(check(OLD, (s) => (s.allOf = [ref(FILE)]))).toContain(
        OLD +
          "#/allOf/0: " +
          FILE +
          " is a file schema, which nothing references"
      );
    });
  });

  describe("a file", () => {
    it("inherits the file primitive", () => {
      one(
        check(FILE, (s) => delete s.allOf),
        FILE + "#/allOf: a file schema inherits " + FILE_PRIMITIVE
      );
    });

    it("inherits the file primitive through another primitive", () => {
      const special = "primitives/files/SpecialFile.schema.json";
      const withParent = (parent: string) =>
        checkAll((find, schemas) => {
          find(FILE).allOf = [ref(special)];
          schemas.push({
            $id: id(special),
            type: "object",
            allOf: [ref(parent)],
            properties: {},
          });
        });
      expect(withParent(FILE_PRIMITIVE)).toEqual([]);
      expect(withParent(special)).toContain(
        FILE + "#/allOf: a file schema inherits " + FILE_PRIMITIVE
      );
    });

    it("requires items except in the manifest", () => {
      const withoutItems = (s: Schema) => {
        delete s.properties.items;
        s.required = ["file_type"];
      };
      one(
        check(FILE, withoutItems),
        FILE + "#/properties/items: a file's items is an array of objects"
      );
      expect(
        checkAll((find) => {
          withoutItems(find(FILE));
          find(FILE).properties.file_type.const = "OCF_MANIFEST_FILE";
          find("enums/FileType.schema.json").enum = ["OCF_MANIFEST_FILE"];
        })
      ).toEqual([]);
    });

    it("holds objects in its items", () => {
      one(
        check(FILE, (s) => s.properties.items.items.oneOf.push(ref(PLACE))),
        FILE +
          "#/properties/items/items/oneOf/3: " +
          PLACE +
          " is not an object"
      );
      one(
        check(FILE, (s) => (s.properties.items.items = { type: "string" })),
        FILE + "#/properties/items: a file's items is an array of objects"
      );
      one(
        check(FILE, (s) => (s.properties.items = ref(PLACE))),
        FILE + "#/properties/items: a file's items is an array of objects"
      );
    });

    it("has its items checked whatever another property holds", () => {
      const violations = check(FILE, (s) => {
        s.properties.items_count = { type: "number" };
        s.properties.items = ref(PLACE);
      });
      expect(violations).toHaveLength(2);
      expect(violations).toContainEqual(
        expect.stringMatching(
          new RegExp("^" + FILE + "#/properties/items_count: ")
        )
      );
      expect(violations).toContainEqual(
        FILE +
          "#/properties/items: a file's items is an array of objects, each a $ref"
      );
    });
  });

  describe("an inherited property", () => {
    // allOf applies the inherited definition too, so a schema that widens or
    // replaces it describes records nothing accepts, and the tools that
    // flatten schemas each resolve the clash their own way.
    const overriding = (inherited: Schema, own: Schema) =>
      checkAll((find) => {
        find(OBJECT).properties.kind = inherited;
        for (const path of [NEW, TERMS_V1]) find(path).properties.kind = {};
        find(STAKEHOLDER).properties.kind = own;
      });
    const changes = STAKEHOLDER + "#/properties/kind: changes what " + OBJECT;

    it("is narrowed to a const or names of the enum it references", () => {
      expect(overriding(ref(KIND), { const: "EMAIL" })).toEqual([]);
      expect(overriding(ref(KIND), { enum: ["EMAIL", "PHONE"] })).toEqual(
        // An enum in a property is only for the names of a renamed schema.
        [
          expect.stringContaining(
            "#/properties/kind/enum: an enum in a property"
          ),
        ]
      );
      one(
        overriding(ref(KIND), { const: "FAX" }),
        `${STAKEHOLDER}#/properties/kind: FAX is not in ${KIND}, which ${OBJECT} references`
      );
      one(overriding({ type: "string" }, { const: "EMAIL" }), changes);
    });

    it("is narrowed to some of the schemas of its union", () => {
      const all = { oneOf: [ref(CONTACT), ref(PLACE), { type: "null" }] };
      expect(overriding(all, { oneOf: [ref(PLACE)] })).toEqual([]);
      expect(
        overriding(all, { oneOf: [ref(PLACE), { type: "null" }] })
      ).toEqual([]);
      one(overriding(all, { oneOf: [ref(PLACE), ref(KIND)] }), changes);
      one(
        overriding(
          { oneOf: [ref(PLACE)] },
          { oneOf: [ref(PLACE), { type: "null" }] }
        ),
        changes
      );
    });

    // Versioning a type was withdrawn: no schema did it, and comparing what
    // such a property allows meant reading every version of the type. Each
    // rule that keeps a dispatcher to records reports it, and so does this
    // one, which no longer looks inside a dispatcher.
    it("is not compared through a version dispatcher", () => {
      const DATE = "types/Date.schema.json";
      const V1 = "types/versions/Date.v1.schema.json";
      const V2 = "types/versions/Date.v2.schema.json";
      const record =
        "is not a record; a version is an object schema that declares object_type";
      const held = `${DATE} is a version dispatcher, which versions a record; list it in the items of an array of records, alone or in a union`;
      const violations = checkAll((find, schemas) => {
        schemas.push(
          {
            $id: id(DATE),
            "x-ocf-version-dispatcher": true,
            anyOf: [ref(V1), ref(V2)],
          },
          { $id: id(V1), type: "string", format: "date" },
          { $id: id(V2), type: "string", pattern: "^date" }
        );
        find(OBJECT).properties.kind = {
          oneOf: [ref(DATE), { type: "null" }],
        };
        for (const path of [NEW, TERMS_V1]) find(path).properties.kind = {};
        find(STAKEHOLDER).properties.kind = { oneOf: [ref(DATE)] };
      });
      expect(violations).toHaveLength(6);
      expect(violations).toEqual(
        expect.arrayContaining([
          `${DATE}#/anyOf/0: ${V1} ${record}`,
          `${DATE}#/anyOf/1: ${V2} ${record}`,
          `${OBJECT}#/properties/kind/oneOf/0: ${held}`,
          `${STAKEHOLDER}#/properties/kind/oneOf/0: ${held}`,
          expect.stringContaining(changes),
          `${DATE}: types/ holds object schemas, string types; this is a version dispatcher`,
        ])
      );
    });

    // Outside /schema, where no folder rule applies, the comparison still
    // never reads a dispatcher's versions: whatever they are, it is rejected.
    it("rejects a union that lists a dispatcher, whatever its versions are", () => {
      const parent: SchemaDoc = {
        name: "parent",
        at: "",
        primitive: true,
        node: {
          type: "object",
          properties: {
            kind: { oneOf: [{ $ref: "dispatch" }, { type: "null" }] },
          },
        },
      };
      const child: SchemaDoc = {
        name: "child",
        at: "",
        primitive: false,
        node: {
          type: "object",
          allOf: [{ $ref: "parent" }],
          properties: { kind: { oneOf: [{ $ref: "dispatch" }] } },
          additionalProperties: false,
        },
      };
      const dispatch: SchemaDoc = {
        name: "dispatch",
        at: "",
        primitive: false,
        node: {
          "x-ocf-version-dispatcher": true,
          anyOf: [{ $ref: "string" }, { $ref: "unknown" }],
        },
      };
      const string: SchemaDoc = {
        name: "string",
        at: "",
        primitive: false,
        node: { type: "string", enum: ["A"] },
      };
      const docs = [parent, child, dispatch, string];
      const targets = new Map(docs.map((doc) => [doc.name, doc]));
      const violations = () =>
        checkSchemaSet({
          docs: [child],
          context: [parent, dispatch, string],
          resolve: (ref) => targets.get(ref),
        }).violations;
      const rejected = expect.stringContaining(
        "child#/properties/kind: changes what parent"
      );
      expect(violations()).toContainEqual(rejected);
      targets.set("unknown", {
        name: "unknown",
        at: "",
        primitive: false,
        node: { type: "null" },
      });
      expect(violations()).toContainEqual(rejected);
      targets.get("unknown")!.node = { $ref: "dispatch" };
      expect(violations()).toContainEqual(rejected);
    });

    it("stops at a reference that leads back to itself", () => {
      const loop: SchemaDoc = {
        name: "loop",
        at: "",
        primitive: false,
        node: { $ref: "loop" },
      };
      const parent: SchemaDoc = {
        name: "parent",
        at: "",
        primitive: true,
        node: {
          type: "object",
          properties: {
            kind: { oneOf: [{ $ref: "loop" }, { type: "null" }] },
          },
        },
      };
      const child: SchemaDoc = {
        name: "child",
        at: "",
        primitive: false,
        node: {
          type: "object",
          allOf: [{ $ref: "parent" }],
          properties: { kind: { oneOf: [{ $ref: "loop" }] } },
          additionalProperties: false,
        },
      };
      const targets = new Map(
        [loop, parent, child].map((doc) => [doc.name, doc])
      );
      expect(
        checkSchemaSet({
          docs: [child],
          context: [loop, parent],
          resolve: (ref) => targets.get(ref),
        }).violations
      ).toContainEqual(
        expect.stringContaining("child#/properties/kind: changes what parent")
      );
    });

    it("canonicalizes nested schemas and unordered union branches", () => {
      const BASE = "https://extension.test/";
      const left: SchemaDoc = {
        name: BASE + "Left.schema.json",
        at: "",
        primitive: true,
        node: {
          type: "object",
          properties: {
            kind: {
              type: "array",
              items: { oneOf: [ref(CONTACT), ref(PLACE)] },
            },
          },
        },
      };
      const right: SchemaDoc = {
        name: BASE + "Right.schema.json",
        at: "",
        primitive: true,
        node: {
          type: "object",
          properties: {
            kind: {
              type: "array",
              items: { oneOf: [ref(PLACE), ref(CONTACT)] },
            },
          },
        },
      };
      const root: SchemaDoc = {
        name: BASE + "Thing.schema.json",
        at: "",
        primitive: false,
        node: {
          type: "object",
          allOf: [{ $ref: left.name }, { $ref: right.name }],
          properties: { kind: {} },
          additionalProperties: false,
        },
      };
      const targets = new Map([
        [left.name, left],
        [right.name, right],
        [id(CONTACT), left],
        [id(PLACE), right],
      ]);
      expect(
        checkSchemaSet({
          docs: [root],
          context: [left, right],
          resolve: (ref) => targets.get(ref),
        }).violations
      ).toEqual([]);
    });

    it("is never replaced or widened", () => {
      one(overriding({ type: "string" }, { type: "integer" }), changes);
      one(
        overriding(ref(PLACE), { oneOf: [ref(PLACE), { type: "null" }] }),
        changes
      );
      one(overriding(ref(KIND), ref(PLACE)), changes);
      // Saying the same again, with another description, changes nothing.
      expect(
        overriding({ type: "string" }, { type: "string", description: "Kind." })
      ).toEqual([]);
    });

    // A default and a deprecation are annotations: they allow nothing new.
    it("may gain a default or a deprecation", () => {
      expect(overriding(ref(KIND), { ...ref(KIND), default: "EMAIL" })).toEqual(
        []
      );
      expect(
        overriding({ type: "string" }, { type: "string", deprecated: true })
      ).toEqual([]);
      expect(
        overriding(
          { type: "string", default: "A" },
          { type: "string", default: "B" }
        )
      ).toEqual([]);
      // The default is still checked against the enum.
      one(
        overriding(ref(KIND), { ...ref(KIND), default: "FAX" }),
        `${STAKEHOLDER}#/properties/kind/default: "FAX" is not a value of ${KIND}`
      );
    });

    it("has one definition, whichever primitive it comes from", () => {
      const SECOND = "primitives/Second.schema.json";
      const two = (other: Schema) =>
        checkAll((find, schemas) => {
          find(OBJECT).properties.kind = { type: "string" };
          for (const path of [NEW, TERMS_V1]) find(path).properties.kind = {};
          schemas.push({
            $id: id(SECOND),
            type: "object",
            properties: { kind: other },
          });
          find(STAKEHOLDER).allOf.push(ref(SECOND));
          find(STAKEHOLDER).properties.kind = {};
        });
      expect(two({ type: "string", description: "The same." })).toEqual([]);
      one(
        two({ type: "integer" }),
        `${STAKEHOLDER}#/allOf: ${OBJECT} and ${SECOND} define kind differently`
      );
      // The tools that flatten the schema would pick one of the two defaults.
      one(
        two({ type: "string", default: "A" }),
        `${STAKEHOLDER}#/allOf: ${OBJECT} and ${SECOND} define kind differently`
      );
    });

    it("requires a primitive override to preserve its inherited definition", () => {
      const SECOND = "primitives/Second.schema.json";
      const override = (own: Schema) =>
        checkAll((find, schemas) => {
          find(OBJECT).properties.kind = { type: "string", default: "A" };
          for (const path of [NEW, TERMS_V1, STAKEHOLDER])
            find(path).properties.kind = {};
          schemas.push({
            $id: id(SECOND),
            type: "object",
            allOf: [ref(OBJECT)],
            properties: { kind: own },
          });
        });
      expect(override({})).toEqual([]);
      expect(
        override({ type: "string", default: "A", description: "Kind." })
      ).toEqual([]);
      for (const own of [
        { type: "string", default: "B" },
        { type: "string" },
        { type: "integer", default: 1 },
      ])
        one(
          override(own),
          `${SECOND}#/properties/kind`,
          `define kind differently`
        );
    });

    it("compares references by their resolved target in each source context", () => {
      const BASE = "https://extension.test/";
      const kindRef = { $ref: BASE + "Kind.schema.json" };
      const left: SchemaDoc = {
        name: BASE + "Left.schema.json",
        at: "",
        primitive: true,
        node: {
          type: "object",
          properties: {
            kind: {
              type: "array",
              items: { oneOf: [kindRef, { type: "null" }] },
            },
          },
        },
      };
      const right: SchemaDoc = {
        name: BASE + "Right.schema.json",
        at: "",
        primitive: true,
        node: {
          type: "object",
          properties: {
            kind: {
              type: "array",
              items: { oneOf: [kindRef, { type: "null" }] },
            },
          },
        },
      };
      const leftKind: SchemaDoc = {
        name: BASE + "LeftKind.schema.json",
        at: "",
        primitive: false,
        node: { type: "string", enum: ["A"] },
      };
      const rightKind: SchemaDoc = {
        name: BASE + "RightKind.schema.json",
        at: "",
        primitive: false,
        node: { type: "string", enum: ["B"] },
      };
      const root: SchemaDoc = {
        name: BASE + "Thing.schema.json",
        at: "",
        primitive: false,
        node: {
          type: "object",
          allOf: [{ $ref: left.name }, { $ref: right.name }],
          properties: { kind: {} },
          additionalProperties: false,
        },
      };
      const violations = checkSchemaSet({
        docs: [root],
        context: [left, right, leftKind, rightKind],
        resolve: (ref, from) => {
          if (ref === left.name) return left;
          if (ref === right.name) return right;
          if (ref === BASE + "Kind.schema.json")
            return from === left ? leftKind : rightKind;
          return undefined;
        },
      }).violations;
      expect(violations).toContainEqual(
        expect.stringContaining(
          `${root.name}#/allOf: ${left.name} and ${right.name} define kind differently`
        )
      );
    });

    it("rejects a narrowed oneOf whose retained branch overlaps a removed branch", () => {
      const BASE = "https://extension.test/";
      const parent: SchemaDoc = {
        name: BASE + "Parent.schema.json",
        at: "",
        primitive: true,
        node: {
          type: "object",
          properties: {
            kind: {
              oneOf: [
                { $ref: BASE + "KindA.schema.json" },
                { $ref: BASE + "KindB.schema.json" },
              ],
            },
          },
        },
      };
      const child: SchemaDoc = {
        name: BASE + "Child.schema.json",
        at: "",
        primitive: false,
        node: {
          type: "object",
          allOf: [{ $ref: parent.name }],
          properties: {
            kind: { oneOf: [{ $ref: BASE + "KindA.schema.json" }] },
          },
          additionalProperties: false,
        },
      };
      const kindA: SchemaDoc = {
        name: BASE + "KindA.schema.json",
        at: "",
        primitive: false,
        node: { type: "string", enum: ["A", "B"] },
      };
      const kindB: SchemaDoc = {
        name: BASE + "KindB.schema.json",
        at: "",
        primitive: false,
        node: { type: "string", enum: ["A", "C"] },
      };
      const schemas = [parent, child, kindA, kindB];
      const byId = new Map(schemas.map((schema) => [schema.name, schema]));
      const violations = checkSchemaSet({
        docs: [child],
        context: [parent, kindA, kindB],
        resolve: (ref) => byId.get(ref),
      }).violations;
      expect(violations).toContainEqual(
        expect.stringContaining(
          `${child.name}#/properties/kind: changes what ${parent.name}`
        )
      );
    });
  });

  describe("a default on a reference", () => {
    const withDefault = (path: string, value: unknown) =>
      check(CONTACT, (s) => {
        s.properties.kind = { ...ref(path), default: value };
      });

    it("is a value of the enum it references", () => {
      expect(withDefault(KIND, "EMAIL")).toEqual([]);
      one(
        withDefault(KIND, "FAX"),
        CONTACT + '#/properties/kind/default: "FAX" is not a value of ' + KIND
      );
      one(withDefault(KIND, 1), "1 is not a value of");
    });

    it("is not set on a reference to anything else", () => {
      expect(
        check(CONTACT, (s) => {
          s.properties.place = { ...ref(PLACE), default: {} };
        })
      ).toEqual([
        CONTACT +
          "#/properties/place/default: a default on a reference names a value of the enum it references",
      ]);
    });
  });

  describe("a rule", () => {
    it("selects one of the values the property can hold", () => {
      one(
        check(CONTACT, (s) => (s.anyOf[0].properties.kind.const = "FAX")),
        CONTACT + '#/anyOf/0/properties/kind: "FAX" is not a value of ' + KIND
      );
      one(
        check(CONTACT, (s) => (s.anyOf[0].properties.kind.const = true)),
        "true is not a value of"
      );
    });

    it("selects on a boolean or on a reference to an enum", () => {
      const neither =
        "a rule selects on a boolean or on a reference to an enum";
      one(
        check(CONTACT, (s) => {
          s.anyOf[0].properties.email = { const: "a@example.com" };
        }),
        CONTACT + "#/anyOf/0/properties/email: " + neither,
        "email is neither"
      );
      const flagged = (value: unknown) =>
        check(CONTACT, (s) => {
          s.properties.active = { type: "boolean" };
          s.anyOf[0].properties.active = { const: value };
        });
      expect(flagged(true)).toEqual([]);
      one(
        flagged("true"),
        CONTACT +
          '#/anyOf/0/properties/active: "true" is not a boolean literal, which a rule needs to select on active'
      );
    });

    it("is checked in a nested rule too", () => {
      one(
        check(CONTACT, (s) => {
          s.anyOf[0].oneOf = [{ properties: { kind: { const: "FAX" } } }];
        }),
        CONTACT + "#/anyOf/0/oneOf/0/properties/kind: "
      );
    });

    it("reads an inherited property from the primitive that defines it", () => {
      const selecting = (value: string) =>
        checkAll((find) => {
          find(OBJECT).properties.kind = ref(KIND);
          for (const path of [STAKEHOLDER, NEW, TERMS_V1])
            find(path).properties.kind = {};
          find(STAKEHOLDER).oneOf[0].properties = { kind: { const: value } };
        });
      expect(selecting("PHONE")).toEqual([]);
      one(
        selecting("FAX"),
        STAKEHOLDER +
          '#/oneOf/0/properties/kind: "FAX" is not a value of ' +
          KIND
      );
    });
  });

  describe("a schema file", () => {
    it("states its $schema, title and description", () => {
      for (const keyword of ["$schema", "title", "description"]) {
        const schemas = baseline() as Schema[];
        delete schemas.find((schema) => schema.$id === id(PLACE))![keyword];
        expect(checkSchemaConventions(schemas as RawSchemaJson[])).toEqual([
          `${PLACE}: a schema file states its ${keyword}`,
        ]);
      }
    });
  });
});

// checkSchemaSet checks some schemas among others it reads but does not check,
// as the CLI checks an extension among the core schemas.
describe("checkSchemaSet", () => {
  const EXTENSION = "https://extension.test/Thing.schema.json";
  const thing = (properties: Schema): Schema => ({
    $id: EXTENSION,
    type: "object",
    properties,
    additionalProperties: false,
  });
  // The extension's schemas, checked among `core`. A $ref names a schema of
  // either by its $id.
  function extension(
    schemas: Schema[],
    core = baseline() as Schema[]
  ): string[] {
    const doc = (node: Schema): SchemaDoc => ({
      name: node.$id,
      at: "",
      node,
      primitive: node.$id.startsWith(id("primitives/")),
    });
    const context = core.map(headed).map(doc);
    const docs = schemas.map(headed).map(doc);
    const byId = new Map(
      [...context, ...docs].map((each) => [each.name, each])
    );
    return checkSchemaSet({
      docs,
      context,
      resolve: (ref) => byId.get(ref),
    }).violations;
  }

  it("reaches a version only through its dispatcher, wherever that is", () => {
    one(
      extension([thing({ terms: ref(TERMS_V1) })]),
      `${EXTENSION}#/properties/terms: ${id(TERMS_V1)} is a version of ${id(
        TERMS
      )}; reference the dispatcher`
    );
  });

  // A rename wrapper around the set keeps its old name valid for a record
  // in it, and for each version in it.
  it("holds a record in it to a rename around it", () => {
    const core = (baseline() as Schema[]).filter((s) => s.$id !== id(NEW));
    const [renamed] = (baseline() as Schema[]).filter((s) => s.$id === id(NEW));
    expect(extension([renamed], core)).toEqual([]);
    renamed.properties.object_type = { const: "TX_NEW" };
    one(
      extension([renamed], core),
      `${id(OLD)}: wraps ${id(
        NEW
      )}, whose object_type must be an enum that accepts TX_OLD`
    );
  });

  it("holds only the versions in it to a rename around it", () => {
    const core = (baseline() as Schema[]).filter((s) => s.$id !== id(TERMS_V2));
    core.find((s) => s.$id === id(OLD))!.allOf = [ref(TERMS)];
    const [version] = (baseline() as Schema[]).filter(
      (s) => s.$id === id(TERMS_V2)
    );
    version.properties.object_type = { enum: ["TX_OLD", "TERMS"] };
    expect(extension([version], core).join("\n")).not.toContain(
      "wraps " + id(TERMS_V1)
    );
    version.properties.object_type = { const: "TERMS" };
    expect(extension([version], core)).toContainEqual(
      `${id(OLD)}: wraps ${id(
        TERMS_V2
      )}, whose object_type must be an enum that accepts TX_OLD`
    );
  });

  it("gives each object_type one owner, among the schemas around it too", () => {
    one(
      extension([thing({ object_type: { const: "STAKEHOLDER" } })]),
      "STAKEHOLDER is declared by ",
      id(STAKEHOLDER),
      EXTENSION
    );
  });

  // An extension publishes one file. Its root and each of its definitions is
  // a schema of the set, and is held to the same rules among the core schemas.
  it("checks a bundle's root and its definitions as schemas of one file", () => {
    const record: Schema = {
      type: "object",
      properties: { id: { type: "string" }, terms: ref(TERMS) },
      required: ["id"],
      additionalProperties: false,
    };
    const root = headed({
      $id: EXTENSION,
      type: "object",
      properties: {
        things: { type: "array", items: { $ref: "#/definitions/Thing" } },
      },
      additionalProperties: false,
      definitions: { Thing: record },
    });
    const violations = (bundled: boolean) => {
      const file = { name: EXTENSION, primitive: false };
      const docs: SchemaDoc[] = [
        { ...file, at: "", node: root, bundle: bundled ? "root" : undefined },
        {
          ...file,
          at: "/definitions/Thing",
          node: record,
          bundle: bundled ? "definition" : undefined,
        },
      ];
      const context: SchemaDoc[] = (baseline() as Schema[]).map((node) => ({
        name: node.$id,
        at: "",
        node,
        primitive: node.$id.startsWith(id("primitives/")),
      }));
      const byId = new Map(context.map((each) => [each.name, each]));
      return checkSchemaSet({
        docs,
        context,
        resolve: (ref) =>
          ref === "#/definitions/Thing" ? docs[1] : byId.get(ref),
      }).violations;
    };
    // A property never holds a dispatcher, in a definition as in a file.
    one(
      violations(true),
      `${EXTENSION}#/definitions/Thing/properties/terms: ${id(
        TERMS
      )} is a version dispatcher`
    );
    record.properties.terms = ref(TERMS_V1);
    one(
      violations(true),
      `${EXTENSION}#/definitions/Thing/properties/terms: ${id(
        TERMS_V1
      )} is a version of ${id(TERMS)}; reference the dispatcher`
    );
    delete record.properties.terms;
    expect(violations(true)).toEqual([]);
    // Outside a bundle, a file holds one schema.
    expect(violations(false).join("\n")).toContain(
      `${EXTENSION}#/definitions: `
    );
  });

  // The schemas around the set are checked on their own.
  it("reports nothing that involves only the schemas around it", () => {
    const core: Schema[] = [
      ...(baseline() as Schema[]),
      {
        $id: id("objects/Other.schema.json"),
        "x-ocf-version-dispatcher": true,
        anyOf: [ref(TERMS_V1)],
      },
      {
        $id: id("objects/Twin.schema.json"),
        type: "object",
        properties: { object_type: { const: "STAKEHOLDER" } },
        additionalProperties: false,
      },
    ];
    expect(extension([thing({ name: { type: "string" } })], core)).toEqual([]);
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
    schemas = await readSchemas();
  });

  it("follows the composition rules in DesignPatterns.md", () => {
    expect(checkSchemaConventions(schemas)).toEqual([]);
  });

  // --experimental none and unstable build a narrower set: each dispatcher
  // becomes one of its versions, and schemas flagged out of that set are
  // dropped, with the references to them. What is left must still be a set of
  // approved schemas. It is not when a schema that stays depends on one that
  // goes: its property is left empty, or the build stops.
  it.each(EXPERIMENTAL_MODES)(
    "follows them when built with --experimental %s",
    (mode) => {
      expect(
        checkSchemaConventions(
          applyExperimentalMode(structuredClone(schemas), mode)
        )
      ).toEqual([]);
    }
  );

  // Each of these is one stability flag on a real schema. Every schema still
  // follows the patterns, and --experimental none can no longer be built.
  it.each([
    ["an enum a stable object holds", "enums/StakeholderType.schema.json"],
    [
      "a primitive a stable object inherits from",
      "primitives/objects/transactions/transfer/Transfer.schema.json",
    ],
  ])("cannot flag %s as alpha", (_, path) => {
    const changed = structuredClone(schemas) as Schema[];
    changed.find((schema) => schema.$id === id(path))!["x-ocf-stability"] =
      "alpha";
    expect(checkSchemaConventions(changed as RawSchemaJson[])).toEqual([]);
    const built = () =>
      checkSchemaConventions(
        applyExperimentalMode(changed as RawSchemaJson[], "none")
      );
    let found: string[];
    try {
      found = built();
    } catch (error) {
      found = [String(error)];
    }
    expect(found).not.toEqual([]);
  });

  // A rename wrapper carries no stability of its own, so it leaves with the
  // object it wraps.
  it("can flag an object a rename wrapper wraps as alpha", () => {
    const acceptance = "objects/transactions/acceptance";
    const changed = structuredClone(schemas) as Schema[];
    changed.find(
      (schema) =>
        schema.$id ===
        id(`${acceptance}/EquityCompensationAcceptance.schema.json`)
    )!["x-ocf-stability"] = "alpha";
    const built = applyExperimentalMode(changed as RawSchemaJson[], "none");

    expect(checkSchemaConventions(built)).toEqual([]);
    expect(built.map((schema) => schema.$id)).not.toContain(
      id(`${acceptance}/PlanSecurityAcceptance.schema.json`)
    );
  });

  // The documentation generator and the validator read every file under
  // /schema, so a file with another ending would be published unchecked.
  it("holds nothing but schema files, each with its path as its $id", async () => {
    const files: string[] = [];
    for (const entry of await readdir("schema", {
      recursive: true,
      withFileTypes: true,
    }))
      if (entry.isFile())
        files.push(
          join(entry.parentPath, entry.name).split(sep).slice(1).join("/")
        );
    expect(files.filter((file) => !file.endsWith(".schema.json"))).toEqual([]);
    for (const file of files) {
      const schema = JSON.parse(
        (await readFile(join("schema", file))).toString()
      );
      expect(schema.$id).toBe(id(file));
    }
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
