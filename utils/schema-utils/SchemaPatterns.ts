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
 * This file checks one schema at a time. SchemaConventions.ts checks the
 * rules that need more than one schema, such as what an allOf may reference.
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
  "rename-wrapper": "Rename wrapper",
  "version-dispatcher": "Version dispatcher",
  // What an object schema is composed with.
  inheritance: "Inheritance",
  rule: "Rule",
  "property-dependency": "Property dependency",
  // What a property of an object schema is.
  "inherited-property": "Inherited property",
  reference: "Reference",
  value: "Value",
  constant: "Constant",
  "rename-enum": "Rename enum",
  array: "Array",
  union: "Union",
} as const;
/**
 * The patterns only a bundled schema uses. An extension keeps its schemas in
 * one file, and is otherwise held to PATTERNS.
 */
export const BUNDLE_PATTERNS = {
  "bundled-definitions": "Bundled definitions",
  "narrowed-reference": "Narrowed reference",
} as const;
export type Pattern = keyof typeof PATTERNS | keyof typeof BUNDLE_PATTERNS;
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
  /**
   * The schema is part of a bundle: the root of the file, which holds the
   * others in `definitions`, or one of those definitions.
   */
  bundle?: "root" | "definition";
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
  new Set(value).size === value.length;
const isRefList = (value: unknown) =>
  Array.isArray(value) && value.length > 0 && value.every(isBareRef);

/** The fields that name a schema's type, and so identify its records. */
export const DISCRIMINATORS = ["object_type", "file_type"];
const DRAFT = "http://json-schema.org/draft-07/schema";
/** The values `format` may take. Both validators load them from ajv-formats. */
export const FORMATS = ["date", "date-time", "email"];
const CONDITIONALS = ["if", "then", "else"];
const KINDS =
  "an object schema (type object), an enum or a string type (type string), a rename wrapper (allOf, without a type) or a version dispatcher (anyOf of $refs)";
const PROPERTIES =
  "{} (an inherited property), a $ref, a const, a string, integer or boolean value, an array, or a union of $refs";
const ITEMS = 'a $ref, a union of $refs, or { "type": "string" }';
const OWN_SCHEMA =
  "; define an object as its own schema and reference it with $ref";
