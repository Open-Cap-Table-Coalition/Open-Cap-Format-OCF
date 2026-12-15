import { describe, expect, it } from "@jest/globals";
import { spawnSync } from "node:child_process";
import { cp, mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { readJson, readSchemas } from "./Loaders.js";
import { modification } from "./Modification.js";
import { main_schema_base } from "./RefRebase.js";
import { buildSchemaRegistry } from "./SchemaComposer.js";

describe("modification", () => {
  it("keeps inherited constraints and references, without importing the target's rules", async () => {
    const schemas = buildSchemaRegistry(await readSchemas());
    const target =
      schemas[main_schema_base + "objects/Stakeholder.schema.json"];
    const parent = main_schema_base + "primitives/objects/Contact.schema.json";
    const code = { type: "string", pattern: "^[A-Z]+$" };
    schemas[parent] = { $id: parent, properties: { code } };
    target.allOf!.push({ $ref: parent });
    target.properties!.code = {};
    const event = modification(schemas, "Stakeholder", ["code", "addresses"]);
    expect(event.properties!.code).toEqual(code);
    expect(event.properties!.addresses).toEqual(target.properties!.addresses);
    expect(event.properties).not.toHaveProperty("name");
    expect(event.required).toEqual(["stakeholder_id"]);
    expect(event.properties!.object_type).toEqual({
      const: "CE_STAKEHOLDER_ATTRIBUTE",
    });
  });

  it("rejects empty, unknown, reserved and repeated selections", async () => {
    const schemas = buildSchemaRegistry(await readSchemas());
    for (const fields of [
      [],
      ["missing"],
      ["id"],
      ["comments"],
      ["name", "name"],
    ])
      expect(() => modification(schemas, "StockClass", fields)).toThrow(
        /StockClass/
      );
  });
});

const run = (cwd: string, ...args: string[]) =>
  spawnSync(
    process.execPath,
    [
      "--loader",
      "ts-node/esm",
      "--no-warnings",
      resolve("utils/generate-change-events.mjs"),
      ...args,
    ],
    { cwd, encoding: "utf8" }
  );

it("keeps the checked-in events in sync with their targets", () => {
  expect(run(".", "--test")).toMatchObject({ status: 0, stderr: "" });
}, 60_000);

it("reports stale events without writing and regenerates them on request", async () => {
  await mkdir("build", { recursive: true });
  const cwd = await mkdtemp(resolve("build/change-events-"));
  try {
    const schema = join(cwd, "schema");
    await cp("schema", schema, { recursive: true });
    const source = join(schema, "objects/StockClass.schema.json");
    const file = join(
      schema,
      "objects/transactions/change_event/StockClassAttributeChangeEvent.schema.json"
    );
    const target = await readJson(source);
    const previous = await readJson(file);
    target.properties.name.minLength = 3;
    await writeFile(source, JSON.stringify(target));
    expect(run(cwd, "--test")).toMatchObject({
      status: 1,
      stderr: expect.stringMatching(/StockClassAttributeChangeEvent.*stale/),
    });
    expect(await readJson(file)).toEqual(previous);
    expect(run(cwd)).toMatchObject({ status: 0, stderr: "" });
    expect((await readJson(file)).properties.name).toEqual(
      target.properties.name
    );
  } finally {
    await rm(cwd, { recursive: true, force: true });
  }
}, 60_000);
