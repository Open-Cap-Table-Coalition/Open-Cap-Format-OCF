/**
 * Reads where a schema lives from its `$id`. Every tool that sorts schemas by
 * folder, names something after a schema, or links to one reads it here.
 */
import { release_url } from "./Constants.js";

/**
 * A schema's path under /schema, such as `objects/Issuer.schema.json`.
 *
 * On a branch an `$id` ends in `/schema/<path>`. In a release it ends in
 * `/v/<version>/<path>`. An `$id` of neither form is returned whole.
 */
export function schemaPath(id: string): string {
  // A release is read first: a folder in its path may itself be named schema.
  if (id.startsWith(`${release_url}/`))
    return id.slice(release_url.length + 1).replace(/^[^/]+\//, "");
  const marker = "/schema/";
  const at = id.indexOf(marker);
  if (at >= 0) return id.slice(at + marker.length);
  // A release on another host is read last: a branch may have a folder named v.
  return id.match(/\/v\/[^/]+\/(.+)$/)?.[1] ?? id;
}

/** The folder of /schema a schema is in: `enums`, `objects`, and so on. */
export const schemaFolder = (id: string): string =>
  schemaPath(id).split("/")[0];

/**
 * A schema's file name without `.schema.json`, from its `$id` or a `$ref` to
 * it: `Issuer`, or `VestingTerms.v1` for a version.
 */
export const schemaBasename = (id: string): string =>
  (id.split("/").pop() ?? id).replace(/\.schema\.json$/, "");

/** The unions of records that both type packages publish. */
export const AGGREGATE_UNIONS = [
  "AnyObject",
  "AnyTransaction",
  "AnyFile",
] as const;
export type AggregateUnion = typeof AGGREGATE_UNIONS[number];

/**
 * The record unions a schema belongs to, by its folder. Both type generators
 * build these three from this, so they hold the same records: a version need
 * not inherit a primitive, but its folder still says what it is.
 */
export function aggregateUnionsOf(id: string): AggregateUnion[] {
  const path = schemaPath(id);
  if (path.startsWith("files/")) return ["AnyFile"];
  if (path.startsWith("objects/transactions/"))
    return ["AnyObject", "AnyTransaction"];
  return path.startsWith("objects/") ? ["AnyObject"] : [];
}
