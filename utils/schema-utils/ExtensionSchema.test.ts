import { beforeAll, describe, expect, it } from "@jest/globals";

import { readExtensionSchema } from "./ExtensionSchema.js";
import { readSchemas } from "./Loaders.js";
import { main_schema_base } from "./RefRebase.js";
import { buildSchemaRegistry, type SchemaRegistry } from "./SchemaComposer.js";

type Schema = any;

const ref = (name: string) => ({ $ref: "#/definitions/" + name });
const record = (type?: string): Schema => ({
  type: "object",
  properties: { object_type: { const: type }, id: { type: "string" } },
  required: ["object_type", "id"],
  additionalProperties: false,
});
const dispatcher = (...versions: Schema[]) => ({
  "x-ocf-version-dispatcher": true,
  anyOf: versions,
});
// A reference narrowed to one object type, as OCIP-0001 writes it.
const narrowed = (reference: Schema, type: string) => ({
  allOf: [
    reference,
    {
      type: "object",
      properties: { object_type: { const: type } },
      required: ["object_type"],
    },
  ],
});

// The schemas of /schema: an extension is read against a core release.
let core: SchemaRegistry;
beforeAll(async () => {
  core = buildSchemaRegistry(await readSchemas());
});
const read = (schema: unknown) => readExtensionSchema(schema, core);
// Reading never throws: whatever the schema holds is reported.
const rejects = (schema: unknown, message: RegExp) =>
  expect(read(schema).violations.join("\n")).toMatch(message);

