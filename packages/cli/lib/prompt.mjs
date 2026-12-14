import { randomUUID } from "node:crypto";
import { createInterface } from "node:readline";

// A description, shortened, as a hint above a question.
function hint(schema) {
  const text = schema.description?.replace(/\s+/g, " ").trim();
  if (!text || text.length <= 160) return text;
  return text.slice(0, text.lastIndexOf(" ", 159)) + " …";
}
// How a choice among schemas is named: by the `type` that tells the flavors
// apart, or by its stability and description when it is a version.
function label(schema, index) {
  const type = schema.properties?.type?.const;
  if (type !== undefined) return type;
  if (schema.type === "null") return "null (leave it empty)";
  const stability = schema["x-ocf-stability"];
  return (
    [stability && "[" + stability + "]", hint(schema)]
      .filter(Boolean)
      .join(" ") || "option " + (index + 1)
  );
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
    if (answer && Number.isInteger(number) && number >= minimum) return number;
    ask.say("Enter a whole number, at least " + minimum + ".");
  }
}

async function scalar(ask, at, schema, name) {
  const format =
    schema.format === "date"
      ? " (YYYY-MM-DD)"
      : schema.format === "date-time"
      ? " (date and time, ISO 8601)"
      : "";
  const generated = name === "id" && schema.type === "string";
  if (hint(schema)) ask.say("  " + hint(schema));
  for (;;) {
    const answer = await ask(
      at + format + (generated ? " (Enter for a new UUID)" : "") + ": "
    );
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

// Builds a value for a dereferenced schema (`ocf describe`) from answers. It
// asks for each required property, then offers the optional ones. A choice
// among schemas, such as a conversion trigger, is made by number. Rules on an
// object are not asked about: the record is validated once it is complete.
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
  if (schema.type !== "object")
    return scalar(ask, at, schema, at.split("/").pop());
  const properties = schema.properties ?? {};
  const required = new Set(schema.required ?? []);
  const record = { ...given };
  for (const [name, property] of Object.entries(properties))
    if (!(name in record) && (required.has(name) || "const" in property))
      record[name] = await fill(property, ask, at + "/" + name);
  for (;;) {
    const optional = Object.keys(properties).filter(
      (name) => !(name in record)
    );
    if (!optional.length) return record;
    const name = await ask(
      (at || "/") +
        " add an optional field (" +
        optional.join(", ") +
        "), or Enter to finish: "
    );
    if (!name) return record;
    if (optional.includes(name))
      record[name] = await fill(properties[name], ask, at + "/" + name);
    else ask.say("Not one of the fields listed: " + name);
  }
}

// The smallest value the schema accepts, as a skeleton to fill in: each
// required property and each `const`, the first shape where several are
// allowed, and the fewest items an array needs. A value to supply is a
// placeholder in angle brackets, such as "<date>". An `id` is a new UUID.
export function skeleton(schema, name) {
  if ("const" in schema) return schema.const;
  if (schema.type === "null") return null;
  const choices = schema.oneOf ?? schema.anyOf;
  if (choices && schema.type !== "object") return skeleton(choices[0], name);
  if (schema.enum) return "<" + schema.enum.join("|") + ">";
  if (schema.type === "array")
    return Array.from({ length: schema.minItems ?? 0 }, () =>
      skeleton(schema.items ?? {})
    );
  if (schema.type === "object") {
    // The first branch of a rule adds the fields it requires and the values
    // it fixes, so the skeleton meets the rule once it is filled in.
    const rule = choices?.[0] ?? {};
    const fixed = (key) => rule.properties?.[key] ?? {};
    const required = (schema.required ?? []).concat(rule.required ?? []);
    return Object.fromEntries(
      Object.entries(schema.properties ?? {})
        .filter(
          ([key, value]) =>
            required.includes(key) || "const" in value || "const" in fixed(key)
        )
        .map(([key, value]) => [
          key,
          skeleton({ ...value, ...fixed(key) }, key),
        ])
    );
  }
  if (name === "id" && schema.type === "string") return randomUUID();
  const kind = [schema.format ?? schema.type, schema.pattern];
  return "<" + kind.filter(Boolean).join(" matching ") + ">";
}

// Builds a value for the schema from answers on stdin, one a line. Questions
// go to stderr, so stdout carries only the result. Input that ends before the
// value is complete is an error.
export async function prompted(schema, at, given) {
  const { stdin: input, stderr: output } = process;
  const terminal = Boolean(input.isTTY);
  const reader = createInterface({ input, output, terminal });
  const lines = reader[Symbol.asyncIterator]();
  const ask = async (question) => {
    output.write(question);
    const { value, done } = await lines.next();
    if (done) throw new Error("Input ended at: " + question.trim());
    return value.trim();
  };
  ask.say = (text) => output.write(text + "\n");
  try {
    return await fill(schema, ask, at, given);
  } finally {
    reader.close();
  }
}
