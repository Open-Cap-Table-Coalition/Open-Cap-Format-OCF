/**
 * What the repository's validator (utils/validate.mjs) checks, without the
 * command line around it: that the schemas of /schema are sound, that OCF
 * files match them, and that every object type has a sample.
 */
import Ajv, { type Options, type ValidateFunction } from "ajv";
import addFormats from "ajv-formats";

import { buildObjectTypeSchemaMap } from "./ObjectTypeSchemaMap.js";
import { rebaseToMain } from "./RefRebase.js";
import {
  ANNOTATION_KEYWORDS,
  buildSchemaRegistry,
  isBackwardsCompatibleWrapper,
  isVersionWrapper,
  objectTypeValues,
  type RawSchemaJson,
  versionRefsOf,
} from "./SchemaComposer.js";
import { checkSchemaConventions } from "./SchemaConventions.js";
import { schemaPath } from "./SchemaIds.js";

/**
 * An Ajv instance that holds `schemas` and knows OCF's formats and annotation
 * keywords. Throws if a schema is not valid JSON Schema, or if two share an
 * `$id`.
 */
export function ocfAjv(schemas: RawSchemaJson[], options: Options = {}): Ajv {
  // A rename wrapper has properties and no type, which strictTypes would log
  // each time one is compiled. The conventions say what a schema may omit.
  const ajv = new Ajv({ schemas, strictTypes: false, ...options });
  for (const keyword of ANNOTATION_KEYWORDS) ajv.addKeyword(keyword);
  // Ajv keeps JSON Schema's formats, such as date, in a package of their own.
  addFormats(ajv);
  return ajv;
}

/**
 * What is wrong with a set of schemas, one line each; empty if nothing is.
 *
 * A schema is checked three ways. It follows OCF's approved patterns
 * (SchemaConventions.ts). It is valid JSON Schema. And it compiles, with
 * every schema it references: Ajv compiles a schema only when it is asked
 * for, so each one is asked for, whether or not a file schema reaches it.
 */
export function schemaProblems(schemas: RawSchemaJson[]): string[] {
  // The patterns are written for main. A release branch is checked too, after
  // its schemas are renamed for the release, so read them as they were on main.
  const problems = checkSchemaConventions(schemas.map(rebaseToMain));
  let ajv: Ajv;
  try {
    ajv = ocfAjv(schemas, { allErrors: true });
  } catch (error) {
    return [...problems, `the schemas do not load: ${messageOf(error)}`];
  }
  for (const schema of schemas) {
    if (typeof schema?.$id !== "string") continue;
    try {
      ajv.getSchema(schema.$id);
    } catch (error) {
      problems.push(`${schema.$id} does not compile: ${messageOf(error)}`);
    }
  }
  return problems;
}

const messageOf = (error: unknown): string =>
  error instanceof Error ? error.message : String(error);

/** Something wrong with an OCF file, or with one record. */
export interface OcfProblem {
  /** JSON pointer of what is wrong within the file; empty for the file. */
  at: string;
  message: string;
  /** The JSON Schema keyword that failed, when a schema reported the problem. */
  keyword?: string;
}

type Json = { [key: string]: unknown };
const isObject = (value: unknown): value is Json =>
  typeof value === "object" && value !== null && !Array.isArray(value);
/**
 * Why `value` is not one of `kind`. Only a string is shown: any other value
 * can be too large or too deep to print.
 */
const notNamed = (value: unknown, kind: string) =>
  typeof value === "string"
    ? `${JSON.stringify(value)} is not ${kind}`
    : `must be a string that names ${kind}`;
const inFolder = (schemas: RawSchemaJson[], folder: string) =>
  schemas.filter((schema) => schemaPath(schema.$id).startsWith(folder));

/** The object types OCF defines: the values of enums/ObjectType. */
function objectTypesOf(schemas: RawSchemaJson[]): string[] {
  const path = "enums/ObjectType.schema.json";
  const types = schemas.find((schema) => schemaPath(schema.$id) === path)?.enum;
  if (!Array.isArray(types)) throw new Error(`the schemas have no ${path}`);
  return types;
}

