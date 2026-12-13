import { afterAll, beforeAll, describe, expect, it } from "@jest/globals";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import { join, resolve } from "node:path";

import { getSchemaFilepaths, readJson } from "./Loaders.js";

const out = resolve("build", "compose-test");
afterAll(() => fs.rmSync(out, { recursive: true, force: true }));

const compose = (...flags: string[]) => {
  fs.rmSync(out, { recursive: true, force: true });
  const script = resolve("utils/schema-utils/ComposeSchemas.ts");
  const args = ["--loader", "ts-node/esm", "--no-warnings", script];
  return spawnSync(process.execPath, [...args, "--out", out, ...flags], {
    encoding: "utf8",
  });
};
const written = (path: string) => readJson(join(out, `${path}.schema.json`));

describe("ComposeSchemas.ts", () => {
  let status: number | null;

  describe("compose", () => {
    beforeAll(() => {
      ({ status } = compose());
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
      ({ status } = compose("--dereference"));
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
});
