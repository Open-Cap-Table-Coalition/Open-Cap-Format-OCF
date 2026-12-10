#!/usr/bin/env node
/**
 * `npm run schema:gen-types -- --out <file.ts> [--prefix OCF] [--no-descriptions] [--include-primitives] [--fail-on-warnings]`
 *
 * Walks every `.schema.json` under `/schema` and emits a single, self-contained
 * TypeScript module declaring a named type for every OCF schema (see
 * `TypeScriptGenerator`). `$ref`s become references to the corresponding named
 * types, so the output mirrors the OCF schema graph.
 *
 * Use this to give downstream TypeScript consumers first-class, IDE-friendly
 * OCF types without hand-maintaining them.
 */
import { runTypeGenerator } from "./TypeGenCli.js";
import { generateTypeScript } from "./TypeScriptGenerator.js";

runTypeGenerator({
  language: "TypeScript",
  extension: ".ts",
  prefix: {
    default: "OCF",
    describe:
      "Prefix for every generated type name (keeps names clear of TS/DOM globals).",
  },
  descriptions: "JSDoc",
  options: {
    "include-primitives": {
      describe:
        "Emit the abstract primitive base schemas too. Off by default: they are inheritance-only bases, flattened into every concrete type, and referenced by nothing.",
      type: "boolean",
      default: false,
    },
  },
  generate: (schemas, options, argv) =>
    generateTypeScript(schemas, {
      ...options,
      includePrimitives: argv.includePrimitives as boolean | undefined,
    }),
});
