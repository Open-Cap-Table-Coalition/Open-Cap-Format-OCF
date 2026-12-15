import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import fs from "node:fs/promises";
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
  const parent = await fs.mkdtemp(join(tmpdir(), "ocf-cli-checksums-"));
  t.after(() => fs.rm(parent, { recursive: true, force: true }));
  const root = join(parent, "package");
  for (const [name, text] of Object.entries(files)) {
    await fs.mkdir(dirname(join(root, name)), { recursive: true });
    await fs.writeFile(join(root, name), text);
  }
  await fs.mkdir(root, { recursive: true });
  await fs.writeFile(join(root, "Manifest.ocf.json"), manifest);
  return root;
}
const manifestOf = (root) => fs.readFile(join(root, "Manifest.ocf.json"));

test("checksums makes a package whose files changed valid again", async (t) => {
  const root = await pack(t, "{}");
  await fs.cp(repository("samples"), root, { recursive: true });
  const path = join(root, "Manifest.ocf.json");
  const manifest = JSON.parse(await fs.readFile(path));
  const entries = Object.entries(manifest).flatMap(([key, list]) =>
    key.endsWith("_files") ? list : []
  );
  for (const entry of entries) entry.md5 = wrong;
  await fs.writeFile(path, JSON.stringify(manifest));
  const args = ["validate", root, "--schema-dir", repository("schema")];
  const before = run(args);
  assert.equal(before.status, 1);
  assert.match(before.stderr, /MD5 checksum mismatch/);
  const { status, stdout, stderr } = run(["checksums", root]);
  assert.equal(status, 0, stderr);
  assert.deepEqual(
    stdout.trim().split(/\r?\n/),
    entries.map(({ filepath }) => "Updated " + filepath)
  );
  const after = run(args);
  assert.equal(after.status, 0, after.stderr);
});

test("checksums changes only the md5 values that are wrong", async (t) => {
  const files = {
    "A.json": "a",
    "B.json": "b",
    "profiles/ocf.x/X.json": "x",
    "vendor/com.x/Y.json": "y",
  };
  // Unusual formatting, an escape and a value that names md5 all stay as written.
  const manifest = (a, x, y) =>
    `{"comments": ["caf\\u00e9", "\\"md5\\": \\"${wrong}\\""],\r\n` +
    `  "stakeholders_files" : [ { "md5" :${a}, "filepath": "./A.json" },\r\n` +
    `    {"filepath":"./B.json","md5":"${md5("b").toUpperCase()}"} ],\r\n` +
    `  "profile_files": [{"filepath": "./profiles/ocf.x/X.json", "md5": ${x}}],` +
    ` "vendor_extension_files": [{"filepath":"vendor/com.x/Y.json","md5":${y}}]}`;
  const root = await pack(
    t,
    manifest(`"${wrong}"`, "null", '{"old":[0]}'),
    files
  );
  const path = join(root, "Manifest.ocf.json");
  await fs.chmod(path, 0o660);
  const entries = (await fs.readdir(root)).sort();

  const { status, stdout, stderr } = run(["checksums", root]);
  assert.equal(status, 0, stderr);
  assert.equal(
    stdout,
    "Updated ./A.json\nUpdated ./profiles/ocf.x/X.json\nUpdated vendor/com.x/Y.json\n"
  );
  const expected = manifest(`"${md5("a")}"`, `"${md5("x")}"`, `"${md5("y")}"`);
  assert.equal((await manifestOf(root)).toString(), expected);
  assert.deepEqual((await fs.readdir(root)).sort(), entries);
  if (process.platform !== "win32")
    assert.equal((await fs.stat(path)).mode & 0o777, 0o660);

  const again = run(["checksums", root]);
  assert.equal(again.status, 0, again.stderr);
  assert.equal(again.stdout, "");
  assert.equal((await manifestOf(root)).toString(), expected);
});

test("checksums refuses a listed file it cannot read and changes nothing", async (t) => {
  for (const [filepath, message] of [
    ["./Missing.json", /ENOENT/],
    ["/line\nbreak", /^Expected relative manifest path: \/line\\nbreak\n$/],
    ["./folder/../Manifest.ocf.json", /Manifest\.ocf\.json cannot list itself/],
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
    await fs.writeFile(join(root, "..", "outside.json"), "outside");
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
  "checksums can read a symlinked manifest but will not overwrite its target",
  { skip: process.platform === "win32" },
  async (t) => {
    const data = `{"a_files":[{"filepath":"A","md5":"${md5("a")}"}]}`;
    const root = await pack(t, data, { A: "a" });
    const target = join(root, "original");
    await fs.rename(join(root, "Manifest.ocf.json"), target);
    await fs.symlink(target, join(root, "Manifest.ocf.json"));
    assert.equal(run(["checksums", root]).status, 0);
    await fs.writeFile(join(root, "A"), "b");
    const { status, stderr } = run(["checksums", root]);
    assert.equal(status, 1);
    assert.match(stderr, /symbolic link/);
    assert.equal(await fs.readFile(target, "utf8"), data);
  }
);

test(
  "checksums leaves the manifest as it was when it cannot write",
  { skip: process.platform === "win32" || process.getuid?.() === 0 },
  async (t) => {
    const manifest = JSON.stringify({
      stakeholders_files: [{ filepath: "./A.json", md5: wrong }],
    });
    const root = await pack(t, manifest, { "A.json": "a" });
    // No file can be made in the package, so the new manifest cannot be written.
    await fs.chmod(root, 0o555);
    const { status, stderr } = run(["checksums", root]);
    await fs.chmod(root, 0o755);
    assert.equal(status, 1);
    assert.match(stderr, /EACCES/);
    assert.equal((await manifestOf(root)).toString(), manifest);
    assert.deepEqual((await fs.readdir(root)).sort(), [
      "A.json",
      "Manifest.ocf.json",
    ]);
  }
);
