#!/usr/bin/env node

// Publishes the schemas of OCF tags to the schema host: a repository that
// GitHub Pages serves, where the files of tag v1.2.1 live under v/1.2.1/.
//
//   node utils/publish-schemas.mjs --site DIR TAG...
//   node utils/publish-schemas.mjs --verify URL [--wait SECONDS] TAG...
//
// --site copies each tag's schema/ folder into DIR, a checkout of the host, and
// rewrites DIR's index page. The caller commits and pushes. A published version
// never changes: a tag whose files are already there is left alone, and one
// whose files differ is refused. Nothing is written unless every tag passes.
//
// --verify fetches every file of each tag from URL and compares the bytes,
// trying again for up to SECONDS while the host deploys.
//
// Both read tags from this repository (or --repo) and check that the manifest
// version and every schema's $id match the tag.
import { execFileSync } from "node:child_process";
import { mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { oneLine } from "../packages/cli/lib/manifest.mjs";
import { release_url } from "./schema-utils/Constants.ts";

const usage =
  "usage: publish-schemas.mjs (--site DIR | --verify URL [--wait SECONDS]) [--repo DIR] TAG...";
const stop = (message) => {
  console.error(oneLine(message));
  process.exit(2);
};
let values, tags;
try {
  ({ values, positionals: tags } = parseArgs({
    allowPositionals: true,
    options: {
      repo: { type: "string" },
      site: { type: "string" },
      verify: { type: "string" },
      wait: { type: "string", default: "0" },
    },
  }));
} catch (error) {
  stop(error.message + "\n" + usage);
}
const { site, verify } = values;
if (tags.length === 0 || (site === undefined) === (verify === undefined))
  stop(usage);
if (!/^\d{1,5}$/.test(values.wait)) stop("--wait takes a number of seconds");
if (verify !== undefined && !/^https?:\/\/[^/]/.test(verify))
  stop("--verify takes an http or https URL");
tags = [...new Set(tags)];

const repo = values.repo ?? fileURLToPath(new URL("..", import.meta.url));
const git = (...args) =>
  execFileSync("git", args, { cwd: repo, maxBuffer: Infinity, stdio: "pipe" });

// Every problem is reported here, one to a line.
const problems = [];
const problem = (text) => problems.push(oneLine(text));
function exitOnProblems() {
  if (problems.length === 0) return;
  for (const line of problems) console.error(line);
  process.exit(1);
}

const manifest = "files/OCFManifestFile.schema.json";

// A tag's files by their path under schema/, or nothing when it has a problem.
function release(tag) {
  if (!/^v\d+\.\d+\.\d+(-[0-9A-Za-z.-]+)?$/.test(tag))
    return problem(tag + ": not an OCF version tag such as v1.2.1");
  const version = tag.slice(1);
  let listing;
  try {
    listing = git("ls-tree", "-r", "-z", `refs/tags/${tag}^{commit}`, "schema");
  } catch {
    return problem(tag + ": no such tag in " + repo);
  }
  const files = new Map();
  const before = problems.length;
  for (const entry of listing.toString().split("\0").filter(Boolean)) {
    const [, mode, sha, name] = entry.match(/^(\d+) \w+ ([0-9a-f]+)\t(.*)$/s);
    const path = name.slice("schema/".length);
    const where = `${tag}: ${name}`;
    if (!name.startsWith("schema/") || !mode.startsWith("100")) {
      problem(where + ": not a regular file");
      continue;
    }
    const bytes = git("cat-file", "blob", sha);
    files.set(path, bytes);
    if (!path.endsWith(".schema.json")) continue;
    const expected = `${release_url}/${version}/${path}`;
    let schema;
    try {
      schema = JSON.parse(bytes.toString());
    } catch {
      problem(where + ": not JSON");
      continue;
    }
    const id = schema?.$id;
    if (id !== expected)
      problem(
        `${where}: $id is ${
          typeof id === "string" ? id : "not a string"
        }, expected ${expected}`
      );
    if (path === manifest && schema?.properties?.ocf_version?.const !== version)
      problem(
        `${where}: expected properties.ocf_version.const to be ${version}`
      );
  }
  if (files.size === 0) return problem(tag + ": no files under schema/");
  if (!files.has(manifest))
    return problem(`${tag}: missing schema/${manifest}`);
  return problems.length === before ? { tag, version, files } : undefined;
}

// The files below a folder by their path from it, with forward slashes.
async function filesBelow(dir) {
  const files = new Map();
  const entries = await readdir(dir, { withFileTypes: true }).catch((error) => {
    if (error.code === "ENOENT") return undefined;
    throw error;
  });
  if (!entries) return undefined;
  for (const entry of entries) {
    const path = join(dir, entry.name);
    if (!entry.isDirectory()) files.set(entry.name, await readFile(path));
    else
      for (const [name, bytes] of await filesBelow(path))
        files.set(entry.name + "/" + name, bytes);
  }
  return files;
}

// Newest first, and a release before its own pre-releases.
const byVersion = (a, b) => {
  const [coreA, preA] = a.split(/-(.*)/s);
  const [coreB, preB] = b.split(/-(.*)/s);
  const numeric = { numeric: true };
  return (
    coreB.localeCompare(coreA, "en", numeric) ||
    (preB === undefined) - (preA === undefined) ||
    (preB ?? "").localeCompare(preA ?? "", "en", numeric)
  );
};

const escaped = (text) =>
  text.replace(/[&<>"']/g, (character) => `&#${character.charCodeAt(0)};`);

// The site's front page: every version on it, with a link to each file.
async function index(root) {
  const names = await readdir(join(root, "v"));
  const versions = [];
  for (const version of names.sort(byVersion)) {
    const paths = [...(await filesBelow(join(root, "v", version))).keys()];
    const links = paths.sort().map((path) => {
      const href = ["v", version, ...path.split("/")]
        .map(encodeURIComponent)
        .join("/");
      return `<li><a href="${href}">${escaped(path)}</a></li>`;
    });
    versions.push(
      `<details${versions.length ? "" : " open"}><summary>${escaped(
        version
      )} <small>${links.length} files</small></summary>\n<ul>\n${links.join(
        "\n"
      )}\n</ul>\n</details>`
    );
  }
  return `<!doctype html>
<html lang="en">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Open Cap Format JSON Schemas</title>
<style>
body { font: 16px/1.5 system-ui, sans-serif; max-width: 50rem; margin: 2rem auto; padding: 0 1rem; }
summary { cursor: pointer; font-weight: 600; padding: 0.25rem 0; }
small { font-weight: 400; opacity: 0.7; margin-left: 0.5rem; }
ul { font-family: ui-monospace, monospace; font-size: 0.875rem; }
</style>
<h1>Open Cap Format JSON Schemas</h1>
<p>Each release of the <a href="https://github.com/Open-Cap-Table-Coalition/Open-Cap-Format-OCF">Open Cap Format</a>
publishes its JSON Schemas here, each at the URL in its <code>$id</code>:
<code>${escaped(release_url)}/&lt;version&gt;/&lt;path&gt;</code>.
A published version does not change.</p>
${versions.join("\n")}
</html>
`;
}

async function publish(releases) {
  const fresh = [];
  for (const { tag, version, files } of releases) {
    const folder = `v/${version}/`;
    const live = await filesBelow(join(site, "v", version));
    if (!live) {
      fresh.push({ tag, version, files });
      continue;
    }
    const refused = (path, what) =>
      problem(`${folder}${path}: ${what}; a published version is not changed`);
    for (const [path, bytes] of files)
      if (!live.has(path)) refused(path, `in ${tag} but not on the site`);
      else if (!bytes.equals(live.get(path)))
        refused(path, `differs in ${tag}`);
    for (const path of live.keys())
      if (!files.has(path)) refused(path, `on the site but not in ${tag}`);
  }
  exitOnProblems();
  for (const { version, files } of fresh)
    for (const [path, bytes] of files) {
      const file = join(site, "v", version, ...path.split("/"));
      await mkdir(dirname(file), { recursive: true });
      await writeFile(file, bytes);
    }
  // GitHub Pages serves the files as they are, without a Jekyll build.
  await writeFile(join(site, ".nojekyll"), "");
  await writeFile(join(site, "index.html"), await index(site));
  for (const { tag, version, files } of releases)
    console.log(
      fresh.some((release) => release.tag === tag)
        ? `${tag}: wrote ${files.size} files to v/${version}/`
        : `${tag}: already published, unchanged`
    );
}

// What is wrong with the copy of a file at a URL, if anything.
async function served(url, bytes) {
  try {
    const response = await fetch(url, { signal: AbortSignal.timeout(30000) });
    if (!response.ok) return "returned HTTP " + response.status;
    const body = Buffer.from(await response.arrayBuffer());
    return body.equals(bytes) ? undefined : "differs from the tag";
  } catch (error) {
    return `not fetched: ${error.cause?.code ?? error.message}`;
  }
}

async function check(releases) {
  const base = verify.replace(/\/+$/, "");
  const deadline = Date.now() + Number(values.wait) * 1000;
  let waiting = releases.flatMap(({ version, files }) =>
    [...files].map(([path, bytes]) => ({
      url: [
        base,
        "v",
        version,
        ...path.split("/").map(encodeURIComponent),
      ].join("/"),
      bytes,
    }))
  );
  for (;;) {
    const failed = [];
    for (let offset = 0; offset < waiting.length; offset += 8)
      await Promise.all(
        waiting.slice(offset, offset + 8).map(async (file) => {
          file.wrong = await served(file.url, file.bytes);
          if (file.wrong) failed.push(file);
        })
      );
    waiting = failed;
    const left = deadline - Date.now();
    if (waiting.length === 0 || left <= 0) break;
    console.log(`${waiting.length} files not served yet, trying again`);
    await new Promise((resolve) => setTimeout(resolve, Math.min(5000, left)));
  }
  waiting.sort((a, b) => (a.url < b.url ? -1 : 1));
  for (const { url, wrong } of waiting) problem(`${url}: ${wrong}`);
  exitOnProblems();
  for (const { tag, version, files } of releases)
    console.log(`${tag}: ${files.size} files served at ${base}/v/${version}/`);
}

const releases = tags.map(release);
exitOnProblems();
await (site === undefined ? check(releases) : publish(releases));
