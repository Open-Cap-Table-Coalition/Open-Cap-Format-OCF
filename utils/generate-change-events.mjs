import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { isDeepStrictEqual, parseArgs } from "node:util";
import prettier from "prettier";
import { readSchemas, SCHEMA_DIR } from "./schema-utils/Loaders.js";
import { rebaseToMain } from "./schema-utils/RefRebase.js";
import { modification } from "./schema-utils/Modification.js";
import { buildSchemaRegistry } from "./schema-utils/SchemaComposer.js";
import { schemaPath } from "./schema-utils/SchemaIds.js";

const { values } = parseArgs({ options: { test: { type: "boolean" } } });
const input = await readSchemas();
const schemas = buildSchemaRegistry(
  values.test ? input.map(rebaseToMain) : input
);
const events = [
  modification(schemas, "StockClass", ["name", "votes_per_share"]),
  modification(schemas, "StockPlan", ["plan_name"]),
];

for (const event of events) {
  const file = join(SCHEMA_DIR, schemaPath(event.$id));
  const existing = schemas[event.$id];
  // The copyright hook maintains this field on every schema.
  if (existing?.$comment) event.$comment = existing.$comment;
  if (values.test) {
    if (!isDeepStrictEqual(existing, event)) {
      console.error(`${file} is stale. Run npm run schema:gen-change-events`);
      process.exitCode = 1;
    }
  } else {
    await writeFile(
      file,
      await prettier.format(JSON.stringify(event, null, 2), { filepath: file })
    );
  }
}
