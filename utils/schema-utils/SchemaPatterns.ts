/**
 * The approved patterns for OCF schemas: which JSON Schema keywords a schema
 * may use, and where. docs/explainers/DesignPatterns.md ("Approved Patterns")
 * describes each pattern and when to use it.
 *
 * The list is closed. A schema is checked against what is approved, so
 * anything else is a violation without having to be anticipated here. A
 * schema that needs a new pattern needs a Technical Working Group decision,
 * an entry in PATTERNS, and a section in DesignPatterns.md.
 *
 * This file checks one schema at a time.
 */
import {
  STABILITY_KEYWORD,
  STABILITY_LEVELS,
  VERSION_DISPATCHER_KEYWORD,
} from "./SchemaComposer.js";

export type Node = { [key: string]: unknown };

/** Every approved pattern, with the title of its section in DesignPatterns.md. */
export const PATTERNS = {
  // What a whole schema is.
  object: "Object schema",
  enum: "Enum",
  "string-type": "String type",
  "version-dispatcher": "Version dispatcher",
  // What an object schema is composed with.
  inheritance: "Inheritance",
} as const;
export type Pattern = keyof typeof PATTERNS;
export type SchemaKind =
  | "object"
  | "enum"
  | "string-type"
  | "rename-wrapper"
  | "version-dispatcher";

export interface PatternOptions {
  /**
   * A primitive: it allows additional properties, so the schemas built from
   * it can add theirs. Every other object schema is closed.
   */
  open?: boolean;
}
export interface Violation {
  /** JSON pointer of the offending keyword within the schema. */
  at: string;
  message: string;
}
export interface PatternUse {
  pattern: Pattern;
  at: string;
  node: Node;
}
export interface PatternReport {
  violations: Violation[];
  /** Every place the schema uses a pattern, in document order. */
  uses: PatternUse[];
  /** Every `$ref` the schema holds, in document order. */
  refs: { at: string; ref: string }[];
  /**
   * The keywords of the patterns the schema uses, each as "<pattern>: <keyword>":
   * every one those patterns approve, and the ones this schema holds.
   */
  keywords: { approved: Set<string>; used: Set<string> };
}

export const isNode = (value: unknown): value is Node =>
  typeof value === "object" && value !== null && !Array.isArray(value);
export const isBareRef = (value: unknown): value is { $ref: string } =>
  isNode(value) &&
  typeof value.$ref === "string" &&
  Object.keys(value).length === 1;
export const isStringList = (value: unknown): value is string[] =>
  Array.isArray(value) && value.every((item) => typeof item === "string");
