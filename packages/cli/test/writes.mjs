import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import {
  chmod,
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  rename,
  rm,
  stat,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { run } from "./support/cli.mjs";
import { current, exported } from "./support/extension-fixture.mjs";

const person = (id) => ({
  id,
  name: { legal_name: "A Lee" },
  stakeholder_type: "INDIVIDUAL",
});
const add = (target, id, ...options) =>
  run(
    ["add", target, "STAKEHOLDER", "--in", "-", ...options],
    JSON.stringify(person(id))
  );
const mode = async (path) => (await stat(path)).mode & 0o777;

async function initialized(t, name) {
  const root = await mkdtemp(join(tmpdir(), "ocf-cli-writes-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const issuer = join(root, "issuer.json");
  await writeFile(
    issuer,
    JSON.stringify({
      id: "i1",
      object_type: "ISSUER",
      legal_name: "Example",
      formation_date: "2020-01-01",
      country_of_formation: "US",
    })
  );
  const target = join(root, name);
  const init = ["init", target, "--issuer", issuer, "--as-of", "2024-01-01"];
  assert.equal(run(init).status, 0);
  return { root, target };
}

test("list escapes the tabs and backslashes in a field", async (t) => {
  const { target } = await initialized(t, "package");
  assert.equal(add(target, "a\tb\\c").status, 0);
  const listed = run(["list", target, "--type", "STAKEHOLDER"]);
  assert.equal(
    listed.stdout,
    "STAKEHOLDER\ta\\tb\\\\c\t./Stakeholders.ocf.json\n"
  );
});

test(
  "add keeps the permissions of what it replaces and leaves nothing beside it",
  { skip: process.platform === "win32" && "POSIX permissions" },
  async (t) => {
    const { target } = await initialized(t, "package");
    assert.equal(add(target, "p1").status, 0);
    const files = ["Manifest.ocf.json", "Stakeholders.ocf.json"];
    for (const file of files) await chmod(join(target, file), 0o600);
    assert.equal(add(target, "p2").status, 0);
    for (const file of files)
      assert.equal(await mode(join(target, file)), 0o600);
    assert.deepEqual((await readdir(target)).sort(), files);
    const zipped = await initialized(t, "cap.ocf.zip");
    await chmod(zipped.target, 0o600);
    assert.equal(add(zipped.target, "p1").status, 0);
    assert.equal(await mode(zipped.target), 0o600);
    const beside = (await readdir(zipped.root)).sort();
    assert.deepEqual(beside, ["cap.ocf.zip", "issuer.json"]);
  }
);

test("a zip whose name is near the length limit can still be added to", async (t) => {
  // A staging name built from this one would pass 255 bytes.
  const { target } = await initialized(t, "a".repeat(226) + ".ocf.zip");
  const added = add(target, "p1");
  assert.equal(added.status, 0, added.stderr);
});

test("add updates every entry that names its file, in an extension's list too", async (t) => {
  const out = await exported(t, current);
  // The stakeholders file sits in an extension's folder, listed by both.
  const filepath = "profiles/ocf.example/Stakeholders.ocf.json";
  await mkdir(join(out, "profiles", "ocf.example"), { recursive: true });
  await rename(join(out, "Stakeholders.ocf.json"), join(out, filepath));
  const path = join(out, "Manifest.ocf.json");
  const manifest = JSON.parse(await readFile(path, "utf8"));
  const bytes = await readFile(join(out, filepath));
  const md5 = createHash("md5").update(bytes).digest("hex");
  manifest.stakeholders_files = [{ filepath: "./" + filepath, md5 }];
  manifest.profiles = [{ id: "ocf.example", version: "1.0.0" }];
  manifest.profile_files = [{ filepath, md5 }];
  await writeFile(path, JSON.stringify(manifest));
  assert.equal(run(["validate", out, ...current]).status, 0);
  const added = add(out, "p2", ...current);
  assert.equal(added.status, 0, added.stderr);
  const validated = run(["validate", out, ...current]);
  assert.equal(validated.status, 0, validated.stderr);
});
