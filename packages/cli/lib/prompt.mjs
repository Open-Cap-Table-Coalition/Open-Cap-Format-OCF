import { randomUUID } from "node:crypto";
import { createInterface } from "node:readline";
import { ocfAjv } from "../build/OcfValidator.js";
import { stabilityOf } from "../build/SchemaComposer.js";

function hint(schema) {
  const text = schema.description?.replace(/\s+/g, " ").trim();
  return text?.length > 160 ? text.slice(0, 159).trimEnd() + " …" : text;
}

function label(schema, index) {
  const type = schema.properties?.type?.const;
  if (type !== undefined) return type;
  if (schema.type === "null") return "null (leave it empty)";
  const stability = schema["x-ocf-stability"];
  const name = hint(schema) || "option " + (index + 1);
  return stability ? "[" + stability + "] " + name : name;
}

async function choose(ask, at, names) {
  ask.say(at + ":");
  names.forEach((name, i) => ask.say("  " + (i + 1) + ") " + name));
  for (;;) {
    const answer = await ask("Choose 1-" + names.length + ": ");
    const index = names.indexOf(answer);
    if (index >= 0) return index;
    const number = Number(answer);
    if (Number.isInteger(number) && number >= 1 && number <= names.length)
      return number - 1;
  }
}

async function count(ask, at, minimum) {
  for (;;) {
    const answer = await ask(at + " how many items? ");
    const number = Number(answer);
    if (answer && Number.isSafeInteger(number) && number >= minimum)
      return number;
    ask.say("Enter a whole number, at least " + minimum + ".");
  }
}

async function scalar(ask, at, schema) {
  const formats = { date: " (YYYY-MM-DD)", "date-time": " (ISO 8601)" };
  const generated = at.endsWith("/id") && schema.type === "string";
  const format = generated ? " (Enter for a new UUID)" : formats[schema.format];
  const description = hint(schema);
  if (description) ask.say("  " + description);
  for (;;) {
    const answer = await ask(at + (format ?? "") + ": ");
    if (generated && !answer) return randomUUID();
    if (schema.type === "boolean") {
      if (/^(y|yes|true)$/i.test(answer)) return true;
      if (/^(n|no|false)$/i.test(answer)) return false;
      ask.say("Answer yes or no.");
    } else if (schema.type === "integer" || schema.type === "number") {
      const number = Number(answer);
      if (answer && Number.isFinite(number)) return number;
      ask.say("Enter a number.");
    } else return answer;
  }
}

// In a dereferenced schema, a union on an object constrains its fields.
// A standalone union asks the user to choose a shape or record version.
async function fill(schema, ask, at = "", given = {}) {
  if ("const" in schema) return schema.const;
  if (schema.type === "null") return null;
  const choices = schema.oneOf ?? schema.anyOf;
  if (choices && schema.type !== "object") {
    const index = await choose(ask, at || "/", choices.map(label));
    return fill(choices[index], ask, at, given);
  }
  if (schema.enum) return schema.enum[await choose(ask, at, schema.enum)];
  if (schema.type === "array") {
    const items = [];
    const total = await count(ask, at, schema.minItems ?? 0);
    for (let i = 0; i < total; i++)
      items.push(await fill(schema.items ?? {}, ask, at + "/" + i));
    return items;
  }
  if (schema.type !== "object") return scalar(ask, at, schema);
  const properties = schema.properties ?? {};
  const record = Object.assign(Object.create(null), given);
  async function take(name) {
    if (name in record) return;
    record[name] = await fill(properties[name], ask, at + "/" + name);
    const dependencies = schema.dependencies?.[name];
    if (Array.isArray(dependencies))
      for (const key of dependencies) await take(key);
  }
  for (const [name, property] of Object.entries(properties))
    if (schema.required?.includes(name) || "const" in property)
      await take(name);
  // A discriminator can select a rule (OPTION needs exercise_price).
  // Where several remain, let the user choose which fields to supply.
  const rules = (choices ?? []).filter(({ properties = {} }) =>
    Object.entries(properties).every(
      ([key, rule]) => !("const" in rule) || record[key] === rule.const
    )
  );
  const missing = rules.map(({ required = [] }) =>
    required.filter((key) => !(key in record))
  );
  if (missing.length && missing.every((keys) => keys.length)) {
    const names = missing.map((keys) => keys.join(" + "));
    const index = names.length > 1 ? await choose(ask, at || "/", names) : 0;
    for (const key of missing[index]) await take(key);
  }
  const exclusive = new Set(schema.oneOf ? missing.flat() : []);
  for (;;) {
    const optional = Object.keys(properties).filter(
      (name) => !(name in record) && !exclusive.has(name)
    );
    if (!optional.length) return record;
    const fields = optional.join(", ");
    const name = await ask(
      `${at || "/"} add an optional field (${fields}), or Enter to finish: `
    );
    if (!name) return record;
    if (optional.includes(name)) await take(name);
    else ask.say("Not one of the fields listed: " + name);
  }
}

