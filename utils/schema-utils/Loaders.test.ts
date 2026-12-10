import { describe, expect, it } from "@jest/globals";
import { mkdtemp, mkdir, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import {
  getOcfFilepaths,
  nonSchemaFiles,
  readSchemaFiles,
  readSchemas,
} from "./Loaders.js";
import { main_schema_base } from "./RefRebase.js";

describe("readSchemaFiles", () => {
  it("reads every schema of /schema, each with its path under it", async () => {
    const files = await readSchemaFiles();
    expect(files.length).toBeGreaterThan(100);
    for (const { file, path, schema } of files) {
      expect(schema.$id).toBe(main_schema_base + path);
      expect(file.endsWith(join("schema", path))).toBe(true);
    }
    expect(await readSchemas()).toEqual(files.map(({ schema }) => schema));
    expect(await nonSchemaFiles()).toEqual([]);
  });

  it("reads schema files only, at any depth of another directory", async () => {
    const dir = await mkdtemp(join(tmpdir(), "ocf-loaders-"));
    await mkdir(join(dir, "objects", "transactions"), { recursive: true });
    await writeFile(join(dir, "README.md"), "not a schema");
    await writeFile(join(dir, "objects", "Stray.json"), "{ not JSON");
    await writeFile(
      join(dir, "objects", "transactions", "A.schema.json"),
      JSON.stringify({ $id: "test://A" })
    );
    expect(
      (await readSchemaFiles(false, dir)).map(({ path, schema }) => [
        path,
        schema.$id,
      ])
    ).toEqual([["objects/transactions/A.schema.json", "test://A"]]);
    expect((await nonSchemaFiles(dir)).sort()).toEqual([
      "README.md",
      "objects/Stray.json",
    ]);
  });
});

describe("getOcfFilepaths", () => {
  it("finds the .ocf.json files at any depth, and no other file", async () => {
    const dir = await mkdtemp(join(tmpdir(), "ocf-loaders-"));
    await mkdir(join(dir, "nested", "deeper"), { recursive: true });
    await writeFile(join(dir, "Top.ocf.json"), "{}");
    await writeFile(join(dir, "nested", "Mid.ocf.json"), "{}");
    await writeFile(join(dir, "nested", "deeper", "Low.ocf.json"), "{}");
    await writeFile(join(dir, "Plain.json"), "{}");
    await writeFile(join(dir, "nested", "A.schema.json"), "{}");
    await writeFile(join(dir, "nested", "ocf.json.bak"), "{}");
    await writeFile(join(dir, "README.md"), "not an OCF file");

    expect((await getOcfFilepaths(dir)).sort()).toEqual(
      [
        join(dir, "Top.ocf.json"),
        join(dir, "nested", "Mid.ocf.json"),
        join(dir, "nested", "deeper", "Low.ocf.json"),
      ].sort()
    );
  });

  it("finds nothing in a directory that holds no OCF file", async () => {
    const empty = await mkdtemp(join(tmpdir(), "ocf-loaders-"));
    expect(await getOcfFilepaths(empty)).toEqual([]);

    await writeFile(join(empty, "Plain.json"), "{}");
    expect(await getOcfFilepaths(empty)).toEqual([]);
  });

  it("rejects a directory that does not exist", async () => {
    const missing = join(await mkdtemp(join(tmpdir(), "ocf-loaders-")), "gone");
    await expect(getOcfFilepaths(missing)).rejects.toThrow(/ENOENT/);
  });
});
