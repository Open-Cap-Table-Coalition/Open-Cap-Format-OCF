#!/usr/bin/env node
// Writes a copy of the checked-out schemas whose manifest has the OCIP-0001
// extension fields. Until the manifest schema declares them itself, this adds
// them, so the CLI can be tested ahead of the schema change. Once it does,
// the copy is unchanged and this helper can be removed.
import { cp, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const source = fileURLToPath(new URL("../../../../schema", import.meta.url));

export async function extensionSchemas(dir) {
  await cp(source, dir, { recursive: true });
  const path = join(dir, "files/OCFManifestFile.schema.json");
  const manifest = JSON.parse(await readFile(path, "utf8"));
  if (manifest.properties.profiles) return dir;
  const base = manifest.$id.slice(
    0,
    -"files/OCFManifestFile.schema.json".length
  );
  const list = (type) => ({
    type: "array",
    items: { $ref: base + "types/" + type + ".schema.json" },
  });
  Object.assign(manifest.properties, {
    profiles: list("ProfileDeclaration"),
    vendor_extensions: list("ProfileDeclaration"),
    profile_files: list("File"),
    vendor_extension_files: list("File"),
  });
  await writeFile(path, JSON.stringify(manifest));
  await writeFile(
    join(dir, "types/ProfileDeclaration.schema.json"),
    JSON.stringify({
      $schema: "http://json-schema.org/draft-07/schema",
      $id: base + "types/ProfileDeclaration.schema.json",
      type: "object",
      properties: {
        id: {
          type: "string",
          pattern:
            "^(ocf(\\.[a-z0-9]+(-[a-z0-9]+)*)+|com\\.[a-z0-9]+(-[a-z0-9]+)*(\\.[a-z0-9]+(-[a-z0-9]+)*)+)$",
        },
        version: {
          type: "string",
          pattern: "^\\d+\\.\\d+\\.\\d+(-[0-9A-Za-z.-]+)?(\\+[0-9A-Za-z.-]+)?$",
        },
      },
      additionalProperties: false,
      required: ["id", "version"],
    })
  );
  return dir;
}

if (process.argv[1] === fileURLToPath(import.meta.url))
  await extensionSchemas(process.argv[2]);
