import { repo_raw_url_root } from "./Constants.js";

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
