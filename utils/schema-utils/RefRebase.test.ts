import { main_schema_base, rebaseRefs, rebaseToMain } from "./RefRebase";

const hosted = "https://schema.opencaptablecoalition.com/v/1.2.0/";

describe("rebaseRefs", () => {
  it("points main-branch core $refs at the given base, at any depth", () => {
    const schema = {
      properties: {
        date: { $ref: main_schema_base + "types/Date.schema.json" },
        items: {
          oneOf: [{ $ref: main_schema_base + "objects/Issuer.schema.json" }],
        },
      },
    };
    expect(rebaseRefs(schema, hosted)).toEqual({
      properties: {
        date: { $ref: hosted + "types/Date.schema.json" },
        items: { oneOf: [{ $ref: hosted + "objects/Issuer.schema.json" }] },
      },
    });
  });

  it("leaves other $refs and other strings alone", () => {
    const schema = {
      $id: main_schema_base + "types/Date.schema.json",
      description: `See "$ref":"${main_schema_base}types/Date.schema.json"`,
      properties: {
        local: { $ref: "#/$defs/local" },
        other: { $ref: "https://example.test/schema/Other.schema.json" },
      },
    };
    expect(rebaseRefs(schema, hosted)).toEqual(schema);
  });

  it("returns a copy and does not change its input", () => {
    const schema = { $ref: main_schema_base + "types/Date.schema.json" };
    const rebased = rebaseRefs(schema, hosted);
    expect(rebased).not.toBe(schema);
    expect(schema.$ref).toBe(main_schema_base + "types/Date.schema.json");
  });

  it("is the identity when the base is the main branch", () => {
    const schema = { $ref: main_schema_base + "types/Date.schema.json" };
    expect(rebaseRefs(schema, main_schema_base)).toEqual(schema);
  });
});

describe("rebaseToMain", () => {
  const onMain = {
    $id: main_schema_base + "objects/Issuer.schema.json",
    description: `Not "$ref":"${hosted}types/Date.schema.json"`,
    properties: {
      date: { $ref: main_schema_base + "types/Date.schema.json" },
      other: { $ref: "https://example.test/schema/Other.schema.json" },
    },
  };

  it("undoes the renaming of a release, in the $id and in every $ref", () => {
    const released = {
      ...rebaseRefs(onMain, hosted),
      $id: hosted + "objects/Issuer.schema.json",
    };
    expect(released.properties.date.$ref).toBe(
      hosted + "types/Date.schema.json"
    );
    expect(rebaseToMain(released)).toEqual(onMain);
  });

  it("keeps a folder named schema in the path of a release", () => {
    const released = { $id: hosted + "types/schema/Thing.schema.json" };
    expect(rebaseToMain(released)).toEqual({
      $id: main_schema_base + "types/schema/Thing.schema.json",
    });
  });

  it("returns a schema named for main, or for neither, as it is", () => {
    expect(rebaseToMain(onMain)).toBe(onMain);
    const other = { $id: "test://A", $ref: hosted + "types/Date.schema.json" };
    expect(rebaseToMain(other)).toBe(other);
    expect(rebaseToMain(null as unknown as { $id?: unknown })).toBe(null);
  });
});
