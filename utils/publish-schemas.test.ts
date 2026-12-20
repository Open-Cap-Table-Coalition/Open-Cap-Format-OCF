import { afterEach, beforeEach, expect, it } from "@jest/globals";
import { execFile, execFileSync } from "node:child_process";
import {
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  rm,
  writeFile,
} from "node:fs/promises";
import { createServer, Server } from "node:http";
import { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { dirname, join, sep } from "node:path";
import { release_url } from "./schema-utils/Constants.js";

let root: string, repo: string, site: string, server: Server | undefined;
const git = (...args: string[]) =>
  execFileSync(
    "git",
    [
      ...["-c", "user.name=Test", "-c", "user.email=test@example.test"],
      ...["-c", "commit.gpgsign=false", "-c", "core.autocrlf=false"],
      ...args,
    ],
    { cwd: repo, stdio: "pipe" }
  );

// Spawned without blocking, so a server in this process can answer the script.
const run = (...args: string[]) =>
  new Promise<{ status: unknown; stdout: string; stderr: string }>((resolve) =>
    execFile(
      process.execPath,
      ["utils/publish-schemas.mjs", "--repo", repo, ...args],
      (error, stdout, stderr) =>
        resolve({ status: error ? error.code : 0, stdout, stderr })
    )
  );
const lines = (text: string) => text.trim().split(/\r?\n/);

const id = (version: string, path: string) =>
  `${release_url}/${version}/${path}`;
const manifest = "files/OCFManifestFile.schema.json";
const date = "types/Date.schema.json";
const schema = (version: string, path: string, declared = version) => {
  const properties =
    path === manifest ? { ocf_version: { const: declared } } : undefined;
  return JSON.stringify({ $id: id(version, path), properties }) + "\n";
};

/** Tags a commit whose schema/ folder holds exactly these files. */
async function tag(name: string, files: Record<string, string>) {
  await rm(join(repo, "schema"), { recursive: true, force: true });
  for (const [path, text] of Object.entries(files)) {
    const file = join(repo, "schema", path);
    await mkdir(dirname(file), { recursive: true });
    await writeFile(file, text);
  }
  git("add", "--all");
  git("commit", "--quiet", "--allow-empty", "--message", name);
  git("tag", "--no-sign", name);
}
const release = (version: string, paths = [manifest, date]) =>
  tag(
    "v" + version,
    Object.fromEntries(paths.map((path) => [path, schema(version, path)]))
  );
const onSite = (path: string) => readFile(join(site, path), "utf8");

/** The site's files by the URL path each is served at. */
async function pages() {
  const files = new Map<string, string>();
  for (const name of await readdir(site, { recursive: true })) {
    const body = await onSite(name).catch(() => undefined); // a folder
    if (body !== undefined) files.set("/" + name.split(sep).join("/"), body);
  }
  return files;
}

/** Serves the site folder, answering the first `misses` requests with 404. */
async function serve(misses = 0) {
  server = createServer(async (request, response) => {
    // Looked up, so no request reaches a path outside the site.
    const body = (await pages()).get(decodeURIComponent(request.url ?? ""));
    if (misses-- > 0 || body === undefined) response.writeHead(404).end();
    else response.end(body);
  });
  await new Promise<void>((resolve) => server?.listen(0, "127.0.0.1", resolve));
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
}

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "ocf-publish-schemas-"));
  repo = join(root, "repo");
  site = join(root, "site");
  await mkdir(repo);
  git("init", "--quiet");
});
afterEach(async () => {
  server?.close();
  server = undefined;
  await rm(root, { recursive: true });
});

