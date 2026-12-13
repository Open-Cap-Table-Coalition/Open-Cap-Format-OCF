/**
 * What a value in a schema is: the schema of a property, of an array's items,
 * or of one member of a union. Each type generator reads a value here and
 * writes it in its own language, so both read the same schema the same way.
 */
export type ValueShape =
  /** A `$ref` to another schema. */
  | { kind: "ref"; ref: string }
  /** A `const`, or the values of an `enum`. */
  | { kind: "literals"; values: unknown[] }
  /** The members of a `oneOf` or an `anyOf`. */
  | { kind: "union"; members: unknown[] }
  /** The members of an `allOf`. */
  | { kind: "intersection"; members: unknown[] }
  /** A `type` that lists several JSON types. */
  | { kind: "types"; types: string[] }
  /** An array, with the schema of its items if it states one. */
  | { kind: "array"; items: unknown }
  /** An object written inline, with or without properties. */
  | { kind: "object" }
  /** One JSON type other than array and object. */
  | { kind: "scalar"; type: string }
  /** Not a schema, or one that says nothing about its type. */
  | { kind: "unknown" };

export function valueShape(value: any): ValueShape {
  if (value === null || typeof value !== "object") return { kind: "unknown" };
  if (typeof value.$ref === "string") return { kind: "ref", ref: value.$ref };
  if ("const" in value) return { kind: "literals", values: [value.const] };
  if (Array.isArray(value.enum))
    return { kind: "literals", values: value.enum };
  const members = [value.oneOf, value.anyOf].find(Array.isArray);
  if (members) return { kind: "union", members };
  if (Array.isArray(value.allOf))
    return { kind: "intersection", members: value.allOf };
  if (Array.isArray(value.type)) return { kind: "types", types: value.type };
  if (value.type === "array") return { kind: "array", items: value.items };
  if (value.type === "object" || value.properties) return { kind: "object" };
  return typeof value.type === "string"
    ? { kind: "scalar", type: value.type }
    : { kind: "unknown" };
}
