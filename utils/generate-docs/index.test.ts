import { afterAll, beforeAll, expect, it } from "@jest/globals";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import { join, resolve } from "node:path";

import { main_schema_base } from "../schema-utils/RefRebase.js";

// The command replaces the docs of the repository its own file is in, so a copy
// of it runs here. Under build/, it finds node_modules and tsconfig.json.
const root = resolve("build", "docs-generate-test");
const clean = () => fs.rmSync(root, { recursive: true, force: true });
beforeAll(() => {
  clean();
  for (const dir of ["utils/generate-docs", "utils/schema-utils"])
    fs.cpSync(dir, join(root, dir), {
      recursive: true,
      filter: (path) => !path.endsWith(".test.ts"),
    });
  for (const dir of ["schema/types", "samples", "docs/supplemental"])
    fs.mkdirSync(join(root, dir), { recursive: true });
  const label = {
    $id: `${main_schema_base}types/Label.schema.json`,
    title: "Type - Label",
    description: "A label",
    type: "object",
    properties: { text: { type: "string", pattern: "[^\t\n]" } },
  };
  fs.writeFileSync(
    join(root, "schema/types/Label.schema.json"),
    JSON.stringify(label)
  );
});
afterAll(clean);

it("docs:generate exits with 0 and writes a pattern's line break as an escape", () => {
  const NODE = ["--loader", "ts-node/esm", "--no-warnings"];
  const args = [...NODE, join(root, "utils/generate-docs/index.ts")];
  const found = spawnSync(process.execPath, args, {
    cwd: root,
    encoding: "utf8",
  });

  expect(found).toMatchObject({ status: 0, stderr: "" });
  expect(found.stdout).toBe(`Writing to:  ${root}\nFinished. ${root}\n`);
  const page = join(root, "docs/schema_markdown/schema/types/Label.md");
  expect(fs.readFileSync(page, "utf8")).toContain("_Pattern: `[^\\t\\n]`_");
}, 60_000);