describe("readExtensionSchema", () => {
  it("the reader finds names, renames, locations and narrowed references", () => {
    const OBJECT_REFERENCE = {
      $ref: main_schema_base + "types/ObjectReference.schema.json",
    };
    const found = read({
      type: "object",
      properties: {
        holds: { type: "array", items: ref("Hold") },
        notes: { type: "array", items: ref("Note") },
        stakeholders: { type: "array", items: OBJECT_REFERENCE },
        tags: { type: "array", items: { type: "string" } },
      },
      additionalProperties: false,
      definitions: {
        Hold: dispatcher(ref("HoldV1"), ref("HoldV2")),
        HoldV1: {
          ...record(),
          properties: {
            ...record().properties,
            object_type: { enum: ["TX_HOLD", "TX_OLD_HOLD"] },
          },
        },
        HoldV2: {
          ...record(),
          properties: {
            ...record().properties,
            object_type: { enum: ["TX_HOLD", "TX_OLD_HOLD"] },
            security: narrowed(OBJECT_REFERENCE, "TX_STOCK_ISSUANCE"),
          },
        },
        OldHold: {
          allOf: [ref("Hold")],
          properties: { object_type: { const: "TX_OLD_HOLD" } },
        },
        Note: {
          type: "object",
          properties: {
            id: { type: "string" },
            about: narrowed(OBJECT_REFERENCE, "TX_HOLD"),
          },
          required: ["id"],
          additionalProperties: false,
        },
      },
    });
    expect(found.violations).toEqual([]);
    expect([...found.names].sort()).toEqual(["TX_HOLD", "TX_OLD_HOLD"]);
    expect([...found.aliases]).toEqual([
      ["TX_HOLD", "TX_HOLD"],
      ["TX_OLD_HOLD", "TX_HOLD"],
    ]);
    expect(
      found.locations.map(({ field, types, uri }) => [
        field,
        [...types].sort().join(),
        uri.split("#")[1],
      ])
    ).toEqual([["holds", "TX_HOLD,TX_OLD_HOLD", "/definitions/Hold"]]);
    expect([...found.namedReferences].sort()).toEqual([
      "TX_HOLD",
      "TX_STOCK_ISSUANCE",
    ]);
  });

  it("a payload schema is an object schema, or a dispatcher over one of its records", () => {
    rejects([], /a schema is an object/);
    rejects(
      { type: "string", enum: ["A"] },
      /a payload schema is an object schema, or a version dispatcher/
    );
    // A core record belongs in a core file.
    rejects(
      dispatcher({
        $ref: main_schema_base + "objects/Stakeholder.schema.json",
      }),
      /versions one record/
    );
    // A dispatcher lists a record's versions, not another dispatcher.
    rejects(
      {
        type: "object",
        properties: { holds: { type: "array", items: ref("Outer") } },
        additionalProperties: false,
        definitions: {
          Outer: dispatcher(ref("Inner")),
          Inner: dispatcher(ref("Hold")),
          Hold: record("TX_HOLD"),
        },
      },
      /#\/definitions\/Outer\/anyOf\/0: .*#\/definitions\/Inner is not a record; a version is an object schema/
    );
  });

  it("the reader rejects what it would otherwise misread", () => {
    const payload = (items: Schema, definitions?: Schema) => ({
      type: "object",
      properties: { holds: { type: "array", items } },
      additionalProperties: false,
      definitions,
    });
    const hold = record("TX_HOLD");

    // A versioned payload record cannot hold arrays of records: nothing reads
    // an array from inside a version.
    const version = record("TX_ROOT");
    version.properties.holds = { type: "array", items: ref("Hold") };
    rejects(
      {
        ...dispatcher(ref("V1")),
        definitions: { V1: version, Hold: hold },
      },
      /versions one record; declare arrays of records in the payload's own properties/
    );
    // Nor can the version of a record in an array.
    rejects(
      payload(ref("Outer"), {
        Outer: dispatcher(ref("OuterV1")),
        OuterV1: {
          ...record("TX_OUTER"),
          properties: {
            ...record("TX_OUTER").properties,
            children: { type: "array", items: ref("Hold") },
          },
        },
        Hold: hold,
      }),
      /#\/definitions\/Outer: .*a version holds no arrays of records/
    );
    // A core version comes and goes, and a release can leave it out. Its
    // dispatcher's $id is the one that stays.
    rejects(
      payload(
        { $ref: main_schema_base + "types/Date.schema.json" },
        {
          Hold: {
            ...hold,
            properties: {
              ...hold.properties,
              terms: {
                $ref:
                  main_schema_base +
                  "objects/versions/VestingTerms.v1.schema.json",
              },
            },
          },
        }
      ),
      /#\/definitions\/Hold\/properties\/terms: .*VestingTerms\.v1\.schema\.json is a version of .*objects\/VestingTerms\.schema\.json; reference the dispatcher/
    );
    // A core object is pointed to, never held.
    rejects(
      payload({ $ref: main_schema_base + "objects/Stakeholder.schema.json" }),
      /#\/properties\/holds\/items: .*objects\/Stakeholder\.schema\.json is a core object schema; .*ObjectReference/
    );
    // No schema of the bundle refers back to itself.
    rejects(
      payload(ref("Hold"), {
        Hold: {
          ...hold,
          properties: { ...hold.properties, parent: ref("Hold") },
        },
      }),
      /#\/definitions\/Hold: refers back to itself/
    );
    // A name that a JSON pointer or a URL would spell differently could send
    // the reader and the validator to different definitions.
    for (const name of ["%48old", "100%", "a/b", "a~b", "a b", "a#b"])
      rejects(
        payload(ref("Hold"), { Hold: hold, [name]: record("TX_OTHER") }),
        /#\/definitions\/.*: a definition's name uses only/
      );
    // A primitive is open, so it would let any row through.
    rejects(
      payload(
        { $ref: main_schema_base + "primitives/objects/Object.schema.json" },
        {}
      ),
      /#\/properties\/holds\/items: .*is a primitive/
    );
    // A record with an object_id would be read as a reference to its own type.
    const referring = record("TX_HOLD");
    referring.properties.object_id = { type: "string" };
    rejects(
      payload(ref("Hold"), { Hold: referring }),
      /#\/definitions\/Hold\/properties\/object_id: .*ObjectReference/
    );

    // Malformed schemas are reported as violations.
    rejects(
      { ...payload(ref("Hold"), { Hold: hold }), $id: "http://" },
      /\$id/
    );
    rejects(
      { ...payload(ref("Hold"), { Hold: hold }), $id: { toString: 2 } },
      /\$id/
    );
    rejects(
      {
        ...payload(ref("Hold"), { Hold: hold }),
        $id: "https://example.test/schema.json#v1",
      },
      /\$id: .*fragment/
    );
    // A relative $id names nothing without the URL it is beside.
    rejects(
      { ...payload(ref("Hold"), { Hold: hold }), $id: "schema.json" },
      /#\/\$id: an \$id is a URL without a fragment/
    );
    const named = read({
      ...payload(ref("Hold"), { Hold: hold }),
      $id: "https://example.test/schema.json#",
    });
    expect(named.violations).toEqual([]);
    expect(named.root).toBe("https://example.test/schema.json");
    expect(named.locations[0].uri).toBe(
      "https://example.test/schema.json#/definitions/Hold"
    );
    rejects(
      payload({ oneOf: 5 }, { Hold: hold }),
      /#\/properties\/holds\/items/
    );
    rejects(
      payload({ anyOf: {} }, { Hold: hold }),
      /#\/properties\/holds\/items/
    );
    rejects(
      payload(ref("Hold"), {
        Hold: hold,
        Code: { type: "string", pattern: "(" },
      }),
      /#\/definitions\/Code\/pattern: .*regular expression/
    );
  });

  it("holds a record to a type it declares, and to a string id it requires", () => {
    const payload = (Hold: Schema, definitions: Schema = {}) => ({
      type: "object",
      properties: { holds: { type: "array", items: ref("Hold") } },
      additionalProperties: false,
      definitions: { Hold, ...definitions },
    });
    const changed = (change: (hold: Schema) => void) => {
      const hold = record("TX_HOLD");
      change(hold);
      return hold;
    };
    // The type is declared on the record itself, with a const.
    for (const object_type of [
      { type: "string" },
      { $ref: main_schema_base + "enums/ObjectType.schema.json" },
    ])
      rejects(
        payload(changed((hold) => (hold.properties.object_type = object_type))),
        /#\/definitions\/Hold\/properties\/object_type: declare a record's object_type with a string const/
      );
    // References point to an id, so a record has one, and it is a string.
    for (const change of [
      (hold: Schema) => (hold.required = ["object_type"]),
      (hold: Schema) => (hold.required = ["id"]),
      (hold: Schema) => (hold.properties.id = { type: "integer" }),
      (hold: Schema) => delete hold.properties.id,
      (hold: Schema) => (hold.properties.id = ref("Kind")),
    ])
      rejects(
        payload(changed(change), { Kind: { type: "string", enum: ["A"] } }),
        /#\/definitions\/Hold: a record declares a string id, and requires id and object_type/
      );
    // An id may reference a string type, as any property may.
    expect(
      read(
        payload(
          changed((hold) => (hold.properties.id = ref("HoldId"))),
          { HoldId: { type: "string", pattern: "^h" } }
        )
      ).violations
    ).toEqual([]);
    // A record built on OCF's Object inherits its id and what it requires.
    const inherited = read(
      payload({
        type: "object",
        allOf: [
          { $ref: main_schema_base + "primitives/objects/Object.schema.json" },
        ],
        properties: {
          id: {},
          comments: {},
          object_type: { const: "TX_HOLD" },
        },
        additionalProperties: false,
      })
    );
    expect(inherited.violations).toEqual([]);
    expect([...inherited.names]).toEqual(["TX_HOLD"]);
  });

  // A registry's schema is any JSON at all, however large.
  it("reads a schema with more references than a call takes arguments", () => {
    const properties: Schema = {};
    for (let i = 0; i < 200_000; i++) properties[`p${i}`] = ref("Kind");
    const found = read({
      type: "object",
      properties,
      additionalProperties: false,
      definitions: { Kind: { type: "string", enum: ["A"] } },
    });
    expect(found.violations).toEqual([]);
  });

  it("refuses a schema nested deeper than a call stack, and follows a chain that long", () => {
    let rule: Schema = { required: ["id"] };
    for (let i = 0; i < 10_000; i++) rule = { anyOf: [rule] };
    rejects({ ...record("A"), anyOf: [rule] }, /too deep to check/);
    // What a record inherits from is followed without recursing. (The links
    // are string types, which the checker is quick to pass over.)
    const definitions: Schema = { K0: { type: "string" } };
    for (let i = 1; i < 3000; i++)
      definitions["K" + i] = { type: "string", allOf: [ref("K" + (i - 1))] };
    const chained = { ...record("A"), allOf: [ref("K2999")], definitions };
    rejects(chained, /K2999 is not a primitive/);
  });

  // Graduation lets a profile share a core name, from one OCF release on. The
  // registry entry and the package say whether it may, so the caller decides.
  it("lists a name the core schemas declare too, for the caller to judge", () => {
    const found = read({
      type: "object",
      properties: { holds: { type: "array", items: ref("Hold") } },
      additionalProperties: false,
      definitions: { Hold: record("STAKEHOLDER") },
    });
    expect(found.violations).toEqual([]);
    expect([...found.names]).toEqual(["STAKEHOLDER"]);
  });

  // The profile schema of OCIP-0001's worked example, with its reasons as an
  // enum schema of their own.
  it("the OCIP-0001 worked example declares no record type and names its target", () => {
    const example: Schema = {
      $schema: "http://json-schema.org/draft-07/schema",
      $id: "https://opencaptablecoalition.com/profiles/ocf.transfer-reason/1.0.0/schema.json",
      title: "OCF Transfer Reason Profile 1.0.0",
      type: "object",
      properties: {
        transfer_reasons: { type: "array", items: ref("TransferReason") },
      },
      required: ["transfer_reasons"],
      additionalProperties: false,
      definitions: {
        TransferReason: {
          type: "object",
          properties: {
            id: { type: "string" },
            target: narrowed(
              { $ref: main_schema_base + "types/ObjectReference.schema.json" },
              "TX_STOCK_TRANSFER"
            ),
            reason: ref("Reason"),
            reason_text: { type: "string" },
          },
          required: ["id", "target", "reason"],
          additionalProperties: false,
        },
        Reason: {
          type: "string",
          enum: [
            "SALE",
            "GIFT",
            "ESTATE",
            "ESCHEAT",
            "NOMINEE_TRANSFER",
            "OTHER",
          ],
        },
      },
    };
    const found = read(example);
    expect(found.violations).toEqual([]);
    expect([...found.names]).toEqual([]);
    expect(found.locations).toEqual([]);
    expect([...found.namedReferences]).toEqual(["TX_STOCK_TRANSFER"]);

    // As OCIP-0001 prints it, the reasons are listed inside the property.
    example.definitions.TransferReason.properties.reason = {
      type: "string",
      enum: example.definitions.Reason.enum,
    };
    rejects(
      example,
      /#\/definitions\/TransferReason\/properties\/reason\/enum: .*enum schema of its own/
    );
  });
});