/**
 * What Ajv found when `validate` last ran, each error once, at the pointer of
 * the value it is about. `at` is the pointer of the value that was validated.
 * Every tool that reports a validation error reads it here.
 */
export function errorsOf(
  validate: Pick<ValidateFunction, "errors">,
  at: string = ""
): OcfProblem[] {
  const seen = new Set<string>();
  return (validate.errors ?? []).flatMap((error) => {
    // Ajv names a missing or unexpected property beside the path, not in it.
    const property =
      error.params.missingProperty ?? error.params.additionalProperty;
    const pointer =
      at +
      error.instancePath +
      (property === undefined
        ? ""
        : "/" + String(property).replace(/~/g, "~0").replace(/\//g, "~1"));
    // A const or an enum is no use without the values it allows.
    const allowed = error.params.allowedValue ?? error.params.allowedValues;
    const message =
      (error.message ?? error.keyword) +
      (allowed === undefined ? "" : `: ${JSON.stringify(allowed)}`);
    const key = `${pointer} ${message}`;
    if (seen.has(key)) return [];
    seen.add(key);
    return [{ at: pointer, message, keyword: error.keyword }];
  });
}

/**
 * The schema of each file type: each schema in files/, by the `file_type` it
 * declares. Two schemas that declare one file type are an error.
 */
export function fileSchemasOf(
  schemas: RawSchemaJson[]
): Map<string, RawSchemaJson> {
  const fileSchemas = new Map<string, RawSchemaJson>();
  for (const schema of inFolder(schemas, "files/"))
    for (const type of objectTypeValues(schema.properties?.file_type)) {
      const other = fileSchemas.get(type)?.$id;
      if (other)
        throw new Error(`${other} and ${schema.$id} both declare ${type}`);
      fileSchemas.set(type, schema);
    }
  return fileSchemas;
}

/**
 * Checks OCF files against `schemas`.
 *
 * A file is checked against the schema that declares its `file_type`: one
 * validation says whether it is valid. When it is not, each of its items is
 * checked against the schema of its own `object_type`, which says what is
 * wrong with a record far more plainly than a failed union of forty schemas
 * does, and the file is then checked without the items already reported.
 */
export function ocfValidator(
  schemas: RawSchemaJson[],
  options: Options = {}
): {
  /** The file types the schemas define. */
  fileTypes: string[];
  /**
   * What is wrong with a file. With `expected`, the file is checked as that
   * file type, the one a package lists it under: a file that says it is
   * another type is reported, and so is everything else wrong with it.
   */
  /** The object types the schemas define: the values of enums/ObjectType. */
  objectTypes: string[];
  /**
   * Each object_type, with the `$id` of the schema its records are checked
   * against: for a versioned record, the dispatcher.
   */
  objectSchemas: { [objectType: string]: string };
  check(file: unknown, expected?: string): OcfProblem[];
  /** Checks one record against the schema of its `object_type`. */
  checkObject(record: unknown): OcfProblem[];
} {
  const ajv = ocfAjv(schemas, options);
  const compiled = (schema: RawSchemaJson) => ajv.getSchema(schema.$id)!;
  // Finds every field a version does not know, where `ajv` may stop at one.
  let thorough: Ajv | undefined;
  const registry = buildSchemaRegistry(schemas);
  const objectTypes = objectTypesOf(schemas);
  const objectSchemas = buildObjectTypeSchemaMap(
    inFolder(schemas, "objects/"),
    objectTypes,
    { registry }
  );
  const fileSchemas = fileSchemasOf(schemas);
  // What a file type accepts as one of its items.
  const itemsOf = new Map<RawSchemaJson, ValidateFunction>();
  const accepts = (schema: RawSchemaJson) => {
    const items = schema.properties?.items?.items;
    if (items && !itemsOf.has(schema)) itemsOf.set(schema, ajv.compile(items));
    return itemsOf.get(schema);
  };

  // What is wrong with a record, at `at`; nothing if it is a valid record.
  function checkObject(item: unknown, at: string = ""): OcfProblem[] {
    if (!isObject(item)) return [{ at, message: "must be object" }];
    const name = item.object_type;
    const id =
      typeof name === "string" && Object.hasOwn(objectSchemas, name)
        ? objectSchemas[name]
        : undefined;
    if (!id)
      return [
        {
          at: `${at}/object_type`,
          message: notNamed(name, "an OCF object type"),
        },
      ];
    const record = compiled(registry[id]);
    if (record(item)) return [];
    if (!isVersionWrapper(registry[id])) return errorsOf(record, at);
    // No version accepts the record. Report the versions its fields select,
    // those that know the most of them: another version would add only that
    // it does not know a field.
    thorough ??= options.allErrors
      ? ajv
      : ocfAjv(schemas, { ...options, allErrors: true });
    const versions = versionRefsOf(registry[id]).map((ref) => {
      const every = thorough!.getSchema(ref)!;
      every(item);
      const unknown = (every.errors ?? []).filter(
        (error) =>
          error.keyword === "additionalProperties" && !error.instancePath
      ).length;
      const version = ajv.getSchema(ref)!;
      version(item);
      return { unknown, errors: version.errors ?? [] };
    });
    const fewest = Math.min(...versions.map(({ unknown }) => unknown));
    const closest = versions.filter(({ unknown }) => unknown === fewest);
    return errorsOf({ errors: closest.flatMap(({ errors }) => errors) }, at);
  }

  function check(file: unknown, expected?: string): OcfProblem[] {
    if (!isObject(file))
      return [{ at: "", message: "an OCF file is a JSON object" }];
    if (expected !== undefined && file.file_type !== expected)
      return [
        {
          at: "/file_type",
          keyword: "const",
          message: `must be equal to constant: ${JSON.stringify(expected)}`,
        },
        ...check({ ...file, file_type: expected }),
      ];
    const type = file.file_type;
    const schema = typeof type === "string" ? fileSchemas.get(type) : undefined;
    if (!schema)
      return [
        {
          at: "/file_type",
          message: `${notNamed(type, "an OCF file type")}: ${[
            ...fileSchemas.keys(),
          ].join(", ")}`,
        },
      ];
    const validate = compiled(schema);
    if (validate(file)) return [];

    const problems: OcfProblem[] = [];
    // One at a time: a call takes only so many arguments.
    const report = (found: OcfProblem[]) =>
      found.forEach((problem) => problems.push(problem));
    const sound: unknown[] = [];
    // A file type without items, the manifest, holds no records to check.
    const accept = accepts(schema);
    const items = accept && Array.isArray(file.items) ? file.items : [];
    items.forEach((item, i) => {
      const at = `/items/${i}`;
      const found = checkObject(item, at);
      if (found.length) return report(found);
      if (accept?.(item) === false)
        return problems.push({
          at,
          message: `a valid ${
            (item as Json).object_type
          }, which ${type} does not accept among its items`,
        });
      sound.push(item);
    });
    // What is wrong with the file apart from the items reported above.
    const rest = problems.length ? { ...file, items: sound } : file;
    if (!validate(rest)) report(errorsOf(validate, ""));
    return problems;
  }

  return {
    fileTypes: [...fileSchemas.keys()],
    objectTypes,
    objectSchemas,
    check,
    checkObject: (record) => checkObject(record),
  };
}

/**
 * The object types no sample file holds a record of. A name that only a
 * rename wrapper declares is an old one, kept valid for the data that still
 * uses it, and needs no sample.
 *
 * A record is one of a file's items, or an object the file holds directly, as
 * the manifest holds its issuer. A reference to an object names a type too,
 * deeper in a record, and is not a record of that type.
 */
export function objectTypesWithoutSamples(
  schemas: RawSchemaJson[],
  files: unknown[]
): string[] {
  const oldNames = new Set(
    schemas
      .filter(isBackwardsCompatibleWrapper)
      .flatMap((schema) => objectTypeValues(schema.properties?.object_type))
  );
  const sampled = new Set<unknown>();
  for (const file of files) {
    if (!isObject(file)) continue;
    const records = [
      ...Object.values(file),
      ...(Array.isArray(file.items) ? file.items : []),
    ];
    for (const record of records)
      if (isObject(record)) sampled.add(record.object_type);
  }
  return objectTypesOf(schemas).filter(
    (type) => !oldNames.has(type) && !sampled.has(type)
  );
}
