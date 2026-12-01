import { main_schema_base, rebaseRefs } from "./RefRebase";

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
