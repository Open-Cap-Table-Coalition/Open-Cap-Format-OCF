import { patternText } from "../../../schema-utils/PatternText.js";

/**
 * Words for what a schema enforces that its type and property names do not
 * show: bounds, defaults and rules.
 */
type Json = Record<string, any>;

const CHOICES = [
  ["oneOf", "Exactly one of"],
  ["anyOf", "At least one of"],
] as const;

const literal = (value: unknown): string =>
  typeof value === "string" ? value : JSON.stringify(value);

const names = (list: string[]): string =>
  list.map((name) => `\`${name}\``).join(" and ");

const items = (count: number): string => `${count} item${count > 1 ? "s" : ""}`;

/**
 * The limits and default of a property or a string type, in italics, or an
 * empty string. `shown` names the keywords the caller already states.
 */
export function constraintNotes(json: Json, shown: string[] = []): string {
  const has = (key: string) => json[key] !== undefined && !shown.includes(key);
  const notes: string[] = [];
  if (has("format")) notes.push(`format: \`${json.format}\``);
  if (has("pattern")) notes.push(`pattern: \`${patternText(json.pattern)}\``);
  if (has("minLength") && json.minLength === json.maxLength) {
    notes.push(`length: ${json.minLength}`);
  } else {
    if (has("minLength")) notes.push(`minimum length: ${json.minLength}`);
    if (has("maxLength")) notes.push(`maximum length: ${json.maxLength}`);
  }
  if (has("minimum")) notes.push(`minimum: ${json.minimum}`);
  if (has("maximum")) notes.push(`maximum: ${json.maximum}`);
  if (has("minItems")) notes.push(`at least ${items(json.minItems)}`);
  if (has("maxItems")) notes.push(`at most ${items(json.maxItems)}`);
  if (json.uniqueItems && has("uniqueItems")) notes.push("items are unique");
  if (has("default")) notes.push(`default: \`${literal(json.default)}\``);
  if (!notes.length) return "";
  const text = notes.join("; ");
  return `_${text.charAt(0).toUpperCase()}${text.slice(1)}_`;
}

// One branch of a rule. The approved patterns give it only these keywords.
function branch(rule: Json): string {
  const parts = Object.entries<Json>(rule.properties ?? {}).map(
    ([name, property]) => `\`${name}\` is \`${literal(property.const)}\``
  );
  const required: string[] = rule.required ?? [];
  if (required.length) {
    parts.push(
      `${names(required)} ${required.length > 1 ? "are" : "is"} present`
    );
  }
  const forbidden: string[] = rule.not?.required ?? [];
  if (forbidden.length === 1) parts.push(`${names(forbidden)} is absent`);
  if (forbidden.length > 1) {
    const all = forbidden.length === 2 ? "both" : "all";
    parts.push(`${names(forbidden)} are not ${all} present`);
  }
  for (const [key, label] of CHOICES) {
    if (rule[key]) {
      parts.push(`${label.toLowerCase()}: ${rule[key].map(branch).join("; ")}`);
    }
  }
  return parts.join(" and ");
}

/** The root rules and property dependencies of a schema, or an empty string. */
export function ruleNotes(json: Json): string {
  const lines: string[] = [];
  for (const [key, label] of CHOICES) {
    if (!json[key]) continue;
    lines.push(`- ${label}:`);
    for (const one of json[key]) lines.push(`    - ${branch(one)}`);
  }
  for (const [name, needed] of Object.entries<string[]>(
    json.dependencies ?? {}
  )) {
    lines.push(`- \`${name}\` requires ${names(needed)}`);
  }
  return lines.length ? `**Rules:**\n\n${lines.join("\n")}` : "";
}