const OBJECT_REFERENCE = "/types/ObjectReference.schema.json";
const NARROWED =
  'a narrowed reference is an allOf of a $ref to ObjectReference and { "properties": { "object_type": { "const": "..." } } }';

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
  const report = (at: string, message: string) =>
    violations.push({ at, message });
  const use = (pattern: Pattern, at: string, node: Node) =>
    uses.push({ pattern, at, node });

  // ---- Keyword values ------------------------------------------------------

  const any: Check = () => undefined;
  const text: Check = (value, at) => {
    if (typeof value !== "string") report(at, "must be a string");
  };
  const exactly =
    (expected: unknown): Check =>
    (value, at) => {
      if (value !== expected) report(at, `must be ${JSON.stringify(expected)}`);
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
  const integer: Check = (value, at) => {
    if (!Number.isInteger(value)) report(at, "must be an integer");
  };
  const regularExpression: Check = (value, at) => {
    try {
      if (typeof value !== "string") throw new Error();
      new RegExp(value, "u");
    } catch {
      report(at, "must be a regular expression that compiles");
    }
  };
  const names: Check = (value, at) => {
    if (!isStringList(value) || new Set(value).size !== value.length)
      report(at, "must be a list of distinct property names");
  };
  const reference: Check = (value, at) => {
    if (typeof value !== "string") report(at, "must be a string");
    else refs.push({ at: at.slice(0, -"/$ref".length), ref: value });
  };
  const bareRef = (value: unknown, at: string): boolean => {
    if (!isBareRef(value)) return false;
    refs.push({ at, ref: value.$ref });
    return true;
  };

  const NOTES = { title: text, description: text, $comment: text };
  // A bundled definition is named by its key, and takes its draft from the
  // file's root.
  const HEADER: { [keyword: string]: Check } =
    options.bundle === "definition"
      ? NOTES
      : {
          $schema: (value, at) => {
            if (value !== DRAFT)
              report(at, `OCF schemas use draft-07: ${DRAFT}`);
          },
          $id: text,
          ...NOTES,
        };
  if (options.bundle === "root")
    HEADER.definitions = (value, at) => {
      if (!isNode(value)) return report(at, "must map names to schemas");
      for (const [name, entry] of Object.entries(value)) {
        // A name a JSON pointer or a URL would escape could be read as
        // another definition's.
        if (!/^[A-Za-z0-9_.-]+$/.test(name))
          report(
            at + pointer(name),
            "a definition's name uses only letters, digits, underscores, hyphens and full stops"
          );
        if (!isNode(entry))
          report(at + pointer(name), "a definition is a schema object");
      }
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
    for (const [key, value] of Object.entries(node)) {
      if (Object.hasOwn(allowed, key)) allowed[key](value, at + pointer(key));
      else report(at + pointer(key), unapproved(key, what, allowed));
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
      return "allOf is only used at the root of a schema, to inherit from primitives or to wrap a renamed schema";
    if (key === "enum" && what.endsWith("value"))
      return "a list of allowed values is an enum schema of its own, referenced with $ref";
    return `${what} does not use ${key}; it uses ${Object.keys(allowed)
      .filter((keyword) => !keyword.startsWith("$") || keyword === "$ref")
      .join(", ")}`;
  }
  // Keywords that are never part of a property or of array items get their
  // own message, in place of a list of what is approved there.
  function misplaced(node: Node, at: string): boolean {
    const found = Object.keys(node).filter(
      (key) => CONDITIONALS.includes(key) || key === "not" || key === "allOf"
    );
    for (const key of found)
      report(at + pointer(key), unapproved(key, "a property", {}));
    return found.length > 0;
  }

  // ---- Schemas -------------------------------------------------------------

  function schemaAt(node: unknown, at: string) {
    if (!isNode(node)) return report(at, "a schema is an object");
    if (options.bundle === "root" && "definitions" in node)
      use("bundled-definitions", at + pointer("definitions"), node);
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
              report(at, "an enum lists one or more distinct strings");
          },
        });
      case "string-type":
        use("string-type", at, node);
        if (!Object.keys(STRINGS).some((keyword) => keyword in node))
          report(
            at,
            "a string type constrains the string with pattern, format, minLength or maxLength"
          );
        return keywords(node, at, "a string type", {
          ...HEADER,
          ...STABILITY,
          type: any,
          ...STRINGS,
        });
      case "rename-wrapper":
        return wrapper(node, at);
      default:
        report(at, `not an approved kind of schema: ${KINDS}`);
    }
  }

  function object(node: Node, at: string) {
    use("object", at, node);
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
      },
      properties: (value, at) => {
        if (!isNode(value)) return report(at, "must map names to properties");
        for (const [name, entry] of Object.entries(value))
          property(entry, at + pointer(name), name);
      },
      required: names,
      additionalProperties: any,
      oneOf: ruleOf(node),
      anyOf: ruleOf(node),
      dependencies: (value, at) => {
        use("property-dependency", at, node);
        if (!isNode(value)) return report(at, "must map names to name lists");
        for (const [name, entry] of Object.entries(value))
          if (!isDistinctStrings(entry))
            report(
              at + pointer(name),
              "a dependency must be a list of property names; a schema here is a conditional"
            );
      },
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

  // A root oneOf or anyOf is a rule. One that lists only $refs chooses between
  // whole shapes, which is what a version dispatcher does, and a dispatcher
  // has no properties of its own.
  const ruleOf =
    (node: Node): Check =>
    (value, at) => {
      if (!isRefList(value)) return rule(node)(value, at);
      (value as unknown[]).forEach((entry, i) =>
        bareRef(entry, at + pointer(i))
      );
      report(
        at,
        "an object schema does not choose between whole shapes: a root oneOf or anyOf of $refs is a version dispatcher, which has no properties of its own. Version each record rather than the schema that holds it, and state a requirement as a rule"
      );
    };

  function wrapper(node: Node, at: string) {
    use("rename-wrapper", at, node);
    const only =
      "a rename wrapper declares only object_type (or file_type), as a const holding the old name";
    keywords(node, at, "a rename wrapper", {
      ...HEADER,
      allOf: (value, at) => {
        if (!Array.isArray(value) || value.length !== 1)
          return report(at, "a rename wrapper wraps exactly one schema");
        if (!bareRef(value[0], at + pointer(0)))
          report(at + pointer(0), "an allOf entry must be a bare $ref");
      },
      properties: (value, at) => {
        const entries = isNode(value) ? Object.entries(value) : [];
        const [name, rule] = entries[0] ?? [];
        if (
          entries.length !== 1 ||
          !DISCRIMINATORS.includes(name) ||
          !isNode(rule) ||
          typeof rule.const !== "string" ||
          !Object.keys(rule).every((key) =>
            ["const", ...Object.keys(NOTES)].includes(key)
          )
        )
          report(at, only);
      },
    });
    if (!("properties" in node)) report(at, only);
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

  // ---- Rules ---------------------------------------------------------------

  const rule =
    (node: Node): Check =>
    (value, at) => {
      use("rule", at, node);
      if (!Array.isArray(value) || value.length === 0)
        return report(at, "a rule has one or more branches");
      value.forEach((branch, i) => ruleBranch(branch, at + pointer(i)));
    };
  function ruleBranch(branch: unknown, at: string) {
    if (!isNode(branch)) return report(at, "a rule branch is an object");
    keywords(branch, at, "a rule branch", {
      $comment: text,
      description: text,
      required: names,
      not: (value, at) => {
        if (
          !isNode(value) ||
          Object.keys(value).length !== 1 ||
          !isDistinctStrings(value.required)
        )
          report(at, "not holds only required, to forbid fields");
      },
      properties: (value, at) => {
        if (!isNode(value)) return report(at, "must map names to selectors");
        for (const [name, selector] of Object.entries(value))
          if (
            !isNode(selector) ||
            Object.keys(selector).length !== 1 ||
            !["string", "boolean"].includes(typeof selector.const)
          )
            report(
              at + pointer(name),
              "a rule selects a value with a string or boolean const, and nothing else; it never defines a property or changes a type"
            );
      },
      oneOf: rule(branch),
      anyOf: rule(branch),
    });
    if (
      Object.keys(branch).every((key) =>
        ["$comment", "description"].includes(key)
      )
    )
      report(at, "a rule branch must require, forbid or select something");
  }

  // ---- Properties ----------------------------------------------------------

  function property(node: unknown, at: string, name: string) {
    if (!isNode(node)) return report(at, "a property is a schema object");
    if (Object.keys(node).length === 0)
      return use("inherited-property", at, node);
    if ("$ref" in node) {
      use("reference", at, node);
      return keywords(node, at, "a reference", {
        $ref: reference,
        ...NOTES,
        default: any,
      });
    }
    if ("const" in node && "enum" in node)
      return report(at, "use exactly one of const or enum");
    if ("const" in node) {
      use("constant", at, node);
      return keywords(node, at, "a constant", {
        const: (value, at) => {
          if (typeof value !== "string")
            report(at, "a constant holds a string");
        },
        ...NOTES,
      });
    }
    if ("enum" in node && !("type" in node)) {
      use("rename-enum", at, node);
      return keywords(node, at, "a rename enum", {
        enum: (value, at) => {
          if (!DISCRIMINATORS.includes(name))
            report(
              at,
              "an enum in a property lists the names of a renamed schema, on object_type or file_type only; a list of allowed values is an enum schema of its own, referenced with $ref"
            );
          else if (!isDistinctStrings(value))
            report(at, "enum must list distinct strings");
        },
        ...NOTES,
      });
    }
    if (options.bundle && "allOf" in node) return narrowed(node, at, NOTES);
    if ("oneOf" in node || "anyOf" in node) return union(node, at, true, NOTES);
    if (node.type === "array") {
      use("array", at, node);
      keywords(node, at, "an array", {
        type: any,
        items,
        minItems: integerFrom(1),
        uniqueItems: exactly(true),
        ...NOTES,
      });
      if (!("items" in node)) report(at, "an array declares its items");
      return;
    }
    if (
      node.type === "string" ||
      node.type === "integer" ||
      node.type === "boolean"
    ) {
      use("value", at, node);
      return keywords(
        node,
        at,
        `${node.type === "integer" ? "an" : "a"} ${node.type} value`,
        {
          type: any,
          ...(node.type === "string" ? STRINGS : {}),
          ...(node.type === "integer" ? { minimum: integer } : {}),
          ...NOTES,
          default: any,
          deprecated: any,
        }
      );
    }
    if (misplaced(node, at)) return;
    report(
      at,
      `not an approved property: ${PROPERTIES}` +
        (node.type === "object" || "properties" in node
          ? OWN_SCHEMA
          : node.type === "number"
          ? "; a decimal is a $ref to types/Numeric.schema.json"
          : "")
    );
  }

  const items: Check = (node, at) => {
    if (isNode(node)) {
      if (bareRef(node, at)) return;
      if (options.bundle && "allOf" in node) return narrowed(node, at, {});
      if ("oneOf" in node || "anyOf" in node) return union(node, at, false, {});
      if (node.type === "string")
        return keywords(node, at, "a list of strings", { type: any });
      if (misplaced(node, at)) return;
    }
    report(
      at,
      `array items are ${ITEMS}` +
        (isNode(node) && (node.type === "object" || "properties" in node)
          ? OWN_SCHEMA
          : "")
    );
  };

  // A reference that names its target's type. Only a bundled schema narrows
  // one: /schema leaves every ObjectReference open.
  function narrowed(
    node: Node,
    at: string,
    notes: { [keyword: string]: Check }
  ) {
    use("narrowed-reference", at, node);
    keywords(node, at, "a narrowed reference", {
      allOf: (value, at) => {
        if (!Array.isArray(value) || value.length !== 2)
          return report(at, NARROWED);
        const [target, fragment] = value;
        if (
          !bareRef(target, at + pointer(0)) ||
          !target.$ref.endsWith(OBJECT_REFERENCE)
        )
          report(at + pointer(0), NARROWED);
        const {
          type = "object",
          properties,
          required,
          ...rest
        } = isNode(fragment) ? fragment : { type: null };
        const names = isNode(properties) ? Object.keys(properties) : [];
        const rule = isNode(properties) ? properties.object_type : undefined;
        if (
          type !== "object" ||
          Object.keys(rest).length ||
          names.length !== 1 ||
          !isNode(rule) ||
          Object.keys(rule).length !== 1 ||
          typeof rule.const !== "string" ||
          (required !== undefined &&
            !(isStringList(required) && required.join() === "object_type"))
        )
          report(at + pointer(1), NARROWED);
      },
      ...notes,
    });
  }

  function union(
    node: Node,
    at: string,
    nullable: boolean,
    notes: { [keyword: string]: Check }
  ) {
    use("union", at, node);
    if ("oneOf" in node && "anyOf" in node)
      return report(at, "a union uses one of oneOf or anyOf");
    const branches: Check = (value, at) => {
      const list = Array.isArray(value) ? value : [];
      const isNull = (branch: unknown) =>
        nullable &&
        isNode(branch) &&
        Object.keys(branch).length === 1 &&
        branch.type === "null";
      list.forEach((branch, i) => {
        if (!bareRef(branch, at + pointer(i)) && !isNull(branch))
          report(
            at + pointer(i),
            `a union lists bare $refs${
              nullable ? ', and may accept { "type": "null" }' : ""
            }; a rule belongs at the root of an object schema`
          );
      });
      if (list.every(isNull)) report(at, "a union lists one or more $refs");
    };
    keywords(node, at, "a union", {
      oneOf: branches,
      anyOf: branches,
      ...notes,
    });
  }

  schemaAt(schema, "");
  return { violations, uses, refs };
}
