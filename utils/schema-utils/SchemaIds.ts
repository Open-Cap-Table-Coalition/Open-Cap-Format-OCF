/** Reads where a schema lives from its `$id`. */
import { release_url } from "./Constants.js";

/**
 * A schema's path under /schema, such as `objects/Issuer.schema.json`.
 *
 * On a branch an `$id` ends in `/schema/<path>`. In a release it is
 * `<release_url>/<version>/<path>`. An `$id` of neither form is returned whole.
 */
export function schemaPath(id: string): string {
  const marker = "/schema/";
  const at = id.indexOf(marker);
  if (at >= 0) return id.slice(at + marker.length);
  return id.startsWith(`${release_url}/`)
    ? id.slice(release_url.length + 1).replace(/^[^/]+\//, "")
    : id;
}
