import { afterAll, beforeAll, describe, expect, it } from "@jest/globals";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import { join, resolve } from "node:path";

import { getSchemaFilepaths, readJson } from "./Loaders.js";

const out = resolve("build", "compose-test");
// A folder with its own small /schema. Under build/, a command run in it finds
// node_modules and tsconfig.json.
const fixture = resolve("build", "compose-test-fixture");
afterAll(() => {
  for (const dir of [out, fixture]) {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

// Runs the command in `cwd`, whose /schema it reads.
const composeIn = (cwd: string, ...flags: string[]) => {
  fs.rmSync(out, { recursive: true, force: true });
  const script = resolve("utils/schema-utils/ComposeSchemas.ts");
  const args = ["--loader", "ts-node/esm", "--no-warnings", script];
  return spawnSync(process.execPath, [...args, "--out", out, ...flags], {
    cwd,
    encoding: "utf8",
  });
};
const written = (path: string) => readJson(join(out, `${path}.schema.json`));

const writeFixture = () => {
  const id = (path: string) => `https://example.com/schema/${path}.schema.json`;
  const object = (type: string, stability?: string) => ({
    type: "object",
    properties: { object_type: { const: type } },
    ...(stability && { "x-ocf-stability": stability }),
  });
  const wrapper = (of: string, type: string) => ({
    allOf: [{ $ref: id(of) }],
    properties: { object_type: { const: type } },
  });
  const named = ["KEPT", "ISO", "OLD_EARLY", "SUPERSEDED", "OLD_SUPERSEDED"];
  const schemas = {
    "enums/ObjectType": { type: "string", enum: named },
    "enums/OptionType": { type: "string", enum: ["NSO", "ISO"] },
    "objects/Kept": object("KEPT"),
    "objects/Early": object("ISO", "alpha"),
    "objects/OldEarly": wrapper("objects/Early", "OLD_EARLY"),
    "objects/Superseded": object("SUPERSEDED", "planned_deprecation"),
    "objects/OldSuperseded": wrapper("objects/Superseded", "OLD_SUPERSEDED"),
  };
  for (const [path, schema] of Object.entries(schemas)) {
    const file = join(fixture, "schema", `${path}.schema.json`);
    fs.mkdirSync(join(file, ".."), { recursive: true });
    fs.writeFileSync(file, JSON.stringify({ $id: id(path), ...schema }));
  }
};

describe("ComposeSchemas.ts", () => {
  let status: number | null;

  describe("compose", () => {
    beforeAll(() => {
      ({ status } = composeIn("."));
    });

    it("writes no name twice in any required list", async () => {
      expect(status).toBe(0);
      const repeated: string[] = [];
      for (const path of await getSchemaFilepaths(false, out)) {
        const { required = [] } = await readJson(path);
        if (new Set(required).size !== required.length) repeated.push(path);
      }
      expect(repeated).toEqual([]);
    });
  });

  describe("compose --dereference", () => {
    beforeAll(() => {
      ({ status } = composeIn(".", "--dereference"));
    });

    it("writes a rename wrapper as the whole object under its old name", async () => {
      expect(status).toBe(0);
      const wrapper = await written(
        "objects/transactions/acceptance/PlanSecurityAcceptance"
      );
      expect(wrapper.type).toBe("object");
      expect(wrapper.additionalProperties).toBe(false);
      expect(wrapper.properties.object_type.const).toBe(
        "TX_PLAN_SECURITY_ACCEPTANCE"
      );
    });
  });

  // Each narrower build drops one of these two objects, with its old name.
  describe.each([
    ["none", "Early", ["KEPT", "SUPERSEDED", "OLD_SUPERSEDED"]],
    ["unstable", "Superseded", ["KEPT", "ISO", "OLD_EARLY"]],
  ])("compose --experimental %s", (mode, dropped, types) => {
    beforeAll(() => {
      writeFixture();
      ({ status } = composeIn(fixture, "--experimental", mode));
    });

    it("leaves out an object with its wrapper, and only their names", async () => {
      expect(status).toBe(0);
      for (const name of [dropped, `Old${dropped}`]) {
        const file = join(out, "objects", `${name}.schema.json`);
        expect(fs.existsSync(file)).toBe(false);
      }
      expect((await written("enums/ObjectType")).enum).toEqual(types);
      // ISO is also an object type here, and stays an option type.
      expect((await written("enums/OptionType")).enum).toEqual(["NSO", "ISO"]);
    });
  });
});
