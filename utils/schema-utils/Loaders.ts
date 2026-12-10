#!/usr/bin/env node
import { readdir, readFile } from "fs/promises";
import { relative, resolve, sep } from "path";

import type { RawSchemaJson } from "./SchemaComposer.js";

/** Where the schemas are, from the root of the repository. */
export const SCHEMA_DIR = "./schema";

/** A schema as it was read from disk. */
export interface SchemaFile {
  /** The file it was read from. */
  file: string;
  /** Its path under the schema directory, such as objects/Issuer.schema.json. */
  path: string;
  schema: RawSchemaJson;
}

// SO @https://stackoverflow.com/questions/5827612/node-js-fs-readdir-recursive-directory-search
export async function* getFiles(dir: string): AsyncGenerator<string> {
  /**
   *  Given a directory, recursively (and async) load all file (NOT dir) paths.
   *  Returns list of paths.
   */
  const dirents = await readdir(dir, { withFileTypes: true });
  for (const dirent of dirents) {
    const res = resolve(dir, dirent.name);
    if (dirent.isDirectory()) {
      yield* getFiles(res);
    } else {
      yield res;
    }
  }
}

export async function getSchemaFilepaths(
  verbose: boolean = false,
  dir: string = SCHEMA_DIR
): Promise<string[]> {
  /**
   * Crawl ./schema directory from repo root and get all
   * of the filepaths to schema files (ending in .schema.json)
   */
  const paths = [];
  for await (const f of getFiles(dir)) {
    if (f.substring(f.length - 12) === ".schema.json") {
      paths.push(f);
      if (verbose) {
        console.log(`\t•\tFOUND SCHEMA: ${f}`);
      }
    } else {
      if (verbose) {
        console.log(`\t☠\tIGNORE NON-SCHEMA: ${f}`);
      }
    }
  }
  return paths;
}

/** The paths of the OCF files under `dir`: those that end in .ocf.json. */
export async function getOcfFilepaths(
  dir: string,
  verbose: boolean = false
): Promise<string[]> {
  const paths = [];
  for await (const f of getFiles(dir)) {
    if (!f.endsWith(".ocf.json")) continue;
    paths.push(f);
    if (verbose) console.log(`\t•\t${f}`);
  }
  return paths;
}

/** A JSON file, parsed. */
export const readJson = async (file: string): Promise<any> =>
  JSON.parse((await readFile(file)).toString());

/**
 * Every schema under `dir`, parsed. This is how each tool reads the schemas:
 * the validator, the generators, the checks and their tests see the same set.
 */
export async function readSchemaFiles(
  verbose: boolean = false,
  dir: string = SCHEMA_DIR
): Promise<SchemaFile[]> {
  const files = await getSchemaFilepaths(verbose, dir);
  return Promise.all(
    files.map(async (file) => ({
      file,
      path: relative(dir, file).split(sep).join("/"),
      schema: (await readJson(file)) as RawSchemaJson,
    }))
  );
}

/** The schemas `readSchemaFiles` reads, without their paths. */
export async function readSchemas(
  verbose: boolean = false,
  dir: string = SCHEMA_DIR
): Promise<RawSchemaJson[]> {
  return (await readSchemaFiles(verbose, dir)).map(({ schema }) => schema);
}

/**
 * The files under `dir` that are not schema files, as paths under it. /schema
 * may hold none: `readSchemaFiles` skips them, so no tool would check one.
 */
export async function nonSchemaFiles(
  dir: string = SCHEMA_DIR
): Promise<string[]> {
  const paths = [];
  for await (const f of getFiles(dir)) {
    if (!f.endsWith(".schema.json"))
      paths.push(relative(dir, f).split(sep).join("/"));
  }
  return paths;
}
