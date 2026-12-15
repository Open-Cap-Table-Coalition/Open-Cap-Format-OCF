import { main_schema_base } from "./RefRebase.js";
import {
  composeSchema,
  objectTypeValues,
  type RawSchemaJson,
  type SchemaRegistry,
} from "./SchemaComposer.js";

// Materialize a normal draft-07 event so a consumer needs only the published
// schemas. Only field definitions carry over. The full object's required list and
// cross-field rules would reject a patch that omits unchanged fields.
export function modification(
  registry: SchemaRegistry,
  name: string,
  fields: string[]
): RawSchemaJson {
  const id = (path: string) => main_schema_base + path + ".schema.json";
  const raw = registry[id("objects/" + name)];
  if (!raw || raw.type !== "object")
    throw new Error(`Expected an object schema for ${name}`);
  const target = composeSchema(raw, registry);
  const [kind, alias] = objectTypeValues(target.properties.object_type);
  if (!kind || alias) throw new Error(`Expected one object_type for ${name}`);

  const key = kind.toLowerCase() + "_id";
  const base = "primitives/objects/";
  const transaction = id(base + "transactions/" + name + "Transaction");
  const allOf = [
    { $ref: id(base + "Object") },
    { $ref: id(base + "transactions/Transaction") },
  ];
  if (registry[transaction]) allOf.push({ $ref: transaction });
  const properties: Record<string, unknown> = {
    object_type: { const: `CE_${kind}_ATTRIBUTE` },
    id: {},
    comments: {},
    date: {},
    [key]: registry[transaction]
      ? {}
      : { type: "string", description: `Identifier of the ${name}.` },
    is_initial: {
      description:
        "Set to true on the first event to supply all original values.",
      type: "boolean",
      default: false,
    },
  };
  if (!fields.length) throw new Error(`No attributes selected for ${name}`);
  for (const field of fields) {
    if (
      Object.hasOwn(properties, field) ||
      !Object.hasOwn(target.properties, field)
    )
      throw new Error(
        `Unknown, reserved or repeated attribute: ${name}.${field}`
      );
    properties[field] = target.properties[field];
  }

  const required = registry[transaction] ? [] : [key];
  if (fields.length === 1) required.push(fields[0]);
  const label = name.replace(/([a-z])([A-Z])/g, "$1 $2");
  const event: RawSchemaJson = {
    $schema: target.$schema,
    $id: id(`objects/transactions/change_event/${name}AttributeChangeEvent`),
    title: `Object - ${label} Attribute Change Event`,
    description: `Records the initial ${name} attributes or just the values that changed on this date.`,
    type: "object",
    allOf,
    properties,
    additionalProperties: false,
  };
  if (required.length) event.required = required;
  if (fields.length > 1)
    event.anyOf = [
      { required: fields },
      {
        properties: { is_initial: { const: false } },
        anyOf: fields.map((field) => ({ required: [field] })),
      },
    ];
  return event;
}
