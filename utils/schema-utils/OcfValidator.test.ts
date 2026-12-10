import { beforeAll, describe, expect, it } from "@jest/globals";

import { readSchemas } from "./Loaders.js";
import { ocfAjv, schemaProblems } from "./OcfValidator.js";
import { release_url } from "./Constants.js";
import { main_schema_base, rebaseRefs } from "./RefRebase.js";
import type { RawSchemaJson } from "./SchemaComposer.js";

const STAKEHOLDER = "objects/Stakeholder.schema.json";

describe("schemaProblems", () => {
  let schemas: RawSchemaJson[];
  // The schemas of /schema, with one of them changed.
  const changed = (path: string, change: (schema: RawSchemaJson) => void) =>
    schemas.map((schema) => {
      if (schema.$id !== main_schema_base + path) return schema;
      const copy = structuredClone(schema);
      change(copy);
      return copy;
    });

  beforeAll(async () => {
    schemas = await readSchemas();
  });

  it("finds nothing wrong with /schema", () => {
    expect(schemaProblems(schemas)).toEqual([]);
  });

  // Ajv accepts this schema, and validates data against it. Only the
  // conventions say OCF does not write a requirement this way.
  it("reports a schema that is valid JSON Schema and breaks an approved pattern", () => {
    const problems = schemaProblems(
      changed(STAKEHOLDER, (schema) => {
        schema.if = { required: ["name"] };
        schema.then = { required: ["issuer_assigned_id"] };
      })
    );
    expect(problems).toHaveLength(2);
    expect(problems[0]).toMatch(/^objects\/Stakeholder\.schema\.json#\/if: /);
    expect(problems[1]).toMatch(/^objects\/Stakeholder\.schema\.json#\/then: /);
  });

  it("reports a $ref no schema answers, as a pattern and as a schema that does not compile", () => {
    const problems = schemaProblems(
      changed(STAKEHOLDER, (schema) => {
        schema.properties!.name.$ref = main_schema_base + "types/Nope.json";
      })
    );
    expect(problems).toContainEqual(
      expect.stringMatching(/Stakeholder\.schema\.json#.* does not resolve$/)
    );
    expect(problems).toContainEqual(
      expect.stringMatching(
        /objects\/Stakeholder\.schema\.json does not compile: can't resolve reference .*types\/Nope\.json/
      )
    );
    // A file schema that holds the stakeholder does not compile either.
    expect(problems).toContainEqual(
      expect.stringMatching(/files\/StakeholdersFile\.schema\.json does not/)
    );
  });

  // docs:generate-release renames every schema for the release, and the
  // release branch is then checked with the same command.
  describe("on a release branch", () => {
    const base = `${release_url}/9.9.9/`;
    const released = (from: RawSchemaJson[]) =>
      from.map((schema) => ({
        ...rebaseRefs(schema, base),
        $id: schema.$id.replace(main_schema_base, base),
      }));

    it("finds nothing wrong with /schema", () => {
      expect(schemaProblems(released(schemas))).toEqual([]);
    });

    it("reports a broken pattern as it does on main", () => {
      const problems = schemaProblems(
        released(
          changed(STAKEHOLDER, (schema) => {
            schema.properties!.name.type = "object";
          })
        )
      );
      expect(problems).toHaveLength(1);
      expect(problems[0]).toMatch(
        /^objects\/Stakeholder\.schema\.json#\/properties\/name\/type: /
      );
    });
  });

  it("reports a schema that is not valid JSON Schema", () => {
    expect(
      schemaProblems(
        changed(STAKEHOLDER, (schema) => {
          (schema as { required: unknown }).required = "name";
        })
      )
    ).toContainEqual(
      expect.stringMatching(/^the schemas do not load: schema is invalid: /)
    );
  });
});

describe("ocfAjv", () => {
  it("knows OCF's formats and annotation keywords", () => {
    const schema = {
      $id: "test://A",
      type: "string",
      format: "date",
      "x-ocf-stability": "alpha",
    };
    const validate = ocfAjv([schema]).getSchema("test://A")!;
    expect(validate("2026-01-31")).toBe(true);
    expect(validate("31 January")).toBe(false);
  });

  // Ajv checks a keyword's value when it compiles the schema that holds it,
  // which is why schemaProblems compiles every schema.
  it.each([
    ["x-ocf-stability", "shaky"],
    ["x-ocf-version-dispatcher", "yes"],
  ])("rejects %s: %j when the schema is compiled", (keyword, value) => {
    const ajv = ocfAjv([{ $id: "test://A", type: "string", [keyword]: value }]);
    expect(() => ajv.getSchema("test://A")).toThrow(keyword);
  });
});
