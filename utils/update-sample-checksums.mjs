#!/usr/bin/env node

// Node 24 can read the shared loader directly, without a build or install.
import { execFileSync } from "node:child_process";
import { realpath } from "node:fs/promises";
import { basename, dirname, join, relative, sep } from "node:path";
import { parseArgs } from "node:util";
import { getOcfFilepaths } from "./schema-utils/Loaders.ts";
import {
  manifestName,
  oneLine,
  updateChecksums,
} from "../packages/cli/lib/manifest.mjs";

const { values } = parseArgs({
  options: { root: { type: "string" }, staged: { type: "boolean" } },
});
const root = await realpath(values.root ?? new URL("..", import.meta.url));
const local = (path) => relative(root, path).split(sep).join("/");

// Git can normalize line endings without reporting an unstaged change.
const stagedBytes = (file) =>
  execFileSync("git", ["cat-file", "blob", ":" + local(file)], {
    cwd: root,
    maxBuffer: Infinity,
    stdio: "pipe",
  });

for (const top of ["docs", "samples"]) {
  const files = await getOcfFilepaths(join(root, top)).catch((error) => {
    if (error.code === "ENOENT") return [];
    throw error;
  });
  for (const file of files.sort()) {
    if (basename(file) !== manifestName) continue;
    const dir = dirname(file);
    try {
      const changed = await updateChecksums(
        dir,
        values.staged ? stagedBytes : undefined
      );
      for (const filepath of changed)
        console.log(oneLine(local(file) + ": updated " + filepath));
    } catch (error) {
      console.error(oneLine(local(dir) + ": " + error.message));
      process.exitCode = 1;
    }
  }
}
