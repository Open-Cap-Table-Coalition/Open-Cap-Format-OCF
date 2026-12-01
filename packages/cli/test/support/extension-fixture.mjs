import assert from "node:assert/strict";
import { cp, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { after } from "node:test";
import { fileURLToPath } from "node:url";
import { main_schema_base } from "../../build/RefRebase.js";
import { verifyDirectory } from "../../lib/export.mjs";
import { catalog, localSchemas } from "../../lib/schema.mjs";
import { run } from "./cli.mjs";
import { extensionSchemas } from "./extension-schemas.mjs";

export const registryDir = fileURLToPath(
  new URL("./registry", import.meta.url)
);
// The one row of the test registry.
export const [registered] = JSON.parse(
  await readFile(join(registryDir, "registry.json"))
).profiles;
// The checked-out schemas, with the manifest extension fields.
const schemaDir = await extensionSchemas(
  await mkdtemp(join(tmpdir(), "ocf-extension-schemas-"))
);
after(() => rm(schemaDir, { recursive: true, force: true }));
const selected = await localSchemas(schemaDir);
export const schemas = catalog(selected);
export const developmentVersion = schemas.manifestVersion();
export const checkRegistry = (out, dir = registryDir) =>
  verifyDirectory(out, schemas, { includeExtensions: true, registryDir: dir });
export const current = ["--schema-dir", schemaDir];
const issuer = {
  id: "i1",
  object_type: "ISSUER",
  legal_name: "Example",
  formation_date: "2020-01-01",
  country_of_formation: "US",
};
export const stakeholder = {
  object_type: "STAKEHOLDER",
  id: "p1",
  name: { legal_name: "A Lee" },
  stakeholder_type: "INDIVIDUAL",
};

// Exports a package with one stakeholder, or the given records, and no extensions.
export async function exported(t, source = [], records = [stakeholder]) {
  const root = await mkdtemp(join(tmpdir(), "ocf-extensions-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  await writeFile(join(root, "issuer.json"), JSON.stringify(issuer));
  await writeFile(join(root, "input.json"), JSON.stringify(records));
  const out = join(root, "export");
  const result = run([
    "export",
    join(root, "input.json"),
    "--issuer",
    join(root, "issuer.json"),
    "--as-of",
    "2024-01-01",
    "--out",
    out,
    ...source,
  ]);
  assert.equal(result.status, 0, result.stderr);
  return out;
}

// Copies the test registry, changing its one row and optionally adding rows.
export async function registryWith(t, changes, ...rows) {
  const dir = await mkdtemp(join(tmpdir(), "ocf-registry-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  await cp(registryDir, dir, { recursive: true });
  const file = join(dir, "registry.json");
  const index = JSON.parse(await readFile(file, "utf8"));
  index.profiles = [{ ...index.profiles[0], ...changes }, ...rows];
  await writeFile(file, JSON.stringify(index));
  return dir;
}

export async function releaseSource(t) {
  // A release moves every core $id and $ref from the main branch URL to the
  // hosted one. Registry schemas keep referring to core types on main.
  const hosted = "https://schema.opencaptablecoalition.com/v/9.9.9/";
  const released = await mkdtemp(join(tmpdir(), "ocf-release-schemas-"));
  t.after(() => rm(released, { recursive: true, force: true }));
  for (const [file, schema] of Object.entries(selected)) {
    await mkdir(dirname(join(released, file)), { recursive: true });
    await writeFile(
      join(released, file),
      JSON.stringify(schema).replaceAll(main_schema_base, hosted)
    );
  }
  return ["--schema-dir", released];
}
