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

it("the warrants package adds the page's six records to the options package", async () => {
  const dir = "docs/tutorials/warrants";
  const text = await readFile(join(dir, "Warrants.md"), "utf8");
  const commands =
    /^ocf add warrants\.ocf\.zip (\w+) --in - <<'EOF'\r?\n([\s\S]*?)^EOF$/gm;
  const added = [...text.matchAll(commands)].map(([, object_type, json]) => ({
    ...JSON.parse(json),
    object_type,
  }));
  expect(added).toHaveLength(6);

  const options = await sampleRecords("docs/tutorials/options");
  const warrants = await sampleRecords(dir);
  const byId = (a: { id: string }, b: { id: string }) =>
    a.id.localeCompare(b.id);
  expect(warrants.sort(byId)).toEqual([...options, ...added].sort(byId));
});
