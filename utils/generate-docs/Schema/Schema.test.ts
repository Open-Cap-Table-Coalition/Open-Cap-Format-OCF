import { jest } from "@jest/globals";
import path from "node:path";

import Schema, { REPO_ROOT } from "./Schema.js";
import SchemaWriter from "./SchemaWriter.js";
import { FileSchemaNodeJson } from "./SchemaNode/File.js";
import {
  getOcfFilepaths,
  readJson,
  readSchemas,
} from "../../schema-utils/Loaders.js";
import { applyExperimentalMode } from "../../schema-utils/SchemaComposer.js";

const FILE_SCHEMA_JSON_FIXTURE: FileSchemaNodeJson = {
  $id: "https://raw.githubusercontent.com/Open-Cap-Table-Coalition/Open-Cap-Format-OCF/main/schema/files/test_file",
  title: "Test Title",
  description: "This is a test fixture exemplifying a File schema from OCF",
  type: "object",
  allOf: [{ $ref: "foo" }],
  properties: {
    items: {
      $ref: "https://raw.githubusercontent.com/Open-Cap-Table-Coalition/Open-Cap-Format-OCF/main/schema/files/test_file",
    },
    file_type: { const: "OCF_TEST_FILE" },
  },
  required: ["foo"],
};

describe("Schema", () => {
  describe(".generateDocs", () => {
    // generateDocs empties and rewrites docs/schema_markdown, so the writer is
    // replaced; what it is handed is what the loaders produced.
    const generated = async (
      ...mode: Parameters<typeof Schema.generateDocs>
    ) => {
      const write = jest.spyOn(SchemaWriter, "write").mockResolvedValue();
      await Schema.generateDocs(...mode);
      expect(write).toHaveBeenCalledTimes(1);
      const [output, schema] = write.mock.calls[0];
      expect(output).toBe(REPO_ROOT);
      return schema;
    };
    const schemasDir = path.join(REPO_ROOT, "schema");
    const nodeIds = (schema: Schema) =>
      schema.schemaNodes.map((node) => node.id()).sort();
    const idsOf = (schemas: { $id: string }[]) =>
      schemas.map(({ $id }) => $id).sort();

    afterEach(() => jest.restoreAllMocks());

    it("hands the writer every schema of /schema and the items of every sample", async () => {
      const schema = await generated();

      expect(nodeIds(schema)).toEqual(
        idsOf(await readSchemas(false, schemasDir))
      );

      const samples = await Promise.all(
        (await getOcfFilepaths(path.join(REPO_ROOT, "samples"))).map(readJson)
      );
      const stakeholders = samples
        .flatMap((sample) => sample.items ?? [])
        .filter((item) => item.object_type === "STAKEHOLDER");
      expect(stakeholders.length).toBeGreaterThan(0);
      expect(
        schema.examples.findExampleItemsByObjectTypes(["STAKEHOLDER"])
      ).toEqual(stakeholders);
    });

    it("hands the writer the schemas the experimental mode selects", async () => {
      const all = await readSchemas(false, schemasDir);
      const selected = idsOf(applyExperimentalMode(all, "none"));
      expect(selected.length).toBeLessThan(all.length);

      expect(nodeIds(await generated("none"))).toEqual(selected);
    });
  });

  describe("#findSchemaNodeById", () => {
    it("return the SchemaNode matching the given `id`", () => {
      const schema = new Schema([FILE_SCHEMA_JSON_FIXTURE]);

      const actual = schema.findSchemaNodeById(
        "https://raw.githubusercontent.com/Open-Cap-Table-Coalition/Open-Cap-Format-OCF/main/schema/files/test_file"
      );

      expect(actual?.id()).toEqual(
        "https://raw.githubusercontent.com/Open-Cap-Table-Coalition/Open-Cap-Format-OCF/main/schema/files/test_file"
      );
    });
  });

  describe("#findSchemaNodeBySchemaRelativeId", () => {
    it("return the SchemaNode matching the given `partial id`", () => {
      const schema = new Schema([FILE_SCHEMA_JSON_FIXTURE]);

      const actual = schema.findSchemaNodeBySchemaRelativeId("files/test_file");

      expect(actual?.id()).toEqual(
        "https://raw.githubusercontent.com/Open-Cap-Table-Coalition/Open-Cap-Format-OCF/main/schema/files/test_file"
      );
    });
  });

  describe("#filterSchemaNodesByParentType", () => {
    it("return the SchemaNode matching the given `id`", () => {
      const schema = new Schema([FILE_SCHEMA_JSON_FIXTURE]);

      const actual = schema.filterSchemaNodesByParentType("files");

      expect(actual).toHaveLength(1);
    });
  });
});
