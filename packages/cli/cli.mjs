#!/usr/bin/env node
import { stat } from "node:fs/promises";
import {
  checkExtensionOptions,
  exportRecords,
  verifyDirectory,
  writePackage,
} from "./lib/export.mjs";
import { parseArgs } from "node:util";
import { catalog, loadSchemas } from "./lib/schema.mjs";
import { records } from "./lib/input.mjs";
import {
  addRecord,
  checkNew,
  isZip,
  listRecords,
  withPackage,
} from "./lib/package.mjs";
import { prompted, skeleton } from "./lib/prompt.mjs";

const help = `ocf describe TYPE
ocf object TYPE [--in FILE|-]
ocf export FILE|DIR|- --issuer FILE --as-of YYYY-MM-DD --out DIR
ocf validate FILE|DIR|ZIP|- [--format json|jsonl]
ocf init DIR|ZIP --as-of YYYY-MM-DD [--issuer FILE]
ocf list DIR|ZIP [--type TYPE]
ocf add DIR|ZIP TYPE [--in FILE|-]
ocf template TYPE
Schema source: --schema-dir DIR | --ocf-version VERSION | --schema-ref BRANCH|TAG|SHA
Extension checks, for validate DIR only: --include-extensions [--accepted-only]
Extension registry: --registry-ref BRANCH|TAG|SHA (default: main) | --registry-dir DIR
Options: --json (structured errors), --help`;

const directoryOnly =
  "--include-extensions applies only to validating a directory";
let resolvedSha, registrySha;
// The one object in a file or stdin, given the object type.
async function oneObject(file, format, type) {
  const rows = await records(file, format);
  if (rows.length !== 1) throw new Error("Expected one object");
  const [{ data, source }] = rows;
  if (!data || typeof data !== "object" || Array.isArray(data))
    throw new Error(source + " expected an object");
  if (Object.hasOwn(data, "object_type") && data.object_type !== type)
    throw new Error(source + " /object_type conflicts with " + type);
  return { data: { ...data, object_type: type }, source };
}

async function main() {
  const {
    values,
    positionals: [command, ...args],
  } = parseArgs({
    allowPositionals: true,
    options: {
      issuer: { type: "string" },
      "as-of": { type: "string" },
      out: { type: "string" },
      in: { type: "string" },
      type: { type: "string" },
      format: { type: "string" },
      "ocf-version": { type: "string" },
      "schema-ref": { type: "string" },
      "schema-dir": { type: "string" },
      "include-extensions": { type: "boolean" },
      "accepted-only": { type: "boolean" },
      "registry-dir": { type: "string" },
      "registry-ref": { type: "string" },
      json: { type: "boolean" },
      help: { type: "boolean", short: "h" },
    },
  });
  if (values.help) {
    console.log(help);
    return;
  }
  // Each command takes one positional argument; add takes two.
  const commands = /^(describe|object|export|validate|init|list|add|template)$/;
  if (!commands.test(command) || args.length !== (command === "add" ? 2 : 1))
    throw new Error(help);
  const [target, type] = args;
  const extensionOptions = {
    includeExtensions: values["include-extensions"],
    acceptedOnly: values["accepted-only"],
    registryDir: values["registry-dir"],
    registryRef: values["registry-ref"],
  };
  if (values["registry-dir"] === "")
    throw new Error("--registry-dir needs a directory");
  if (values["registry-ref"] === "")
    throw new Error("--registry-ref needs a branch, tag, or SHA");
  checkExtensionOptions(extensionOptions);
  if (values["include-extensions"] && command !== "validate")
    throw new Error(directoryOnly);
  const schemas = catalog(
    await loadSchemas(values, (sha) => {
      resolvedSha = sha;
    })
  );
  if (command === "template") {
    // object_type is the type asked for, also for a type with two names.
    const record = {
      ...skeleton(schemas.describe(target)),
      object_type: target,
    };
    console.log(JSON.stringify(record, null, 2));
    return;
  }
  if (command === "describe") {
    console.log(JSON.stringify(schemas.describe(target), null, 2));
    return;
  }
  if (command === "object") {
    const { data, source } = await oneObject(
      values.in ?? "-",
      values.format,
      target
    );
    schemas.validate(data, source);
    console.log(JSON.stringify(data));
    return;
  }
  if (command === "export") return exportRecords(target, values, schemas);
  if (command === "init") {
    const asOf = values["as-of"];
    if (!asOf) throw new Error("init requires --as-of YYYY-MM-DD");
    // Checked before any question is asked, so no answer is lost.
    await checkNew(target);
    const issuer = values.issuer
      ? (await oneObject(values.issuer, "json", "ISSUER")).data
      : await prompted(schemas.describe("ISSUER"), "/issuer", {
          object_type: "ISSUER",
        });
    return withPackage(
      target,
      (dir) => writePackage(dir, { issuer, asOf, rows: [] }, schemas),
      { save: true, create: true }
    );
  }
  if (command === "list") {
    // An unknown type is an error, not an empty list.
    if (values.type !== undefined) schemas.describe(values.type);
    return withPackage(target, (dir) => listRecords(dir, schemas, values.type));
  }
  if (command === "add") {
    const schema = schemas.describe(type);
    let added;
    const read = async () =>
      (added =
        values.in === undefined
          ? {
              data: await prompted(schema, "", { object_type: type }),
              source: type,
            }
          : await oneObject(values.in, values.format, type));
    const warnings = await withPackage(
      target,
      (dir) => addRecord(dir, schemas, read),
      { save: true }
    );
    console.log(JSON.stringify(added.data));
    return warnings;
  }
  const reportCommit = (sha) => {
    registrySha = sha;
  };
  if (target !== "-" && (await stat(target)).isDirectory())
    return verifyDirectory(target, schemas, {
      ...extensionOptions,
      reportCommit,
    });
  if (isZip(target))
    return withPackage(target, (dir) =>
      verifyDirectory(dir, schemas, { ...extensionOptions, reportCommit })
    );
  if (values["include-extensions"]) throw new Error(directoryOnly);
  for (const { data, source } of await records(target, values.format)) {
    if (data?.file_type) schemas.checkFile(data.file_type, data, source);
    else schemas.validate(data, source);
  }
}

main()
  .then((warnings = []) => {
    const json = process.argv.includes("--json");
    if (json && (resolvedSha || registrySha || warnings.length))
      console.error(
        JSON.stringify({
          schemaCommit: resolvedSha,
          registryCommit: registrySha,
          warnings: warnings.length
            ? warnings.map((message) => ({ message }))
            : undefined,
        })
      );
    if (json) return;
    if (resolvedSha) console.error("Schema commit " + resolvedSha);
    if (registrySha) console.error("Registry commit " + registrySha);
    for (const warning of warnings) console.error("Warning: " + warning);
  })
  .catch((error) => {
    console.error(
      process.argv.includes("--json")
        ? JSON.stringify({
            schemaCommit: resolvedSha,
            registryCommit: registrySha,
            errors: error.errors ?? [{ message: error.message }],
          })
        : [
            resolvedSha && "Schema commit " + resolvedSha,
            registrySha && "Registry commit " + registrySha,
            error.message,
          ]
            .filter(Boolean)
            .join("\n")
    );
    process.exitCode = 1;
  });
