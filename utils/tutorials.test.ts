import { expect, it } from "@jest/globals";
import { readFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { getOcfFilepaths, readJson } from "./schema-utils/Loaders.js";

it.each(["quickstart/Issuance.md", "options/Options.md"])(
  "%s shows the records in its sample package",
  async (page) => {
    const path = join("docs/tutorials", page);
    const text = await readFile(path, "utf8");
    const files = await getOcfFilepaths(join(dirname(path), "samples"));
    const data = await Promise.all(files.map(readJson));
    const records = data.flatMap(({ items, issuer }) => items ?? issuer);

    expect.hasAssertions();
    for (const [, json] of text.matchAll(/^```json\r?\n([\s\S]*?)^```/gm))
      expect(records).toContainEqual(JSON.parse(json));
  }
);
