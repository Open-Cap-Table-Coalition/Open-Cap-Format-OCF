import { release_url, repo_raw_url_root } from "./Constants.js";
import { schemaPath } from "./SchemaIds.js";

/** The `$id` base of every core schema on the main branch. */
export const main_schema_base = `${repo_raw_url_root}/main/schema/`;

/**
 * Returns a copy of `schema` whose `$ref`s to core schemas on the main branch
 * point at `base` instead. The path after the base is the same in every
 * schema set, so a release and a registry extension can both be repointed.
 */
export function rebaseRefs<T>(schema: T, base: string): T {
  // Quotes inside string values are escaped, so this only matches `$ref` keys.
  return JSON.parse(
    JSON.stringify(schema).replaceAll(
      `"$ref":"${main_schema_base}`,
      `"$ref":"${base}`
    )
  );
}

/**
 * Returns `schema` as it reads on the main branch. A release names its
 * schemas by the release's URL, in every `$id` and `$ref`; a schema already
 * named for main is returned as it is.
 */
export function rebaseToMain<T extends { $id?: unknown }>(schema: T): T {
  const id = schema?.$id;
  if (typeof id !== "string" || !id.startsWith(`${release_url}/`))
    return schema;
  const base = id.slice(0, id.length - schemaPath(id).length);
  // Quotes inside string values are escaped, so this only matches the keys.
  return JSON.parse(
    JSON.stringify(schema)
      .replaceAll(`"$id":"${base}`, `"$id":"${main_schema_base}`)
      .replaceAll(`"$ref":"${base}`, `"$ref":"${main_schema_base}`)
  );
}
