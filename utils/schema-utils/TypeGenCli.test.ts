import { afterAll, describe, expect, it } from "@jest/globals";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import { join, resolve } from "node:path";

import { readSchemas } from "./Loaders.js";
import { generatePython } from "./PythonGenerator.js";
import type { RawSchemaJson } from "./SchemaComposer.js";
import { generateTypeScript } from "./TypeScriptGenerator.js";

type Generated = { source: string; typeNames: object };
type Generate = (schemas: RawSchemaJson[], options: object) => Generated;

// A folder whose /schema holds one schema, with a $ref to a schema that is not
// there and a pattern that holds a line break. Under build/, a command run in it
// finds node_modules and tsconfig.json.
const dir = resolve("build", "typegen-test");
const out = join(dir, "new", "folder", "types");
const $id = "https://example.com/schema/objects/Dangling.schema.json";
const ref = { $ref: "https://example.com/schema/types/Missing.schema.json" };
const label = { type: "string", pattern: "[^\t\n]" };
const properties = { ref, label };
const schema = JSON.stringify({ $id, type: "object", properties });
fs.mkdirSync(join(dir, "schema"), { recursive: true });
fs.writeFileSync(join(dir, "schema", "Dangling.schema.json"), schema);
afterAll(() => fs.rmSync(dir, { recursive: true }));

const NODE = ["--loader", "ts-node/esm", "--no-warnings"];
const FLAGS = ["--prefix", "X", "--no-descriptions", "--experimental", "none"];
const SET = { typePrefix: "X", includeDescriptions: false };
const NONE = { ...SET, experimental: "none" };
const TS = { ...NONE, includePrimitives: true };
const OWN = ["--include-primitives"];
const COMMANDS: [string, string, Generate, object, string[]][] = [
  ["GenerateTypes.ts", "TypeScript", generateTypeScript, TS, OWN],
  ["GeneratePythonTypes.ts", "Python", generatePython, NONE, []],
];

describe.each(COMMANDS)("%s", (script, language, generate, options, own) => {
  // Runs the command in `cwd`, whose /schema it reads, writing to a folder not yet made.
  const run = (cwd: string, ...flags: string[]) => {
    fs.rmSync(join(dir, "new"), { recursive: true, force: true });
    const args = [...NODE, resolve("utils/schema-utils", script), "--out", out];
    const spawn = { cwd, encoding: "utf8" } as const;
    const found = spawnSync(process.execPath, [...args, ...flags], spawn);
    return { ...found, written: fs.readFileSync(out, "utf8") };
  };

  it("writes to --out what the generator returns for the options it was given", async () => {
    const found = run(".", ...FLAGS, ...own, "--fail-on-warnings");
    const schemas = await readSchemas();
    const { source, typeNames } = generate(schemas, options);
    const count = Object.keys(typeNames).length;
    const stdout = `Generated ${count} ${language} types into ${out}\n`;
    const expected = { status: 0, stderr: "", stdout, written: source };
    expect(found).toMatchObject(expected);
    // Every option changes the module, so the command passed each one on.
    const drop = (option: string) => ({ ...options, [option]: undefined });
    for (const option of Object.keys(options))
      expect(generate(schemas, drop(option)).source).not.toBe(source);
  }, 120_000);

  it("writes the module and prints each warning, and exits with 1 only with --fail-on-warnings", () => {
    const [warned, failed] = [run(dir), run(dir, "--fail-on-warnings")];
    for (const found of [warned, failed]) {
      expect(found.written).toContain("Dangling");
      // Only the TypeScript module states patterns.
      expect(found.written.includes("@pattern [^\\t\\n]\n")).toBe(
        language === "TypeScript"
      );
      expect(found.stderr).toMatch(/\n1 warning\(s\) during generation:\n\t• /);
    }
    expect([warned.status, failed.status]).toEqual([0, 1]);
    expect(warned.stderr).not.toContain("--fail-on-warnings is set; failing.");
    expect(failed.stderr).toContain("--fail-on-warnings is set; failing.");
  }, 60_000);
});

describe("GeneratePythonTypes.ts on a field named for a keyword", () => {
  // A folder whose /schema holds one type with a field named `class`.
  const keywords = resolve("build", "typegen-keyword-test");
  const written = join(keywords, "ocf_types.py");
  const coin = {
    $id: "https://example.com/schema/types/Coin.schema.json",
    type: "object",
    properties: { class: { type: "string" }, value: { type: "string" } },
    required: ["class"],
  };
  fs.mkdirSync(join(keywords, "schema"), { recursive: true });
  fs.writeFileSync(
    join(keywords, "schema", "Coin.schema.json"),
    JSON.stringify(coin)
  );
  afterAll(() => fs.rmSync(keywords, { recursive: true }));

  it("writes a module that declares it in the functional form", () => {
    const script = resolve("utils/schema-utils/GeneratePythonTypes.ts");
    const found = spawnSync(
      process.execPath,
      [...NODE, script, "--out", written, "--fail-on-warnings"],
      { cwd: keywords, encoding: "utf8" }
    );
    expect(found).toMatchObject({
      status: 0,
      stderr: "",
      stdout: `Generated 1 Python types into ${written}\n`,
    });
    const module = fs.readFileSync(written, "utf8");
    expect(module).toBe(generatePython([coin]).source);
    expect(module).toContain('        "class": str,');
    expect(module).toContain(
      "class Coin(_CoinFields):\n    value: NotRequired[str]"
    );
  }, 60_000);
});