it("publishes each tag without changing the checkout and is idempotent", async () => {
  await release("1.2.0");
  await release("1.3.0-b1", [manifest]);
  await tag("v1.3.0", {
    [manifest]: schema("1.3.0", manifest),
    "notes & more.txt": "Not a schema\n",
  });
  const localManifest = join(repo, "schema", manifest);
  await writeFile(localManifest, "local edits");
  const tags = ["v1.2.0", "v1.3.0-b1", "v1.3.0", "v1.2.0"];
  expect(await run("--site", site, ...tags)).toEqual({
    status: 0,
    stderr: "",
    stdout:
      "v1.2.0: wrote 2 files to v/1.2.0/\n" +
      "v1.3.0-b1: wrote 1 files to v/1.3.0-b1/\n" +
      "v1.3.0: wrote 2 files to v/1.3.0/\n",
  });
  expect(await onSite("v/1.2.0/" + date)).toBe(schema("1.2.0", date));
  expect(await onSite("v/1.3.0-b1/" + manifest)).toBe(
    schema("1.3.0-b1", manifest)
  );
  expect(await onSite("v/1.3.0/notes & more.txt")).toBe("Not a schema\n");
  expect(await onSite(".nojekyll")).toBe("");

  // Newest first, a release before its pre-release, and only the first open.
  const index = await onSite("index.html");
  expect(index.match(/<details.*?<\/summary>/g)).toEqual([
    "<details open><summary>1.3.0 <small>2 files</small></summary>",
    "<details><summary>1.3.0-b1 <small>1 files</small></summary>",
    "<details><summary>1.2.0 <small>2 files</small></summary>",
  ]);
  expect(index).toContain(`<a href="v/1.2.0/${date}">${date}</a>`);
  expect(index).toContain(
    '<a href="v/1.3.0/notes%20%26%20more.txt">notes &#38; more.txt</a>'
  );

  expect(await run("--site", site, "v1.3.0", "v1.2.0")).toEqual({
    status: 0,
    stderr: "",
    stdout:
      "v1.3.0: already published, unchanged\n" +
      "v1.2.0: already published, unchanged\n",
  });
  expect(await onSite("index.html")).toBe(index);
  expect(await readFile(localManifest, "utf8")).toBe("local edits");
}, 60_000);

it("refuses a tag whose schemas are not named for the release, and writes nothing", async () => {
  await release("1.2.0");
  const path = (name: string) => `types/${name}.schema.json`;
  await tag("v2.0.0", {
    [manifest]: schema("2.0.0", manifest),
    [path("Moved")]: schema("2.0.0", path("Elsewhere")),
    [path("Old")]: schema("1.2.0", path("Old")),
    [path("Number")]: '{"$id": 7}',
    [path("Missing")]: "{}",
    [path("Null")]: "null",
    [path("List")]: `["${id("2.0.0", path("List"))}"]`,
    [path("Broken")]: "{",
  });
  const { status, stdout, stderr } = await run(
    "--site",
    site,
    "v1.2.0",
    "v2.0.0"
  );
  const wrong = (name: string, found: string) =>
    `v2.0.0: schema/${path(name)}: $id is ${found}, expected ` +
    id("2.0.0", path(name));
  expect({ status, stdout }).toEqual({ status: 1, stdout: "" });
  expect(lines(stderr)).toEqual([
    `v2.0.0: schema/${path("Broken")}: not JSON`,
    wrong("List", "not a string"),
    wrong("Missing", "not a string"),
    wrong("Moved", id("2.0.0", path("Elsewhere"))),
    wrong("Null", "not a string"),
    wrong("Number", "not a string"),
    wrong("Old", id("1.2.0", path("Old"))),
  ]);
  await expect(readdir(site)).rejects.toThrow("ENOENT");
}, 60_000);

it("requires a manifest declaring the tag's version before copying or fetching", async () => {
  await release("1.2.0");
  await tag("v1.3.0", { "notes.txt": "No schemas" });
  await tag("v1.4.0", {
    [manifest]: JSON.stringify({ $id: id("1.4.0", manifest) }),
  });
  await tag("v1.5.0", { [manifest]: schema("1.5.0", manifest, "1.4.0") });
  const tags = ["v1.2.0", "v1.3.0", "v1.4.0", "v1.5.0"];
  for (const args of [
    ["--site", site],
    ["--verify", "http://127.0.0.1"],
  ]) {
    const { status, stdout, stderr } = await run(...args, ...tags);
    expect({ status, stdout }).toEqual({ status: 1, stdout: "" });
    expect(lines(stderr)).toEqual([
      `v1.3.0: missing schema/${manifest}`,
      `v1.4.0: schema/${manifest}: expected properties.ocf_version.const to be 1.4.0`,
      `v1.5.0: schema/${manifest}: expected properties.ocf_version.const to be 1.5.0`,
    ]);
  }
  await expect(readdir(site)).rejects.toThrow("ENOENT");
}, 60_000);

it("refuses to change a published version", async () => {
  await release("1.2.0");
  await release("1.3.0");
  expect(await run("--site", site, "v1.2.0")).toMatchObject({ status: 0 });
  const index = await onSite("index.html");
  await writeFile(join(site, "v/1.2.0", date), "{}");
  await rm(join(site, "v/1.2.0", manifest));
  await writeFile(join(site, "v/1.2.0/Extra.schema.json"), "{}");

  const { status, stdout, stderr } = await run(
    "--site",
    site,
    "v1.3.0",
    "v1.2.0"
  );
  const kept = "; a published version is not changed";
  expect({ status, stdout }).toEqual({ status: 1, stdout: "" });
  expect(lines(stderr)).toEqual([
    `v/1.2.0/${manifest}: in v1.2.0 but not on the site${kept}`,
    `v/1.2.0/${date}: differs in v1.2.0${kept}`,
    `v/1.2.0/Extra.schema.json: on the site but not in v1.2.0${kept}`,
  ]);
  expect(await onSite("v/1.2.0/" + date)).toBe("{}");
  expect(await readdir(join(site, "v"))).toEqual(["1.2.0"]);
  expect(await onSite("index.html")).toBe(index);
}, 60_000);

