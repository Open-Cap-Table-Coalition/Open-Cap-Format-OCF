import { beforeAll, describe, expect, it } from "@jest/globals";
import { readdir, readFile } from "node:fs/promises";
import { join, sep } from "node:path";

import { getSchemaFilepaths } from "./Loaders.js";
import { main_schema_base } from "./RefRebase.js";
import {
  applyExperimentalMode,
  EXPERIMENTAL_MODES,
  type RawSchemaJson,
} from "./SchemaComposer.js";
import { checkSchemaConventions } from "./SchemaConventions.js";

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
      "an object a rename wrapper wraps",
      "objects/transactions/acceptance/EquityCompensationAcceptance.schema.json",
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

  // The validator finds each file's schema in a table kept by hand.
  it("lists every file type in UriLookupForFileType.json", async () => {
    const lookup = JSON.parse(
      (
        await readFile("utils/schema-utils/UriLookupForFileType.json")
      ).toString()
    ) as Record<string, string>;
    const declared = Object.fromEntries(
      (schemas as Schema[])
        .filter((schema) => schema.properties?.file_type?.const)
        .map((schema) => [schema.properties.file_type.const, schema.$id])
    );
    expect(lookup).toEqual(declared);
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
