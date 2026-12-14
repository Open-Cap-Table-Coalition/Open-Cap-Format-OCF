import assert from "node:assert/strict";
import fs from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { unzipSync, zipSync } from "fflate";
import { manifestName, md5 } from "../lib/manifest.mjs";
import { addRecord, withPackage } from "../lib/package.mjs";
import { run } from "./support/cli.mjs";
import * as fixtures from "./support/extension-fixture.mjs";
const { current, exported, schemas, stakeholder } = fixtures;

const people = "Stakeholders.ocf.json";
const person = "STAKEHOLDER";
const tx = "TX_CONVERTIBLE_ACCEPTANCE";
const acceptance = { id: "t1", security_id: "s1", date: "2023-01-01" };
const dated = ["--as-of", "2024-01-01"];
const answers = "i1\nExample\n2020-01-01\nUS\n\n";
const read = (dir, name = manifestName) => fs.readFile(join(dir, name), "utf8");
const json = async (dir, name) => JSON.parse(await read(dir, name));
const add = (dir, type, data, ...options) =>
  run(["add", dir, type, "--in", "-", ...options], JSON.stringify(data));
function success({ status, stdout, stderr }) {
  assert.equal(status, 0, stderr);
  return stdout;
}
function refused({ status, stdout, stderr }, reason) {
  assert.equal(status, 1, stderr);
  assert.match(stderr, reason);
  assert.equal(stdout, "");
}
async function init(t, name = "package", ...options) {
  const root = await fs.mkdtemp(join(tmpdir(), "ocf-package-test-"));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const target = join(root, name);
  success(run(["init", target, ...dated, ...options], answers));
  return target;
}

test("init prompts for the issuer and writes the smallest valid package", async (t) => {
  const dir = await init(t);
  success(run(["validate", dir]));
  const manifest = await json(dir);
  assert.equal(manifest.issuer.legal_name, "Example");
  assert.equal(manifest.as_of, dated[1]);
  assert.deepEqual(manifest.transactions_files, []);
  assert.equal(success(run(["list", dir])), "ISSUER\ti1\tManifest.ocf.json\n");
  refused(run(["init", dir, ...dated]), /new or empty directory/);
  refused(run(["init", dir]), /init requires --as-of/);
  refused(run(["list", dir, "--type", "NOPE"]), /Unknown object_type/);
});

test("add creates and appends to the right files and list escapes each field", async (t) => {
  const dir = await init(t);
  const before = await json(dir);
  const { object_type, ...fields } = stakeholder;
  assert.deepEqual(JSON.parse(success(add(dir, person, fields))), stakeholder);
  const second = { ...fields, id: "a\tb\\c\nd" };
  const unrelated = join(dir, people + ".ocf-add");
  await fs.writeFile(unrelated, "keep");
  await fs.chmod(join(dir, people), 0o600);
  success(add(dir, person, second));
  assert.equal(await fs.readFile(unrelated, "utf8"), "keep");
  if (process.platform !== "win32")
    assert.equal((await fs.stat(join(dir, people))).mode & 0o777, 0o600);
  const bytes = await read(dir, people);
  success(add(dir, tx, acceptance));
  const manifest = await json(dir);
  assert.notEqual(manifest.generated_at, before.generated_at);
  assert.equal(await read(dir, people), bytes);
  const sum = md5(await read(dir, "Transactions.ocf.json"));
  assert.deepEqual(manifest, {
    ...before,
    generated_at: manifest.generated_at,
    stakeholders_files: [{ filepath: "./" + people, md5: md5(bytes) }],
    transactions_files: [{ filepath: "./Transactions.ocf.json", md5: sum }],
  });
  const rows = [
    "ISSUER\ti1\tManifest.ocf.json",
    "TX_CONVERTIBLE_ACCEPTANCE\tt1\t./Transactions.ocf.json",
    "STAKEHOLDER\tp1\t./Stakeholders.ocf.json",
    "STAKEHOLDER\ta\\tb\\\\c\\nd\t./Stakeholders.ocf.json",
  ];
  assert.equal(success(run(["list", dir])), rows.join("\n") + "\n");
  const filtered = success(run(["list", dir, "--type", person]));
  assert.equal(filtered, rows.slice(2).join("\n") + "\n");
});

