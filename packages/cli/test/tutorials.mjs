import assert from "node:assert/strict";
import { existsSync, readdirSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { unzipSync } from "fflate";
import { run } from "./support/cli.mjs";

const at = (path) => fileURLToPath(new URL(path, import.meta.url));
const schemaDir = at("../../../schema");
const tutorials = at("../../../docs/tutorials");

// Each tutorial that ships a package keeps it valid against the checked-out
// schemas, checksums included, and its zip holds exactly the same files.
for (const name of readdirSync(tutorials)) {
  const samples = join(tutorials, name, "samples");
  if (!existsSync(samples)) continue;
  test(
    "the " + name + " tutorial's package and zip validate and agree",
    async () => {
      const valid = run(["validate", samples, "--schema-dir", schemaDir]);
      assert.equal(valid.status, 0, valid.stderr);
      const zips = readdirSync(join(tutorials, name)).filter((file) =>
        file.endsWith(".ocf.zip")
      );
      assert.equal(zips.length, 1, name + " has one .ocf.zip");
      const zip = join(tutorials, name, zips[0]);
      const zipped = run(["validate", zip, "--schema-dir", schemaDir]);
      assert.equal(zipped.status, 0, zipped.stderr);
      const entries = unzipSync(await readFile(zip));
      const files = readdirSync(samples).sort();
      assert.deepEqual(Object.keys(entries).sort(), files);
      for (const file of files)
        assert.ok(
          Buffer.from(entries[file]).equals(
            await readFile(join(samples, file))
          ),
          zips[0] + " " + file + " differs from samples/" + file
        );
    }
  );
}
