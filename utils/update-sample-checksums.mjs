#!/usr/bin/env node

/**
 * Sets the MD5 checksums in the manifest of every sample package: each folder
 * under samples/ or docs/ that holds a Manifest.ocf.json. It runs the code of
 * the CLI's `ocf checksums` (packages/cli/lib/manifest.mjs), which uses only
 * Node's own modules, so neither the CLI nor this repository needs an install.
 *
 *  node ./utils/update-sample-checksums.mjs [--root DIR]
 *
 * Prints each checksum it changes. A package it cannot update is reported and
 * the run exits with 1, after the other packages are updated.
 */
import { readdir } from "node:fs/promises";
import { join, posix } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import {
  manifestName,
  updateChecksums,
} from "../packages/cli/lib/manifest.mjs";

/** The folders under `root`'s samples/ and docs/ that hold a manifest. */
async function samplePackages(root) {
  const found = [];
  async function walk(folder) {
    const entries = await readdir(join(root, folder), {
      withFileTypes: true,
    }).catch((error) => {
      if (error.code === "ENOENT") return [];
      throw error;
    });
    if (entries.some((entry) => entry.isFile() && entry.name === manifestName))
      found.push(folder);
    for (const entry of entries)
      if (entry.isDirectory()) await walk(posix.join(folder, entry.name));
  }
  for (const top of ["samples", "docs"]) await walk(top);
  return found.sort();
}

// A path in a manifest can hold a line break.
const oneLine = (text) =>
  text.replace(/[\r\n]/g, (c) => (c === "\n" ? "\\n" : "\\r"));

const { values } = parseArgs({ options: { root: { type: "string" } } });
const root = values.root ?? fileURLToPath(new URL("..", import.meta.url));
for (const folder of await samplePackages(root)) {
  const manifest = posix.join(folder, manifestName);
  try {
    for (const filepath of await updateChecksums(join(root, folder)))
      console.log(oneLine(manifest + ": updated " + filepath));
  } catch (error) {
    console.error(oneLine(folder + ": " + error.message));
    process.exitCode = 1;
  }
}
