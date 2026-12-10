import { afterAll, beforeAll, describe, expect, it } from "@jest/globals";
import { spawnSync } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

describe("validate-ocf-directory", () => {
  let dir: string;

  beforeAll(async () => {
    dir = await mkdtemp(join(tmpdir(), "ocf-validate-"));
    await writeFile(join(dir, "Broken.ocf.json"), '{\n  "file_type": }');
    const file = JSON.parse(
      (await readFile("samples/Stakeholders.ocf.json")).toString()
    );
    file.items[0]["nick\nname"] = "Bo";
    await writeFile(join(dir, "Wrong.ocf.json"), JSON.stringify(file));
  });
  afterAll(() => rm(dir, { recursive: true }));

  // A file that cannot be read does not stop the files after it, and neither
  // its JSON nor a property name breaks a problem over two lines.
  it.each([[[]], [["--test"]]])(
    "reports each file's problems on a line of their own and exits with 1 %j",
    (flags) => {
      const { status, stdout } = spawnSync(
        process.execPath,
        [
          ...["--loader", "ts-node/esm", "--no-warnings"],
          ...["utils/validate.mjs", "validate-ocf-directory", "-p", dir],
          ...flags,
        ],
        { encoding: "utf8" }
      );
      expect(status).toBe(1);
      const problems = stdout.split("\n").filter((l) => l.startsWith("\t\t"));
      expect(problems.sort()).toEqual([
        expect.stringMatching(/Broken\.ocf\.json: .*\{\\n {2}"file_type": \}/),
        `\t\t${dir}/Wrong.ocf.json#/items/0/nick\\nname: must NOT have additional properties`,
      ]);
      expect(stdout.includes("::error::")).toBe(flags.length > 0);
    },
    60_000
  );
});