test("add uses the last file and updates all its checksums, including extensions", async (t) => {
  const dir = await exported(t, current);
  const manifest = await json(dir);
  const first = await read(dir, people);
  const filepath = "profiles/ocf.example/last.json";
  await fs.mkdir(join(dir, "profiles/ocf.example"), { recursive: true });
  await fs.writeFile(join(dir, filepath), first);
  const entry = { filepath, md5: md5(first) };
  const alias = { ...entry, filepath: "./" + filepath };
  manifest.stakeholders_files.push(entry, alias);
  manifest.profiles = [{ id: "ocf.example", version: "1.0.0" }];
  manifest.profile_files = [entry];
  await fs.writeFile(join(dir, manifestName), JSON.stringify(manifest));
  success(add(dir, person, { ...stakeholder, id: "p2" }, ...current));
  success(run(["validate", dir, ...current]));
  assert.equal(await read(dir, people), first);
  assert.equal((await json(dir, filepath)).items[1].id, "p2");
  const listed = success(run(["list", dir, "--type", person, ...current]));
  assert.equal(listed.trim().split(/\r?\n/).length, 3);
  const parent = join(dir, "profiles");
  const moved = parent + "-old";
  const pending = addRecord(dir, schemas, person, async () => {
    await fs.rename(parent, moved);
    await fs.cp(moved, parent, { recursive: true });
    return stakeholder;
  });
  await assert.rejects(pending, /changed during add/);
  assert.equal((await json(dir, filepath)).items.length, 2);
});

test("invalid inputs, checksum failures and unlisted files leave the package intact", async (t) => {
  const dir = await exported(t);
  const saved = await read(dir);
  const bytes = await read(dir, people);
  refused(add(dir, person, { id: "p2" }), /<stdin> \/name must have required/);
  refused(run(["add", dir, "ISSUER"]), /ISSUER is not kept in an items file/);
  refused(add(dir, tx, stakeholder), /\/object_type conflicts with/);
  refused(add(dir, "TX_NOPE", stakeholder), /Unknown object_type/);
  refused(run(["add", dir]), /^ocf describe TYPE/);
  refused(run(["add", dir, person], "p9\n"), /Input ended at: \/name/);
  refused(run(["add", dir, tx], "t\nbad\ns\n\n"), /\/date must match format/);
  const unlisted = join(dir, "Transactions.ocf.json");
  await fs.writeFile(unlisted, "keep");
  refused(add(dir, tx, acceptance), /is not listed/);
  assert.equal(await fs.readFile(unlisted, "utf8"), "keep");
  assert.equal(await read(dir, people), bytes);
  await fs.appendFile(join(dir, people), " ");
  refused(run(["list", dir]), /MD5 checksum mismatch/);
  refused(run(["add", dir, person]), /MD5 checksum mismatch/);
  assert.equal(await read(dir, people), bytes + " ");
  assert.equal(await read(dir), saved);
});

test("a failed manifest rename restores an existing file or removes a new one", async (t) => {
  const dir = await exported(t, current);
  const saved = await read(dir);
  const bytes = await read(dir, people);
  const rename = fs.rename;
  t.mock.method(fs, "rename", async (from, to) => {
    if (to.endsWith(manifestName)) throw new Error("rename failed");
    return rename(from, to);
  });
  for (const data of [stakeholder, { ...acceptance, object_type: tx }]) {
    const edit = addRecord(dir, schemas, data.object_type, () => data);
    await assert.rejects(edit, /rename failed/);
    assert.deepEqual((await fs.readdir(dir)).sort(), [manifestName, people]);
    assert.equal(await read(dir, people), bytes);
    assert.equal(await read(dir), saved);
  }
});

