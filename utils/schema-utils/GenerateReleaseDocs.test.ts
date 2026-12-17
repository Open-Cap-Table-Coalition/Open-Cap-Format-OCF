import { afterAll, beforeAll, describe, expect, it } from "@jest/globals";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import { dirname, join, resolve, sep } from "node:path";

import { release_url } from "./Constants.js";
import { readSchemaFiles, type SchemaFile } from "./Loaders.js";
import { schemaProblems } from "./OcfValidator.js";
import { main_schema_base, rebaseRefs } from "./RefRebase.js";

const TAG = "9.9.9";
const base = `${release_url}/${TAG}/`;

// The command rewrites ./schema in place, so it runs only in these folders, each
// with a schema/ of its own. Under build/, it finds node_modules and tsconfig.json.
const root = resolve("build", "release-docs-test");
const fixture = join(root, "fixture");
const copy = join(root, "copy");
const script = resolve("utils/schema-utils/GenerateReleaseDocs.ts");
const clean = () => fs.rmSync(root, { recursive: true, force: true });
beforeAll(clean);
afterAll(clean);

const run = (cwd: string) => {
  if (!cwd.startsWith(root + sep))
    throw new Error(`${cwd} is not a test folder`);
  const NODE = ["--loader", "ts-node/esm", "--no-warnings"];
  const args = [...NODE, script, "generate-release-docs", "-v", "--tag", TAG];
  return spawnSync(process.execPath, args, { cwd, encoding: "utf8" });
};

// The command exits with 0 when it fails, and says so only with -v. A run that
// finished prints this last.
const expectCompleted = (found: ReturnType<typeof run>) => {
  expect(found).toMatchObject({ status: 0, stderr: "" });
  expect(found.stdout.trimEnd().split(/\r?\n/).at(-1)).toBe(
    "GENERATE RELEASE DOCS COMPLETE -------------"
  );
};

const at = (path: string) => main_schema_base + path;
const schema = (path: string, rest: object) => ({
  $schema: "http://json-schema.org/draft-07/schema",
  $id: at(path),
  ...rest,
});

describe("generate-release-docs", () => {
  describe("in a folder with a few schemas", () => {
    // Shaped as /schema is: an object that extends the Object primitive, an enum
    // used by a property and by an array's items, and a versioned object, whose
    // name has two dots. No schema in /schema has a $ref to another host or a
    // file that is not a schema, so the ones here are made up.
    const OBJECT = "primitives/objects/Object.schema.json";
    const ENUM = "enums/StakeholderRelationshipType.schema.json";
    const STAKEHOLDER = "objects/Stakeholder.schema.json";
    const VESTING = "objects/versions/VestingTerms.v1.schema.json";
    const elsewhere = "https://example.com/schema/types/Url.schema.json";
    const extend = { allOf: [{ $ref: at(OBJECT) }] };
    const files = {
      [OBJECT]: schema(OBJECT, {
        type: "object",
        properties: { id: { type: "string" } },
        required: ["id"],
      }),
      [ENUM]: schema(ENUM, { type: "string", enum: ["ADVISOR", "OTHER"] }),
      [STAKEHOLDER]: schema(STAKEHOLDER, {
        type: "object",
        ...extend,
        properties: {
          current_relationship: { $ref: at(ENUM) },
          current_relationships: { type: "array", items: { $ref: at(ENUM) } },
          website: { $ref: elsewhere },
        },
      }),
      [VESTING]: schema(VESTING, { type: "object", ...extend }),
    };
    // Not a schema, as its name does not end in .schema.json, but it names one.
    const NOTES = "objects/Notes.json";
    const notes = JSON.stringify({
      $id: at(NOTES),
      properties: { stakeholder: { $ref: at(STAKEHOLDER) } },
    });
    let found: ReturnType<typeof run>;
    const read = (path: string) =>
      JSON.parse(fs.readFileSync(join(fixture, "schema", path), "utf8"));

    beforeAll(() => {
      for (const [path, json] of Object.entries(files)) {
        fs.mkdirSync(dirname(join(fixture, "schema", path)), {
          recursive: true,
        });
        fs.writeFileSync(join(fixture, "schema", path), JSON.stringify(json));
      }
      fs.writeFileSync(join(fixture, "schema", NOTES), notes);
      found = run(fixture);
    }, 120_000);

    it("exits with 0 and completes", () => expectCompleted(found));

    it("sets each $id to the release URL and the path under schema/", async () => {
      const written = await readSchemaFiles(false, join(fixture, "schema"));
      const ids = Object.fromEntries(
        written.map((f) => [f.path, f.schema.$id])
      );
      expect(ids).toEqual({
        [OBJECT]: `${release_url}/9.9.9/primitives/objects/Object.schema.json`,
        [ENUM]: `${release_url}/9.9.9/enums/StakeholderRelationshipType.schema.json`,
        [STAKEHOLDER]: `${release_url}/9.9.9/objects/Stakeholder.schema.json`,
        [VESTING]: `${release_url}/9.9.9/objects/versions/VestingTerms.v1.schema.json`,
      });
    });

    it("rebases each $ref to a schema onto the release, and leaves another $ref as it is", () => {
      const extended = [{ $ref: `${base}${OBJECT}` }];
      expect(read(STAKEHOLDER)).toEqual({
        ...files[STAKEHOLDER],
        $id: `${base}${STAKEHOLDER}`,
        allOf: extended,
        properties: {
          current_relationship: { $ref: `${base}${ENUM}` },
          current_relationships: {
            type: "array",
            items: { $ref: `${base}${ENUM}` },
          },
          website: { $ref: elsewhere },
        },
      });
      expect(read(VESTING).allOf).toEqual(extended);
    });

    it("changes nothing but the $id in a schema with no $ref", () => {
      expect(read(ENUM)).toEqual({ ...files[ENUM], $id: `${base}${ENUM}` });
    });

    it("leaves a file that is not a schema as it was", () => {
      const path = join(fixture, "schema", NOTES);
      expect(fs.readFileSync(path, "utf8")).toBe(notes);
    });
  });

  describe("in a copy of /schema", () => {
    let found: ReturnType<typeof run>;
    let originals: SchemaFile[];
    let released: SchemaFile[];

    beforeAll(async () => {
      fs.cpSync("schema", join(copy, "schema"), { recursive: true });
      originals = await readSchemaFiles();
      found = run(copy);
      released = await readSchemaFiles(false, join(copy, "schema"));
    }, 120_000);

    it("exits with 0 and completes", () => expectCompleted(found));

    it("writes every schema with its $id and $refs on the release", () => {
      const paths = (list: SchemaFile[]) => list.map((f) => f.path).sort();
      expect(originals).not.toHaveLength(0);
      expect(paths(released)).toEqual(paths(originals));
      const rewritten = Object.fromEntries(
        released.map((f) => [f.path, f.schema])
      );
      for (const { path, schema: original } of originals)
        expect(rewritten[path]).toEqual({
          ...rebaseRefs(original, base),
          $id: base + path,
        });
    });

    it("finds nothing wrong with the schemas it wrote", () => {
      expect(schemaProblems(released.map((f) => f.schema))).toEqual([]);
    });
  });
});
