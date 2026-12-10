import { afterAll, beforeAll, describe, expect, it } from "@jest/globals";
import { spawnSync } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

describe("utils/validate.mjs", () => {
  let dir: string;
  // What a command printed, the problems it reported, and its exit status.
  const run = (...args: string[]) => {
    const { status, stdout } = spawnSync(
      process.execPath,
      ["--loader", "ts-node/esm", "utils/validate.mjs", ...args],
      { encoding: "utf8" }
    );
    const lines = stdout.split(/\r?\n/).filter((l) => l.startsWith("\t\t"));
    return { status, stdout, problems: lines.sort() };
  };

  beforeAll(async () => {
    dir = await mkdtemp(join(tmpdir(), "ocf-validate-"));
    const sample = (await readFile("samples/Stakeholders.ocf.json")).toString();
    const write = (name: string, change: (items: any[]) => void) => {
      const file = JSON.parse(sample);
      change(file.items);
      return writeFile(join(dir, name), JSON.stringify(file));
    };
    await writeFile(join(dir, "Broken.ocf.json"), '{\n  "file_type": }');
    await write("Wrong.ocf.json", (items) => (items[0]["nick\nname"] = "Bo"));
    // Not named .ocf.json, so the directory command passes it by.
    await write("Two.json", (items) => {
      delete items[0].name;
      delete items[0].stakeholder_type;
    });
  });
  afterAll(() => rm(dir, { recursive: true }));

  // A file that cannot be read does not stop the files after it, and neither
  // its JSON nor a property name breaks a problem over two lines.
  it.each([[[]], [["--test"]]])(
    "validate-ocf-directory reports each file's problems on a line of their own and exits with 1 %j",
    (flags) => {
      const found = run("validate-ocf-directory", "-p", dir, ...flags);
      expect(found.status).toBe(1);
      const wrong = resolve(dir, "Wrong.ocf.json");
      expect(found.problems).toEqual([
        expect.stringMatching(/Broken\.ocf\.json: .*\{\\n {2}"file_type": \}/),
        `\t\t${wrong}#/items/0/nick\\nname: must NOT have additional properties`,
      ]);
      expect(found.stdout.includes("::error::")).toBe(flags.length > 0);
    },
    60_000
  );

  // Every command ends in finish(), which keeps each problem on one line.
  it("validate-ocf-schema reports a folder it cannot read and exits with 1 without --test", () => {
    const found = run("validate-ocf-schema", "-p", join(dir, "no\nsuch"));
    const problems = [expect.stringContaining("no\\nsuch")];
    expect(found).toMatchObject({ status: 1, problems });
  }, 60_000);

  it("validate-ocf-file-instance reports a record's first error, or each of them with -a, and exits with 1", () => {
    const command = ["validate-ocf-file-instance", "-p", join(dir, "Two.json")];
    const name = expect.stringContaining("/items/0/name: ");
    const type = expect.stringContaining("/items/0/stakeholder_type: ");
    expect(run(...command)).toMatchObject({ status: 1, problems: [name] });
    expect(run(...command, "-a")).toMatchObject({
      status: 1,
      problems: [name, type],
    });
  }, 60_000);
});