it("rejects a name that is not a version tag, a tag without schemas and bad options", async () => {
  await release("1.2.0");
  await tag("v1.3.0", {});
  git("tag", "--no-sign", "latest");
  const { status, stdout, stderr } = await run(
    ...["--site", site, "latest", "v1.2", "v1.2.0/..", "v9.9.9", "v1.3.0"]
  );
  expect({ status, stdout }).toEqual({ status: 1, stdout: "" });
  expect(lines(stderr)).toEqual([
    "latest: not an OCF version tag such as v1.2.1",
    "v1.2: not an OCF version tag such as v1.2.1",
    "v1.2.0/..: not an OCF version tag such as v1.2.1",
    "v9.9.9: no such tag in " + repo,
    "v1.3.0: no files under schema/",
  ]);

  for (const args of [
    ["--site", site],
    ["v1.2.0"],
    ["--site", site, "--verify", "http://127.0.0.1", "v1.2.0"],
    ["--site", site, "--unknown", "v1.2.0"],
  ])
    expect(await run(...args)).toMatchObject({
      status: 2,
      stdout: "",
      stderr: expect.stringMatching(/usage: publish-schemas\.mjs .*\r?\n$/),
    });
  expect(await run("--verify", "ftp://127.0.0.1", "v1.2.0")).toMatchObject({
    status: 2,
    stderr: "--verify takes an http or https URL\n",
  });
  expect(
    await run("--verify", "http://127.0.0.1", "--wait", "soon", "v1.2.0")
  ).toMatchObject({ status: 2, stderr: "--wait takes a number of seconds\n" });
  await expect(readdir(site)).rejects.toThrow("ENOENT");
}, 60_000);

// Windows has no file names with line breaks.
(process.platform === "win32" ? it.skip : it)(
  "reports a file name with a line break on one line",
  async () => {
    const path = "types/A\nB.schema.json";
    await tag("v1.2.0", {
      [manifest]: schema("1.2.0", manifest),
      [path]: "{}",
    });
    const { status, stderr } = await run("--site", site, "v1.2.0");
    expect(status).toBe(1);
    expect(stderr).toBe(
      "v1.2.0: schema/types/A\\nB.schema.json: $id is not a string, expected " +
        `${release_url}/1.2.0/types/A\\nB.schema.json\n`
    );
  },
  60_000
);

it("verifies that the host serves every file of a tag", async () => {
  await release("1.2.0");
  await release("1.3.0", [manifest]);
  await run("--site", site, "v1.2.0", "v1.3.0");
  const base = await serve();
  expect(await run("--verify", base + "/", "v1.2.0", "v1.3.0")).toEqual({
    status: 0,
    stderr: "",
    stdout:
      `v1.2.0: 2 files served at ${base}/v/1.2.0/\n` +
      `v1.3.0: 1 files served at ${base}/v/1.3.0/\n`,
  });

  await writeFile(join(site, "v/1.2.0", date), "{}");
  await rm(join(site, "v/1.2.0", manifest));
  expect(await run("--verify", base, "v1.2.0", "v1.3.0")).toEqual({
    status: 1,
    stdout: "",
    stderr:
      `${base}/v/1.2.0/${manifest}: returned HTTP 404\n` +
      `${base}/v/1.2.0/${date}: differs from the tag\n`,
  });

  await new Promise((resolve) => server?.close(resolve));
  expect(await run("--verify", base, "v1.3.0")).toEqual({
    status: 1,
    stdout: "",
    stderr: `${base}/v/1.3.0/${manifest}: not fetched: ECONNREFUSED\n`,
  });
}, 60_000);

it("waits for the host to deploy", async () => {
  await release("1.2.0");
  await run("--site", site, "v1.2.0");
  const base = await serve(1);
  expect(await run("--verify", base, "v1.2.0")).toMatchObject({ status: 1 });
  server?.close();
  const slow = await serve(1);
  expect(await run("--verify", slow, "--wait", "60", "v1.2.0")).toEqual({
    status: 0,
    stderr: "",
    stdout:
      "1 files not served yet, trying again\n" +
      `v1.2.0: 2 files served at ${slow}/v/1.2.0/\n`,
  });
}, 60_000);