// The 1.2.0 schemas wrote the stock plan's deprecated flag as a string.
function deprecated(schema) {
  return (
    schema?.deprecated === true ||
    schema?.deprecated === "true" ||
    stabilityOf(schema) === "deprecated"
  );
}

// OCF rules require fields and narrow them with const. Collect a branch's
// fields before choosing it, including nested rules and dependencies.
function templateFields(schema, rule = schema) {
  const fields = new Map();
  function requireField(key, value = schema.properties[key]) {
    if (!fields.has(key) || "const" in value) fields.set(key, value);
  }
  for (const key of rule.required ?? []) requireField(key);
  for (const [key, value] of Object.entries(rule.properties ?? {}))
    if ("const" in value) requireField(key, value);

  // Both rules can apply to the same object (e.g. issuance in OCF 1.1.0).
  for (const choices of [rule.oneOf, rule.anyOf]) {
    if (!choices) continue;
    let selected;
    for (const branch of choices) {
      const candidate = templateFields(schema, branch);
      selected ??= candidate;
      if (
        ![...candidate.keys()].some((key) => deprecated(schema.properties[key]))
      ) {
        selected = candidate;
        break;
      }
    }
    for (const [key, value] of selected) requireField(key, value);
  }

  // Map iteration visits newly added dependencies once, even in cycles.
  for (const key of fields.keys()) {
    const dependencies = schema.dependencies?.[key];
    if (Array.isArray(dependencies))
      for (const dependency of dependencies) requireField(dependency);
  }
  return fields;
}

export function skeleton(schema) {
  let strings;
  function build(schema, name) {
    if ("const" in schema) return schema.const;
    if (schema.type === "null") return null;
    if (schema.type === "object") {
      const fields = templateFields(schema);
      return Object.fromEntries(
        Object.keys(schema.properties ?? {})
          .filter((key) => fields.has(key))
          .map((key) => [key, build(fields.get(key), key)])
      );
    }
    const choices = schema.oneOf ?? schema.anyOf;
    if (choices)
      return build(
        choices.find((choice) => !deprecated(choice)) ?? choices[0],
        name
      );
    if (schema.enum) return "<" + schema.enum.join("|") + ">";
    if (schema.type === "array")
      return Array.from({ length: schema.minItems ?? 0 }, () =>
        build(schema.items ?? {})
      );
    if (name === "id" && schema.type === "string") return randomUUID();
    const kind = [schema.format ?? schema.type, schema.pattern]
      .filter(Boolean)
      .join(" matching ");
    const hint = "<" + kind + ">";
    // An ordinary string can pass validation unchanged. Use a different
    // JSON type unless the schema already rejects the hint.
    if (schema.type === "string") {
      if (!schema.format && !schema.pattern) return { $fill: kind };
      strings ??= ocfAjv([]);
      if (strings.validate(schema, hint)) return { $fill: kind };
    }
    return hint;
  }
  return build(schema);
}

// Use one iterator for both piped and terminal input. Keep stdout for JSON.
export async function prompted(schemas, type) {
  const schema = schemas.describe(type);
  const { stdin: input, stderr: output } = process;
  const reader = createInterface({ input, output, terminal: !!input.isTTY });
  const lines = reader[Symbol.asyncIterator]();
  const ask = async (question) => {
    output.write(question);
    const { value, done } = await lines.next();
    if (done) throw new Error("Input ended at: " + question.trim());
    return value.trim();
  };
  ask.say = (text) => output.write(text + "\n");
  try {
    const data = await fill(schema, ask, "", { object_type: type });
    schemas.validate(data, type);
    return data;
  } finally {
    reader.close();
  }
}
