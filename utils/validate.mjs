#!/usr/bin/env node

import yargs from "yargs";
import { hideBin } from "yargs/helpers";
import fs from "fs";
import { readFile } from "fs/promises";

// For GitHub actions integrations
import core from "@actions/core";

import { getFiles, readSchemas } from "./schema-utils/Loaders.js";
import { ocfValidator, schemaProblems } from "./schema-utils/OcfValidator.js";

/**
 * Ends a command. Prints each problem and fails the run if there is one: the
 * process exits with 1, and with --test GitHub Actions is told why.
 *
 * @param {string[]} problems - what is wrong, one line each
 * @param {string} passed - what to print when nothing is
 * @param {boolean} test - if true, will trigger github actions core.setFailed on failure
 * @returns true if there are no problems, false otherwise
 */
function finish(problems, passed, test) {
  if (!problems.length) {
    console.log(`\n\t** ${passed} **`);
    return true;
  }
  console.log("\n\tXX\tFAILURE DUE TO ERRORS:");
  for (const problem of problems) console.log(`\t\t${problem}`);
  if (test) core.setFailed(problems.join("\n"));
  process.exitCode = 1;
  return false;
}

/** The problems `find` returns, or the one that stopped it. */
async function problemsFrom(find) {
  try {
    return await find();
  } catch (e) {
    return [e.message];
  }
}

// A property name in a pointer, or the JSON a parser quotes, can hold a line
// break, and the rest of the problem would then be printed without its file.
const oneLine = (text) =>
  text.replace(/[\r\n]/g, (c) => (c === "\n" ? "\\n" : "\\r"));

const readJson = async (path) => JSON.parse((await readFile(path)).toString());

/** The paths of the files under `path` that end in .ocf.json. */
async function getOcfFilesFromDir(path, verbose = false) {
  const paths = [];
  for await (const f of getFiles(path)) {
    if (!f.endsWith(".ocf.json")) continue;
    paths.push(f);
    if (verbose) console.log(`\t•\t${f}`);
  }
  return paths;
}

/**
 * Checks OCF files against the schemas of /schema: each file against the
 * schema of its file_type, and each of its items against the schema of its
 * object_type. See ocfValidator.
 *
 * A record that is valid, in a file whose schema does not list it, is a
 * warning for now. TransactionsFile.schema.json leaves four records out of
 * its items (issue #543), and samples/Transactions.ocf.json holds them.
 */
async function validateOcfFiles(paths, verbose, test, show_all_errors) {
  const problems = await problemsFrom(async () => {
    const validator = ocfValidator(await readSchemas(), {
      allErrors: show_all_errors,
    });
    const errors = [];
    for (const path of paths) {
      if (verbose) console.log(`\nAnalyze File: ${path}`);
      let found;
      try {
        found = validator.check(await readJson(path));
      } catch (e) {
        found = [{ at: "", message: e.message }];
      }
      let valid = true;
      for (const { at, message, unlisted } of found) {
        const line = oneLine(`${path}${at && "#" + at}: ${message}`);
        if (!unlisted) {
          errors.push(line);
          valid = false;
        } else if (test) core.warning(line);
        else console.log(`\tWARNING: ${line}`);
      }
      if (verbose && valid) console.log("\t** VALID OCF **");
    }
    return errors;
  });
  return finish(problems, "ALL FILES VALID OCF", test);
}

/**
 * Checks every file ending in .ocf.json under a directory.
 *
 * @param {string} path - path to the root directory to start search from
 * @param {boolean} verbose - if true, will output status to console
 * @param {boolean} test - if true, will trigger github actions core.setFailed on failure
 * @returns true if validations pass, false if otherwise
 */
export async function validateOcfDirectory(
  path,
  verbose = false,
  test = false
) {
  let paths;
  try {
    paths = await getOcfFilesFromDir(path, verbose);
  } catch (e) {
    return finish([e.message], "", test);
  }
  if (!paths.length)
    return finish([`${path} holds no .ocf.json files`], "", test);
  return validateOcfFiles(paths, verbose, test, false);
}

/**
 * Checks one OCF file.
 *
 * @param {string} filepath - path to the ocf file to test
 * @param {boolean} verbose - if true, will output status to console
 * @param {boolean} test - if true, will trigger github actions core.setFailed on failure
 * @param {boolean} show_all_errors - if true, report every error in a record, not the first
 * @returns - true if file is valid ocf, false otherwise
 */
export function validateOcfFileAtPath(
  filepath,
  verbose = false,
  test = false,
  show_all_errors = false
) {
  return validateOcfFiles([filepath], verbose, test, show_all_errors);
}

/**
 * Loads all files from the samples directory, and searches within for
 * an occurrence of each value for the ObjectType enum (excluding deprecated object types).
 * This ensures when a new ObjectType is added, a new sample object must
 * be added as well, so that the new schema is verified by the AJV validator
 * @param {boolean} verbose - if true, will output script progress to console
 * @param {boolean} test - if true, will trigger github actions core.setFailed on failure
 * @returns true if validations pass, false if otherwise
 */