export const pointer = (...keys: (string | number)[]): string =>
  keys
    .map((key) => "/" + String(key).replace(/~/g, "~0").replace(/\//g, "~1"))
    .join("");

const isDistinctStrings = (value: unknown): value is string[] =>
  isStringList(value) &&
  value.length > 0 &&
  !value.includes("") &&
  new Set(value).size === value.length;
const isRefList = (value: unknown) =>
  Array.isArray(value) && value.length > 0 && value.every(isBareRef);

/** The fields that name a schema's type, and so identify its records. */
export const DISCRIMINATORS = ["object_type", "file_type"];
const DRAFT = "http://json-schema.org/draft-07/schema";
/** The values `format` may take. Both validators load them from ajv-formats. */
export const FORMATS = ["date", "date-time", "email"];
const CONDITIONALS = ["if", "then", "else"];
const PROPERTY_NAME = /^[a-z][a-z0-9_]*$/;
const KINDS =
  "an object schema (type object), an enum or a string type (type string), or a version dispatcher (anyOf of $refs)";

/**
 * Which kind of schema a node is, read from the keywords that set the kinds
 * apart: the dispatcher marker first, then `type`. A schema with neither is a
 * version dispatcher that lacks its marker when its root oneOf or anyOf lists
 * only $refs, and a rename wrapper when it has an allOf.
 */
export function schemaKind(node: unknown): SchemaKind | undefined {
  if (!isNode(node)) return undefined;
  if (VERSION_DISPATCHER_KEYWORD in node) return "version-dispatcher";
  if (node.type === "object") return "object";
  if (node.type === "string") return "enum" in node ? "enum" : "string-type";
  if ("type" in node) return undefined;
  if (isRefList(node.anyOf) || isRefList(node.oneOf))
    return "version-dispatcher";
  return "allOf" in node ? "rename-wrapper" : undefined;
}

/** The names a schema declares for a discriminator, from its const or enum. */
export function discriminatorNames(node: Node, field: string): string[] {
  const rule = isNode(node.properties) ? node.properties[field] : undefined;
  if (!isNode(rule)) return [];
  if (typeof rule.const === "string") return [rule.const];
  return isStringList(rule.enum) ? [...rule.enum] : [];
}

type Check = (value: unknown, at: string) => void;

export function checkSchemaPatterns(
  schema: unknown,
  options: PatternOptions = {}
): PatternReport {
  const violations: Violation[] = [];
  const uses: PatternUse[] = [];
  const refs: { at: string; ref: string }[] = [];
  const approved = new Set<string>();
  const used = new Set<string>();
  const report = (at: string, message: string) =>
    violations.push({ at, message });
  const use = (pattern: Pattern, at: string, node: Node) =>
    uses.push({ pattern, at, node });

  // ---- Keyword values ------------------------------------------------------

  const any: Check = () => undefined;
  const text: Check = (value, at) => {
    if (typeof value !== "string") report(at, "must be a string");
  };
  const oneOfThese =
    (allowed: readonly string[]): Check =>
    (value, at) => {
      if (typeof value !== "string" || !allowed.includes(value))
        report(at, `must be one of ${allowed.join(", ")}`);
    };
  const integerFrom =
    (least: number): Check =>
    (value, at) => {
      if (!Number.isInteger(value) || (value as number) < least)
        report(at, `must be an integer of ${least} or more`);
    };
  const regularExpression: Check = (value, at) => {
    try {
      if (typeof value !== "string") throw new Error();
      new RegExp(value, "u");
    } catch {
      report(at, "must be a regular expression that compiles");
    }
  };
  // A list of property names. A schema's rules and requirements can only
  // name the properties it lists: a closed schema accepts no others, so a
  // requirement on one could never be met.
  const names =
    (own: Node): Check =>
    (value, at) => {
      if (!isStringList(value) || new Set(value).size !== value.length)
        return report(at, "must be a list of distinct property names");
      value.forEach((name, i) => declared(own, name, at + pointer(i)));
    };
  const declared = (own: Node, name: string, at: string) => {
    if (!Object.hasOwn(own, name))
      report(
        at,
        `${name} is not one of this schema's properties; a schema requires, forbids and selects only properties it lists`
      );
  };
  const bareRef = (value: unknown, at: string): boolean => {
    if (!isBareRef(value)) return false;
    refs.push({ at, ref: value.$ref });
    return true;
  };
  // A branch listed twice in a oneOf can never be its only match. Branches
  // are compared whatever order they list their keys in, and whatever order
  // they name the fields they require or forbid, which are a set. (The CLI
  // builds this file without Node's types, so it compares strings.)
  const canonical = (value: unknown): string =>
    Array.isArray(value)
      ? `[${value.map(canonical).join(",")}]`
      : isNode(value)
      ? `{${Object.keys(value)
          .sort()
          .map(
            (key) =>
              JSON.stringify(key) +
              ":" +
              (key === "required" && isStringList(value[key])
                ? JSON.stringify([...(value[key] as string[])].sort())
                : canonical(value[key]))
          )
          .join(",")}}`
      : JSON.stringify(value);
  const distinct = (list: unknown[], at: string) => {
    const forms = list.map(canonical);
    list.forEach((entry, i) => {
      if (forms.indexOf(forms[i]) < i)
        report(
          at + pointer(i),
          isBareRef(entry)
            ? `lists ${entry.$ref} a second time`
            : "lists the same branch a second time"
        );
    });
  };
  // A minLength above the maxLength leaves no string that fits.
  const lengths = (node: Node, at: string) => {
    const { minLength: least, maxLength: most } = node;
    if (Number.isInteger(least) && Number.isInteger(most) && least! > most!)
      report(at, "minLength is greater than maxLength, so no string fits");
  };

  const NOTES = { title: text, description: text, $comment: text };
  const HEADER = {
    $schema: (value: unknown, at: string) => {
      if (value !== DRAFT) report(at, `OCF schemas use draft-07: ${DRAFT}`);
    },
    $id: text,
    ...NOTES,
  };
  const STABILITY = { [STABILITY_KEYWORD]: oneOfThese(STABILITY_LEVELS) };
  const STRINGS = {
    pattern: regularExpression,
    format: oneOfThese(FORMATS),
    minLength: integerFrom(0),
    maxLength: integerFrom(0),
  };

  // Checks each keyword of a node against the keywords its pattern uses.
  function keywords(
    node: Node,
    at: string,
    what: string,
    allowed: { [keyword: string]: Check }
  ) {
    for (const key of Object.keys(allowed)) approved.add(`${what}: ${key}`);
    for (const [key, value] of Object.entries(node)) {
      if (!Object.hasOwn(allowed, key)) {
        report(at + pointer(key), unapproved(key, what, allowed));
        continue;
      }
      used.add(`${what}: ${key}`);
      allowed[key](value, at + pointer(key));
    }
  }
  function unapproved(
    key: string,
    what: string,
    allowed: { [keyword: string]: Check }
  ): string {
    if (CONDITIONALS.includes(key))
      return "OCF schemas do not use if/then/else; state a conditional requirement as a rule (DesignPatterns.md, Approved Patterns)";
    if (key === "not")
      return "not is only used inside a rule, a oneOf or anyOf at the root of an object schema";
    if (key === "allOf")
      return "allOf is only used at the root of a schema, to inherit from primitives";
    return `${what} does not use ${key}; it uses ${Object.keys(allowed)
      .filter((keyword) => !keyword.startsWith("$") || keyword === "$ref")
      .join(", ")}`;
  }

  // ---- Schemas -------------------------------------------------------------

  function schemaAt(node: unknown, at: string) {
    if (!isNode(node)) return report(at, "a schema is an object");
    switch (schemaKind(node)) {
      case "version-dispatcher":
        return dispatcher(node, at);
      case "object":
        return object(node, at);
      case "enum":
        use("enum", at, node);
        return keywords(node, at, "an enum", {
          ...HEADER,
          ...STABILITY,
          type: any,
          enum: (value, at) => {
            if (!isDistinctStrings(value))
              report(
                at,
                "an enum lists one or more distinct strings, none of them empty"
              );
          },
        });
      case "string-type":
        use("string-type", at, node);
        if (!("pattern" in node) && !("format" in node))
          report(
            at,
            "a string type sets a pattern or a format; a string limited only in length is a value, on the property that holds it"
          );
        lengths(node, at);
        return keywords(node, at, "a string type", {
          ...HEADER,
          ...STABILITY,
          type: any,
          ...STRINGS,
        });
      default:
        report(at, `not an approved kind of schema: ${KINDS}`);
    }
  }

  function object(node: Node, at: string) {
    use("object", at, node);
    const own = isNode(node.properties) ? node.properties : {};
    keywords(node, at, "an object schema", {
      ...HEADER,
      ...STABILITY,
      type: any,
      allOf: (value, at) => {
        use("inheritance", at, node);
        if (!Array.isArray(value) || value.length === 0)
          return report(at, "allOf lists bare $refs to primitives");
        value.forEach((entry, i) => {
          if (!bareRef(entry, at + pointer(i)))
            report(at + pointer(i), "an allOf entry must be a bare $ref");
        });
        distinct(value, at);
      },
      properties: (value, at) => {
        if (!isNode(value)) return report(at, "must map names to properties");
        for (const name of Object.keys(value))
          if (!PROPERTY_NAME.test(name))
            report(
              at + pointer(name),
              "a property name is lower case words joined by underscores, such as stock_class_id"
            );
      },
      required: names(own),
      additionalProperties: any,
    });
    if (!("properties" in node))
      report(at, "an object schema declares its properties");
    if (options.open) {
      if ("additionalProperties" in node)
        report(
          at + pointer("additionalProperties"),
          "a primitive allows additional properties, so the schemas built from it can add theirs"
        );
    } else if (node.additionalProperties !== false)
      report(at, "set additionalProperties to false");
  }

  function dispatcher(node: Node, at: string) {
    use("version-dispatcher", at, node);
    const versions: Check = (value, at) => {
      if (!Array.isArray(value) || value.length === 0)
        return report(at, "a version dispatcher lists its versions");
      value.forEach((entry, i) => {
        if (!bareRef(entry, at + pointer(i)))
          report(at + pointer(i), "a version is listed as a bare $ref");
      });
      distinct(value, at);
    };
    keywords(node, at, "a version dispatcher", {
      ...HEADER,
      [VERSION_DISPATCHER_KEYWORD]: (value, at) => {
        if (value !== true) report(at, "the marker must be true");
      },
      anyOf: versions,
      ...("oneOf" in node && !("anyOf" in node)
        ? {
            oneOf: (value: unknown, at: string) => {
              report(
                at,
                "a version dispatcher lists its versions in anyOf, not oneOf: a record can match more than one version"
              );
              versions(value, at);
            },
          }
        : {}),
    });
    if (!(VERSION_DISPATCHER_KEYWORD in node))
      report(
        at,
        `a oneOf or anyOf of $refs at the root of a schema is a version dispatcher; mark it with "${VERSION_DISPATCHER_KEYWORD}": true`
      );
    if (!("anyOf" in node) && !("oneOf" in node))
      report(at, "a version dispatcher lists its versions in anyOf");
  }

  schemaAt(schema, "");
  return { violations, uses, refs, keywords: { approved, used } };
}
