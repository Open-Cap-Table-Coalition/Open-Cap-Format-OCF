#!/usr/bin/env node
import { stat } from "node:fs/promises";
import {
  checkExtensionOptions,
  exportRecords,
  verifyDirectory,
} from "./lib/export.mjs";
import { parseArgs } from "node:util";
import { catalog, loadSchemas } from "./lib/schema.mjs";
import { records } from "./lib/input.mjs";
import { oneLine, updateChecksums } from "./lib/manifest.mjs";
import * as packages from "./lib/package.mjs";
import { prompted, skeleton } from "./lib/prompt.mjs";

const help = `ocf describe TYPE
ocf object TYPE [--in FILE|-]
ocf export FILE|DIR|- --issuer FILE --as-of YYYY-MM-DD --out DIR
ocf validate FILE|DIR|ZIP|- [--format json|jsonl]
ocf init DIR|ZIP --as-of YYYY-MM-DD [--issuer FILE]
ocf list DIR|ZIP [--type TYPE]
ocf add DIR|ZIP TYPE [--in FILE|-]
ocf template TYPE
ocf checksums DIR (sets the MD5 checksums its manifest lists)
Schema source: --schema-dir DIR | --ocf-version VERSION | --schema-ref BRANCH|TAG|SHA
Extension checks, for validate DIR|ZIP only: --include-extensions [--accepted-only]
Extension registry: --registry-ref BRANCH|TAG|SHA (default: main) | --registry-dir DIR
Options: --json (structured errors), --help`;

const directoryOnly =
  "--include-extensions applies only to validating a directory or ZIP";
let resolvedSha, registrySha;
async function main() {
  const {
    values,
    positionals: [command, target, ...extra],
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
  if (
    !target ||
    extra.length !== (command === "add" ? 1 : 0) ||
    !/^(describe|object|export|validate|init|list|add|template|checksums)$/.test(
      command
    )
  )
    throw new Error(help);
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
  // Reads no schemas: a checksum is of a file's bytes.
  if (command === "checksums") {
    const changed = await updateChecksums(target).catch((error) => {
      if (values.json) throw error;
      throw new Error(oneLine(error.message));
    });
    for (const filepath of changed) console.log("Updated " + oneLine(filepath));
    return;
  }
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
  async function readObject(target, file, format = values.format) {
    if (file === undefined) return prompted(schemas, target);
    const rows = await records(file, format);
    if (rows.length !== 1) throw new Error("Expected one object");
    const [{ data, source }] = rows;
    if (!data || typeof data !== "object" || Array.isArray(data))
      throw new Error(source + " expected an object");
    if (Object.hasOwn(data, "object_type") && data.object_type !== target)
      throw new Error(source + " /object_type conflicts with " + target);
    const object = { ...data, object_type: target };
    schemas.validate(object, source);
    return object;
  }
  if (command === "object") {
    const object = await readObject(target, values.in ?? "-");
    console.log(JSON.stringify(object));
    return;
  }
  if (command === "export") return exportRecords(target, values, schemas);
  const usePackage = (use) =>
    packages.withPackage(target, command, schemas, use);
  if (command === "init") {
    if (!values["as-of"]) throw new Error("init requires --as-of YYYY-MM-DD");
    const issuer = () => readObject("ISSUER", values.issuer, "json");
    return usePackage((out) =>
      exportRecords(undefined, { ...values, out }, schemas, issuer)
    );
  }
  if (command === "list") {
    if (values.type !== undefined) schemas.describe(values.type);
    return usePackage((dir) => packages.listRecords(dir, schemas, values.type));
  }
  if (command === "add") {
    const [type] = extra;
    const read = () => readObject(type, values.in);
    const { data, warnings } = await usePackage((dir, scratch) =>
      packages.addRecord(dir, schemas, type, read, scratch)
    );
    console.log(JSON.stringify(data));
    return warnings;
  }
  const archive = packages.isZip(target) && values.format === undefined;
  if (target !== "-" && (archive || (await stat(target)).isDirectory()))
    return usePackage(validate);
  function validate(target) {
    return verifyDirectory(target, schemas, {
      ...extensionOptions,
      reportCommit: (sha) => {
        registrySha = sha;
      },
    });
  }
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