test("a second add cannot silently overwrite a completed edit", async (t) => {
  const dir = await exported(t, current);
  const pending = addRecord(dir, schemas, person, () => {
    success(add(dir, tx, acceptance, ...current));
    return stakeholder;
  });
  await assert.rejects(pending, /changed during add/);
  success(run(["validate", dir, ...current]));
  assert.equal((await json(dir, people)).items.length, 1);
  assert.equal((await json(dir)).transactions_files.length, 1);
});

test("add prompts for required fields, optional fields and nested choices", async (t) => {
  const dir = await init(t);
  const asked = run(["add", dir, person], "\nA Lee\n\nINDIVIDUAL\n\n");
  const record = JSON.parse(success(asked));
  assert.match(record.id, /^[0-9a-f]{8}-[0-9a-f]{4}-/);
  assert.deepEqual(record, { ...stakeholder, id: record.id });
  assert.match(asked.stderr, /\/name\/legal_name: /);
  const input =
    "w1\n2024-02-01\nw-sec-1\nW-1\np1\n0\n1.00\nUSD\n" +
    "1\nELECTIVE_AT_WILL\nT1\nWARRANT_CONVERSION_RIGHT\n3\n" +
    "1000\nconverts_to_stock_class_id\ncommon\n\nnope\n\nquantity\n1000\n\n";
  const built = run(["add", dir, "TX_WARRANT_ISSUANCE"], input);
  const issued = JSON.parse(success(built));
  assert.match(built.stderr, /1\) AUTOMATIC_ON_CONDITION/);
  assert.match(built.stderr, /Not one of the fields listed: nope/);
  assert.equal(issued.quantity, "1000");
  const [{ type, conversion_right: right }] = issued.exercise_triggers;
  assert.equal(type, "ELECTIVE_AT_WILL");
  assert.equal(right.conversion_mechanism.converts_to_quantity, "1000");
  assert.equal(right.converts_to_stock_class_id, "common");
});

test("a renamed issuance prompts for the selected version's required price", async (t) => {
  const dir = await exported(t, current);
  const args = ["add", dir, "TX_PLAN_SECURITY_ISSUANCE", ...current];
  const issue = (version, kind, price = "") => {
    const fields = `${version}\n\n2024-01-01\ns\nCA-1\np1\n0\n${kind}\n50\n1\n0\n${price}\n`;
    return JSON.parse(success(run(args, fields)));
  };
  const option = issue(1, "OPTION", "50\nUSD\n");
  assert.deepEqual(option.exercise_price, { amount: "50", currency: "USD" });
  assert.equal(option.expiration_date, null);
  assert.equal(issue(2, "RSU").exercise_price, undefined);
  assert.equal(issue(2, "CSAR", "25\nUSD\n").base_price.amount, "25");
  const event = ["add", dir, "CE_STAKEHOLDER_RELATIONSHIP", ...current];
  const input = "e\n2024-01-01\np1\nrelationship_started\nEMPLOYEE\n\n";
  const record = JSON.parse(success(run(event, input)));
  assert.equal(record.relationship_started, "EMPLOYEE");
});

