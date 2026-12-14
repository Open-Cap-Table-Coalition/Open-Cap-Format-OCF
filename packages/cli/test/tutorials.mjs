import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { unzipSync } from "fflate";
import { run } from "./support/cli.mjs";

const root = join(import.meta.dirname, "../../..");
const schema = ["--schema-dir", join(root, "schema")];
const tutorials = join(root, "docs/tutorials");

for (const dir of readdirSync(tutorials, { withFileTypes: true })) {
  if (!dir.isDirectory()) continue;
  const path = join(tutorials, dir.name);
  const files = readdirSync(path);
  const zips = files.filter((file) => file.endsWith(".ocf.zip"));
  if (!files.includes("samples") && !zips.length) continue;

  test(`${dir.name} tutorial examples, package and ZIP agree`, () => {
    assert.equal(zips.length, 1, "Expected one .ocf.zip");
    const samples = join(path, "samples");
    const zip = join(path, zips[0]);
    for (const target of [samples, zip]) {
      const { status, stderr } = run(["validate", target, ...schema]);
      assert.equal(status, 0, stderr);
    }

    const entries = unzipSync(readFileSync(zip));
    assert.deepEqual(Object.keys(entries).sort(), readdirSync(samples).sort());
    const records = Object.entries(entries).flatMap(([name, bytes]) => {
      const source = readFileSync(join(samples, name));
      assert.ok(source.equals(bytes), name + " differs from samples/" + name);
      const { items, issuer } = JSON.parse(source);
      return items ?? issuer;
    });

    for (const page of files.filter((file) => file.endsWith(".md"))) {
      const text = readFileSync(join(path, page), "utf8");
      for (const [, json] of text.matchAll(/^```json\r?\n([\s\S]*?)^```/gm)) {
        const example = JSON.parse(json);
        const record = records.find(
          (r) => r.object_type === example.object_type && r.id === example.id
        );
        assert.deepEqual(example, record, page + " example " + example.id);
      }
    }
  });
}
