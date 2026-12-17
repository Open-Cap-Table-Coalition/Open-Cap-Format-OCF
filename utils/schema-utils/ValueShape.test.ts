import { describe, expect, it } from "@jest/globals";

import { valueShape } from "./ValueShape.js";

describe("valueShape", () => {
  const ref = { $ref: "test://A" };

  it.each([
    [ref, { kind: "ref", ref: "test://A" }],
    [{ const: "A" }, { kind: "literals", values: ["A"] }],
    [{ enum: ["A", "B"] }, { kind: "literals", values: ["A", "B"] }],
    [{ oneOf: [ref] }, { kind: "union", members: [ref] }],
    [{ anyOf: [ref] }, { kind: "union", members: [ref] }],
    [{ allOf: [ref] }, { kind: "intersection", members: [ref] }],
    [
      { type: ["string", "null"] },
      { kind: "types", types: ["string", "null"] },
    ],
    [
      { type: "array", items: ref },
      { kind: "array", items: ref },
    ],
    [{ type: "array" }, { kind: "array", items: undefined }],
    [{ type: "object" }, { kind: "object" }],
    [{ properties: {} }, { kind: "object" }],
    [{ type: "integer" }, { kind: "scalar", type: "integer" }],
    [{ description: "Says nothing of its type" }, { kind: "unknown" }],
    [null, { kind: "unknown" }],
    ["string", { kind: "unknown" }],
  ])("reads %j", (value, shape) => {
    expect(valueShape(value)).toEqual(shape);
  });

  // The order both generators read a value in: a $ref before anything beside
  // it, a const or enum before a type, and a oneOf before an anyOf.
  it.each([
    [{ ...ref, description: "A", default: "B" }, "ref"],
    [{ const: "A", type: "string" }, "literals"],
    [{ enum: ["A"], type: "string" }, "literals"],
    [{ oneOf: [ref], type: "object" }, "union"],
    [{ allOf: [ref], type: "object" }, "intersection"],
  ])("reads %j as a %s", (value, kind) => {
    expect(valueShape(value).kind).toBe(kind);
  });

  it("takes the oneOf of a value that has an anyOf too", () => {
    expect(valueShape({ oneOf: [ref], anyOf: [] })).toEqual({
      kind: "union",
      members: [ref],
    });
  });
});