test("ZIP edits preserve other files and never publish a refused change", async (t) => {
  const zip = await init(t, "new/cap.ocf.zip");
  refused(run(["init", zip, ...dated]), /Output must not exist yet/);
  const entries = unzipSync(await fs.readFile(zip));
  const extra = Buffer.from("keep");
  const archive = { ...entries, ["__proto__"]: extra, "a/b": extra };
  await fs.writeFile(zip, zipSync(archive));
  await fs.chmod(zip, 0o600);
  success(add(zip, person, stakeholder));
  if (process.platform !== "win32")
    assert.equal((await fs.stat(zip)).mode & 0o777, 0o600);
  success(run(["validate", zip]));
  assert.match(success(run(["list", zip])), /STAKEHOLDER\tp1\t/);
  const bytes = await fs.readFile(zip);
  const files = unzipSync(bytes);
  const names = [manifestName, people, "__proto__", "a/b"];
  assert.deepEqual(Object.keys(files), names);
  for (const key of ["__proto__", "a/b"])
    assert.deepEqual(Buffer.from(files[key]), extra);
  refused(add(zip, person, {}), /must have required/);
  assert.deepEqual(await fs.readFile(zip), bytes);
  files[people] = Buffer.concat([files[people], extra]);
  const tampered = Buffer.from(zipSync(files));
  await fs.writeFile(zip, tampered);
  refused(add(zip, person, stakeholder), /cap.ocf.zip.*MD5 checksum mismatch/);
  assert.deepEqual(await fs.readFile(zip), tampered);
  const invalid = { ...JSON.parse(Buffer.from(files[manifestName])), as_of: 1 };
  const bad = Buffer.from(JSON.stringify(invalid));
  await fs.writeFile(zip, zipSync({ [manifestName]: bad }));
  const result = run(["validate", zip, "--json"]);
  assert.equal(result.status, 1);
  const [error] = JSON.parse(result.stderr).errors;
  assert.equal(error.path, "/as_of");
  assert.equal(error.source, join(zip, manifestName));
});

test("ZIPs require a root manifest and safe, unique paths", async (t) => {
  const zip = await init(t, "test.zip");
  const entries = unzipSync(await fs.readFile(zip));
  const manifest = entries[manifestName];
  await fs.writeFile(zip, zipSync({ ["dir/" + manifestName]: manifest }));
  refused(run(["validate", zip]), /test\.zip[\\/]Manifest.ocf.json/);
  for (const name of ["../escape", "a//b", "a\\b", "/abs", "D:/abs", "../"]) {
    await fs.writeFile(zip, zipSync({ ...entries, [name]: manifest }));
    refused(run(["validate", zip]), /Invalid ZIP path/);
  }
  // Give two central directory entries the same name.
  const other = "another-file.json";
  const duplicate = Buffer.from(zipSync({ ...entries, [other]: manifest }));
  duplicate.write(manifestName, duplicate.lastIndexOf(other));
  await fs.writeFile(zip, duplicate);
  refused(run(["validate", zip]), /duplicate entry/);
  await fs.writeFile(zip, JSON.stringify(stakeholder));
  for (const format of ["json", "jsonl"])
    success(run(["validate", zip, "--format", format]));
});

test("ZIP limits apply before reading and before publishing", async (t) => {
  const zip = await init(t, "size.zip", ...current);
  const original = await fs.readFile(zip);
  const edit = withPackage(zip, "add", schemas, async (dir) => {
    const path = join(dir, "large");
    await fs.writeFile(path, "");
    await fs.truncate(path, 512 * 1024 * 1024);
  });
  await assert.rejects(edit, /would unpack to over 512 MiB/);
  assert.deepEqual(await fs.readFile(zip), original);
  await fs.truncate(zip, 512 * 1024 * 1024 + 1);
  refused(run(["validate", zip]), /ZIP exceeds 512 MiB/);
});

test("cleanup errors still return the committed record with warnings", async (t) => {
  const dir = await exported(t, current);
  const zip = await init(t, "cap.zip", ...current);
  const remove = fs.rm;
  t.mock.method(fs, "rm", async (...args) => {
    await remove(...args);
    throw new Error("cleanup failed");
  });
  for (const target of [dir, zip]) {
    const edit = (root, scratch) =>
      addRecord(root, schemas, person, () => stakeholder, scratch);
    const { data, warnings } = await withPackage(target, "add", schemas, edit);
    assert.deepEqual(data, stakeholder);
    assert.equal(warnings.length, target === dir ? 1 : 2);
    assert.match(warnings[0], /cleanup failed/);
    success(run(["validate", target, ...current]));
  }
  t.mock.restoreAll();
});
