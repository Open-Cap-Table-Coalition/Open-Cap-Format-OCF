import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import {
  chmod,
  cp,
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  rm,
  stat,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { run } from "./support/cli.mjs";

const repository = (path) =>
  fileURLToPath(new URL("../../../" + path, import.meta.url));
const md5 = (text) => createHash("md5").update(text).digest("hex");
const wrong = "0".repeat(32);

// A package directory holding `files` and a manifest written exactly as given.
async function pack(t, manifest, files = {}) {
  const parent = await mkdtemp(join(tmpdir(), "ocf-cli-checksums-"));
  t.after(() => rm(parent, { recursive: true, force: true }));
  const root = join(parent, "package");
  for (const [name, text] of Object.entries(files)) {
    await mkdir(dirname(join(root, name)), { recursive: true });
    await writeFile(join(root, name), text);
  }
  await mkdir(root, { recursive: true });
  await writeFile(join(root, "Manifest.ocf.json"), manifest);
  return root;
}
const manifestOf = (root) => readFile(join(root, "Manifest.ocf.json"));

test("checksums makes a package whose files changed valid again", async (t) => {
  const root = await pack(t, "{}");
  await cp(repository("samples"), root, { recursive: true });
  const path = join(root, "Manifest.ocf.json");
  const manifest = JSON.parse(await readFile(path, "utf8"));
  const lists = Object.keys(manifest).filter((key) => key.endsWith("_files"));
  for (const list of lists)
    for (const entry of manifest[list]) entry.md5 = wrong;
  await writeFile(path, JSON.stringify(manifest, null, 2));
  const schemaDir = repository("schema");
  const before = run(["validate", root, "--schema-dir", schemaDir]);
  assert.equal(before.status, 1);
  assert.match(before.stderr, /MD5 checksum mismatch/);

  const { status, stdout, stderr } = run(["checksums", root]);
  assert.equal(status, 0, stderr);
  assert.deepEqual(
    stdout.trim().split("\n"),
    lists.flatMap((list) =>
      manifest[list].map(({ filepath }) => "Updated " + filepath)
    )
  );
  const after = run(["validate", root, "--schema-dir", schemaDir]);
  assert.equal(after.status, 0, after.stderr);
});

test("checksums changes only the md5 values that are wrong", async (t) => {
  const files = {
    "A.json": "a",
    "B.json": "b",
    "profiles/ocf.x/X.json": "x",
  };
  // Unusual formatting, an escape and a value that names md5 all stay as written.
  const manifest = (a, x) =>
    `{"comments": ["caf\\u00e9", "\\"md5\\": \\"${wrong}\\""],\r\n` +
    `  "stakeholders_files" : [ { "md5" :${a}, "filepath": "./A.json" },\r\n` +
    `    {"filepath":"./B.json","md5":"${md5("b").toUpperCase()}"} ],\r\n` +
    `  "profile_files": [{"filepath": "./profiles/ocf.x/X.json", "md5": ${x}}]}`;
  const root = await pack(t, manifest(`"${wrong}"`, "null"), files);
  const path = join(root, "Manifest.ocf.json");
  await chmod(path, 0o640);
  // readdir promises no order.
  const entries = (await readdir(root)).sort();

  const { status, stdout, stderr } = run(["checksums", root]);
  assert.equal(status, 0, stderr);
  assert.equal(stdout, "Updated ./A.json\nUpdated ./profiles/ocf.x/X.json\n");
  const expected = manifest(`"${md5("a")}"`, `"${md5("x")}"`);
  assert.equal((await manifestOf(root)).toString(), expected);
  // The manifest is replaced by rename, with nothing left beside it.
  assert.deepEqual((await readdir(root)).sort(), entries);
  if (process.platform !== "win32")
    assert.equal((await stat(path)).mode & 0o777, 0o640);

  const again = run(["checksums", root]);
  assert.equal(again.status, 0, again.stderr);
  assert.equal(again.stdout, "");
  assert.equal((await manifestOf(root)).toString(), expected);
});

test("checksums refuses a listed file it cannot read and changes nothing", async (t) => {
  for (const [filepath, message] of [
    ["./Missing.json", /ENOENT/],
    ["../outside.json", /^Path outside package: \.\.\/outside\.json$/m],
    ["/etc/hostname", /^Expected relative manifest path: \/etc\/hostname$/m],
    ["./folder", /^Expected file: \.\/folder$/m],
  ]) {
    const manifest = JSON.stringify({
      stakeholders_files: [
        { filepath: "./A.json", md5: wrong },
        { filepath, md5: wrong },
      ],
    });
    const root = await pack(t, manifest, { "A.json": "a", "folder/B": "b" });
    await writeFile(join(root, "..", "outside.json"), "outside");
    const { status, stdout, stderr } = run(["checksums", root]);
    assert.equal(status, 1, filepath);
    assert.equal(stdout, "");
    assert.match(stderr, message);
    assert.equal((await manifestOf(root)).toString(), manifest);
  }
});

test("checksums reports a manifest it cannot read at the value that is wrong", async (t) => {
  for (const [manifest, message] of [
    ["{", /^Manifest\.ocf\.json is not valid JSON: /],
    [Buffer.from([0x7b, 0xff, 0x7d]), "Manifest.ocf.json is not UTF-8"],
    ["[]", "Manifest.ocf.json must be an object"],
    ['{"a/b_files": {}}', "Manifest.ocf.json /a~1b_files must be an array"],
    [
      '{"stakeholders_files": [{"md5": 1}]}',
      "Manifest.ocf.json /stakeholders_files/0/filepath must be a string",
    ],
    [
      '{"stakeholders_files": [{"filepath": "./A.json"}]}',
      "Manifest.ocf.json /stakeholders_files/0 has no md5",
    ],
  ]) {
    const root = await pack(t, manifest, { "A.json": "a" });
    const { status, stderr } = run(["checksums", root]);
    assert.equal(status, 1, String(manifest));
    if (typeof message === "string") assert.equal(stderr, message + "\n");
    else assert.match(stderr, message);
  }
  const root = await pack(t, "{}");
  const file = run(["checksums", join(root, "Manifest.ocf.json")]);
  assert.equal(file.status, 1);
  assert.match(file.stderr, /^Expected a package directory: /);
});

test(
  "checksums leaves the manifest as it was when it cannot write",
  { skip: process.platform === "win32" || process.getuid?.() === 0 },
  async (t) => {
    const manifest = JSON.stringify({
      stakeholders_files: [{ filepath: "./A.json", md5: wrong }],
    });
    const root = await pack(t, manifest, { "A.json": "a" });
    // No file can be made in the package, so the new manifest cannot be written.
    await chmod(root, 0o555);
    let result;
    try {
      result = run(["checksums", root]);
    } finally {
      await chmod(root, 0o755);
    }
    const { status, stderr } = result;
    assert.equal(status, 1);
    assert.match(stderr, /EACCES/);
    assert.equal((await manifestOf(root)).toString(), manifest);
    assert.deepEqual((await readdir(root)).sort(), [
      "A.json",
      "Manifest.ocf.json",
    ]);
  }
);