export async function validateAllObjectsHaveSamples(
  verbose = false,
  test = false
) {
  if (verbose)
    console.log("\n--- Loading ObjectType enum schema ---------------");

  var buffer = fs.readFileSync("./schema/enums/ObjectType.schema.json");
  const object_type_schema = JSON.parse(buffer.toString());

  if (verbose)
    console.log("\n--- Loading all OCF file samples ---------------");

  const ocf_sample_paths = await getOcfFilesFromDir("./samples", verbose);
  const ocf_sample_file_buffers = await Promise.all(
    ocf_sample_paths.map((path) => readFile(path))
  );

  const deprecated_object_types = [
    "TX_PLAN_SECURITY_ACCEPTANCE",
    "TX_PLAN_SECURITY_CANCELLATION",
    "TX_PLAN_SECURITY_EXERCISE",
    "TX_PLAN_SECURITY_ISSUANCE",
    "TX_PLAN_SECURITY_RELEASE",
    "TX_PLAN_SECURITY_RETRACTION",
    "TX_PLAN_SECURITY_TRANSFER",
  ];

  const errors = [];
  for (const object_type of object_type_schema.enum) {
    if (deprecated_object_types.includes(object_type)) {
      continue;
    }
    if (verbose)
      console.log(
        `\n--- Searching sample files for "object_type": "${object_type}" ---------------`
      );

    let i = 0;
    let object_type_sample_found = false;
    while (!object_type_sample_found) {
      try {
        object_type_sample_found = ocf_sample_file_buffers[i]
          .toString()
          .includes(`"object_type": "${object_type}"`);
        i++;
      } catch (e) {
        errors.push(
          `ObjectType enum value ${object_type} does not appear in the sample OCF files`
        );
        break;
      }
    }
  }

  if (errors.length > 0) {
    if (test) {
      core.setFailed(errors.join("\n"));
    } else {
      console.log(errors.join("\n"));
    }
    return false;
  } else {
    console.log("\n\t** ALL OBJECT TYPES HAVE SAMPLES **");
    return true;
  }
}

/**
 * Checks the schemas themselves: that each follows OCF's approved patterns
 * (docs/explainers/DesignPatterns.md), is valid JSON Schema, and compiles with
 * every schema it references. See schemaProblems.
 *
 * @param {boolean} verbose - if true, will output status to console
 * @param {boolean} test - if true, will trigger github actions core.setFailed on failure
 * @returns true if validations pass, otherwise false
 */
export async function validateOcfSchemas(verbose = false, test = false) {
  const problems = await problemsFrom(async () => {
    const schemas = await readSchemas(verbose);
    if (verbose) console.log(`\nCHECK ${schemas.length} OCF SCHEMAS\n`);
    return schemaProblems(schemas);
  });
  return finish(problems, "ALL SCHEMA FILES VALID OCF", test);
}

/**
 * Using Yargs to provide command line argument parsing.
 *
 * Two key commands here:
 *
 *  Validates the schemas themselves and make sure they follow JSONSchema spec
 *  node ./utils/validate.mjs schema
 *
 *  Validates an example file at [filepath]
 *  node ./utils/validate.mjs instance -p/--path [filepath]
 *
 *  pass -h to any command to get more details
 *
 */
yargs(hideBin(process.argv))
  .command({
    command: "validate-ocf-schema",
    describe:
      "Check the schemas: OCF's approved patterns, valid JSON Schema, and every $ref",
    builder: {
      verbose: {
        describe: "Verbose outputs show detailed steps and errors",
        alias: "v",
        demandOption: false,
        type: "boolean",
      },
      test: {
        describe:
          "Run as a test and trigger GitHub action failures accordingly",
        alias: "t",
        demandOption: false,
        type: "boolean",
      },
    },
    handler(argv) {
      validateOcfSchemas(argv.verbose, argv.test);
    },
  })
  .command({
    command: "validate-ocf-file-instance",
    describe: "Validate an ocf file instance at path",
    builder: {
      path: {
        describe: "Filepath to the ocf instance",
        alias: "p",
        demandOption: true,
        type: "string",
      },
      verbose: {
        describe: "Verbose outputs show detailed steps and errors",
        alias: "v",
        demandOption: false,
        type: "boolean",
      },
      all_errors: {
        describe:
          "Show every error. This is useful where schema loading fails and you need to trace why and where the schema files failed to parse. It is overwhelming when checking an instance of OCF",
        alias: "a",
        demandOption: false,
        type: "boolean",
      },
    },
    handler(argv) {
      validateOcfFileAtPath(argv.path, argv.verbose, false, argv.all_errors);
    },
  })
  .command({
    command: "validate-ocf-directory",
    describe: "Validate ocf files in directory path",
    builder: {
      path: {
        describe: "Directory path to the ocf file instances",
        alias: "p",
        demandOption: true,
        type: "string",
      },
      verbose: {
        describe: "Verbose outputs show detailed steps and errors",
        alias: "v",
        demandOption: false,
        type: "boolean",
      },
      test: {
        describe:
          "Run as a test and trigger GitHub action failures accordingly",
        alias: "t",
        demandOption: false,
        type: "boolean",
      },
    },
    handler(argv) {
      validateOcfDirectory(argv.path, argv.verbose, argv.test);
    },
  })
  .command({
    command: "validate-all-objects-have-samples",
    describe:
      "Validate OCF samples files, ensuring every non-deprecated type of object appears in at least one sample",
    builder: {
      verbose: {
        describe: "Verbose outputs show detailed steps and errors",
        alias: "v",
        demandOption: false,
        type: "boolean",
      },
      test: {
        describe:
          "Run as a test and trigger GitHub action failures accordingly",
        alias: "t",
        demandOption: false,
        type: "boolean",
      },
    },
    handler(argv) {
      validateAllObjectsHaveSamples(argv.verbose, argv.test);
    },
  })
  .help()
  .alias("help", "h").argv;
