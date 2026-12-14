import { expect, it } from "@jest/globals";
import { readFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { getOcfFilepaths, readJson } from "./schema-utils/Loaders.js";

async function sampleRecords(dir: string) {
  const files = await getOcfFilepaths(join(dir, "samples"));
  const data = await Promise.all(files.map(readJson));
  return data.flatMap(({ items, issuer }) => items ?? issuer);
}

it.each(["quickstart/Issuance.md", "options/Options.md"])(
  "%s shows the records in its sample package",
  async (page) => {
    const path = join("docs/tutorials", page);
    const text = await readFile(path, "utf8");
    const records = await sampleRecords(dirname(path));

    expect.hasAssertions();
    for (const [, json] of text.matchAll(/^```json\r?\n([\s\S]*?)^```/gm))
      expect(records).toContainEqual(JSON.parse(json));
  }
);

it.each([
  { page: "Warrants", base: "options", count: 6 },
  { page: "Convertibles", base: "warrants", count: 2 },
])(
  "The $page tutorial adds $count records to the $base package",
  async ({ page, base, count }) => {
    const name = page.toLowerCase();
    const dir = join("docs/tutorials", name);
    const text = await readFile(join(dir, page + ".md"), "utf8");
    const commands =
      /^ocf add (\S+) (\w+) --in - <<'EOF'\r?\n([\s\S]*?)^EOF$/gm;
    const added = [...text.matchAll(commands)].map(
      ([, zip, object_type, json]) => {
        expect(zip).toBe(name + ".ocf.zip");
        return { ...JSON.parse(json), object_type };
      }
    );
    expect(added).toHaveLength(count);

    const original = await sampleRecords(join("docs/tutorials", base));
    const records = await sampleRecords(dir);
    const byId = (a: { id: string }, b: { id: string }) =>
      a.id.localeCompare(b.id);
    expect(records.sort(byId)).toEqual([...original, ...added].sort(byId));
  }
);
