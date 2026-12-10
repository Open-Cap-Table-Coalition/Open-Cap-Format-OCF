/**
 * What the repository's validator (utils/validate.mjs) checks, without the
 * command line around it.
 */
import Ajv from "ajv";
import addFormats from "ajv-formats";

import { rebaseToMain } from "./RefRebase.js";
import { ANNOTATION_KEYWORDS, type RawSchemaJson } from "./SchemaComposer.js";
import { checkSchemaConventions } from "./SchemaConventions.js";

/**
 * An Ajv instance that holds `schemas` and knows OCF's formats and annotation
 * keywords. Throws if a schema is not valid JSON Schema, or if two share an
 * `$id`.
 */
export function ocfAjv(
  schemas: RawSchemaJson[],
  options: { allErrors?: boolean; verbose?: boolean } = {}
): Ajv {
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
