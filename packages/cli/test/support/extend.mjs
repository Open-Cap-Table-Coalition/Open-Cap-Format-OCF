#!/usr/bin/env node
// Adds the example extension from ./registry to an exported package.
import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

export const filepath = "profiles/ocf.example/data.json";

export async function extend(
  dir,
  { payload = { date: "2024-01-01" }, ...changes } = {}
) {
  const bytes = JSON.stringify(payload);
  await mkdir(dirname(join(dir, filepath)), { recursive: true });
  await writeFile(join(dir, filepath), bytes);
  const path = join(dir, "Manifest.ocf.json");
  const { vendor_extensions, vendor_extension_files, ...plain } = JSON.parse(
    await readFile(path, "utf8")
  );
  const manifest = {
    ...plain,
    profiles: [{ id: "ocf.example", version: "1.0.0" }],
    profile_files: [
      { filepath, md5: createHash("md5").update(bytes).digest("hex") },
    ],
    ...changes,
  };
  await writeFile(path, JSON.stringify(manifest, null, 2));
}

if (process.argv[1] === fileURLToPath(import.meta.url))
  await extend(process.argv[2]);
