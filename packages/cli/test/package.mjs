import assert from "node:assert/strict";
import fs from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
import { test } from "node:test";
import { unzipSync, zipSync } from "fflate";
import { manifestName, md5 } from "../lib/manifest.mjs";
import { addRecord, withPackage } from "../lib/package.mjs";
import { run } from "./support/cli.mjs";
import { extend, filepath } from "./support/extend.mjs";
import * as fixtures from "./support/extension-fixture.mjs";
const { current, exported, schemas, stakeholder } = fixtures;

const people = "Stakeholders.ocf.json";
const person = "STAKEHOLDER";
const tx = "TX_CONVERTIBLE_ACCEPTANCE";
const acceptance = { id: "t1", security_id: "s1", date: "2023-01-01" };
const dated = ["--as-of", "2024-01-01"];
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
  const args = ["init", target, ...dated, ...options];
  success(run(args, "i1\nExample\n2020-01-01\nUS\n\n"));
  return target;
}

test("init, add and list a package with multiple types and escaped IDs", async (t) => {
  const dir = await init(t);
  await fs.mkdir(join(dir, "data", manifestName), { recursive: true });
  await fs.mkdir(join(dir, "private"), { mode: 0o100 });
  await fs.mkdir(join(dirname(dir), manifestName));
  const manifest = await json(dir);
  assert.equal(manifest.issuer.legal_name, "Example");
  assert.equal(manifest.as_of, dated[1]);
  assert.deepEqual(manifest.transactions_files, []);
  assert.equal(success(run(["list", dir])), "ISSUER\ti1\tManifest.ocf.json\n");
  refused(run(["init", dir, ...dated]), /new or empty directory/);
  refused(run(["init", dir]), /init requires --as-of/);
  refused(run(["list", dir, "--type", "NOPE"]), /Unknown object_type/);

  const { object_type, ...fields } = stakeholder;
  await fs.writeFile(join(dir, people), "unlisted");
  assert.deepEqual(JSON.parse(success(add(dir, person, fields))), stakeholder);
  assert.equal(await read(dir, people), "unlisted");
  const [first] = (await json(dir)).stakeholders_files;
  const bytes = await read(dir, first.filepath);
  success(add(dir, person, { ...fields, id: "a\tb\\c\nd" }));
  success(add(dir, tx, acceptance));
  const after = await json(dir);
  assert.notEqual(after.generated_at, manifest.generated_at);
  const [original, second] = after.stakeholders_files;
  assert.deepEqual(original, first);
  assert.equal(await read(dir, first.filepath), bytes);
  assert.match(second.filepath, /^\.\/Stakeholders-[0-9a-f-]+\.ocf\.json$/);
  assert.equal(second.md5, md5(await read(dir, second.filepath)));
  const { mode } = await fs.stat(join(dir, second.filepath));
  if (process.platform !== "win32") assert.equal(mode & 0o777, 0o600);
  const rows = [
    "ISSUER\ti1\tManifest.ocf.json",
    "TX_CONVERTIBLE_ACCEPTANCE\tt1\t" + after.transactions_files[0].filepath,
    "STAKEHOLDER\tp1\t" + first.filepath,
    "STAKEHOLDER\ta\\tb\\\\c\\nd\t" + second.filepath,
  ];
  assert.equal(success(run(["list", dir])), rows.join("\n") + "\n");
  const filtered = success(run(["list", dir, "--type", person]));
  assert.equal(filtered, rows.slice(2).join("\n") + "\n");
});

test("directory add preserves aliases and ZIP add updates all matching checksums", async (t) => {
  const dir = await exported(t, current);
  const first = await read(dir, people);
  await extend(dir, { payload: JSON.parse(first) });
  const manifest = await json(dir);
  const [entry] = manifest.profile_files;
  const alias = { ...entry, filepath: "./" + filepath };
  manifest.stakeholders_files.push(entry, alias);
  await fs.writeFile(join(dir, manifestName), JSON.stringify(manifest));
  const zip = join(dirname(dir), "cap.zip");
  const files = {};
  for (const key of [people, filepath, manifestName])
    files[key] = await fs.readFile(join(dir, key));
  await fs.writeFile(zip, zipSync(files));
  for (const target of [dir, zip]) {
    success(add(target, person, { ...stakeholder, id: "p2" }, ...current));
    const listed = success(run(["list", target, "--type", person, ...current]));
    assert.equal(listed.trim().split(/\r?\n/).length, 3);
  }
  assert.equal(await read(dir, people), first);
  assert.equal(await read(dir, filepath), files[filepath].toString());
  const updated = unzipSync(await fs.readFile(zip));
  assert.equal(JSON.parse(Buffer.from(updated[filepath])).items[1].id, "p2");
});

test("add keeps a private manifest and leaves only the listed files", async (t) => {
  const dir = await exported(t);
  const path = join(dir, manifestName);
  await fs.chmod(path, 0o600);
  await fs.chmod(join(dir, people), 0o600);
  success(add(dir, person, { ...stakeholder, id: "p2" }));
  const files = [manifestName];
  for (const { filepath } of (await json(dir)).stakeholders_files)
    files.push(basename(filepath));
  assert.deepEqual((await fs.readdir(dir)).sort(), files.sort());
  if (process.platform !== "win32")
    for (const file of files)
      assert.equal((await fs.stat(join(dir, file))).mode & 0o777, 0o600);
});

test("nested packages cannot share a writable items file", async (t) => {
  const inner = await exported(t);
  const outer = dirname(inner);
  const manifest = await json(inner);
  manifest.stakeholders_files[0].filepath = "export/" + people;
  await fs.writeFile(join(outer, manifestName), JSON.stringify(manifest));
  for (const dir of [inner, outer])
    refused(add(dir, person, stakeholder), /Nested OCF/);
  assert.deepEqual((await json(inner, people)).items, [stakeholder]);
  refused(run(["init", join(outer, "new"), ...dated]), /Nested OCF/);
});

test("invalid inputs and checksum failures leave the package intact", async (t) => {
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
  assert.equal(await read(dir, people), bytes);
  await fs.appendFile(join(dir, people), " ");
  refused(run(["list", dir]), /MD5 checksum mismatch/);
  refused(run(["add", dir, person]), /MD5 checksum mismatch/);
  assert.equal(await read(dir, people), bytes + " ");
  assert.equal(await read(dir), saved);
});

test("only the manifest rename exposes the new record, even for a new category", async (t) => {
  const dir = await exported(t, current);
  const snapshot = () => Promise.all([read(dir), read(dir, people)]);
  const saved = await snapshot();
  t.mock.method(fs, "rename", async (from, to) => {
    assert.ok(to.endsWith(manifestName));
    assert.deepEqual(await snapshot(), saved);
    const rows = success(run(["list", dir, ...current]));
    assert.equal(rows.trim().split(/\r?\n/).length, 2);
    throw new Error("rename failed");
  });
  for (const data of [stakeholder, { ...acceptance, object_type: tx }]) {
    const edit = addRecord(dir, schemas, data.object_type, () => data);
    await assert.rejects(edit, /rename failed/);
    assert.deepEqual((await fs.readdir(dir)).sort(), [manifestName, people]);
    assert.deepEqual(await snapshot(), saved);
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

test("ZIP init publishes only a complete archive at an unused path", async (t) => {
  const source = await init(t, "source", ...current);
  const dir = dirname(source);
  const zip = join(dir, "cap.zip");
  const create = (duringInit) =>
    withPackage(zip, "init", schemas, async (root) => {
      await fs.cp(source, root, { recursive: true });
      await duringInit?.();
    });

  const write = fs.writeFile;
  t.mock.method(
    fs,
    "writeFile",
    async (path, bytes, options) => {
      await write(path, bytes.subarray(0, 1), options);
      await assert.rejects(fs.stat(zip), { code: "ENOENT" });
      throw new Error("partial write");
    },
    { times: 1 }
  );
  await assert.rejects(create(), /partial write/);
  assert.deepEqual(await fs.readdir(dir), ["source"]);

  const competing = create(() => fs.writeFile(zip, "other writer"));
  await assert.rejects(competing, { code: "EEXIST" });
  assert.equal(await fs.readFile(zip, "utf8"), "other writer");
  assert.deepEqual((await fs.readdir(dir)).sort(), ["cap.zip", "source"]);
});

test("a failed open during ZIP init cannot remove another writer's file", async (t) => {
  const source = await init(t, "source", ...current);
  const dir = dirname(source);
  const zip = join(dir, "cap.zip");
  const write = fs.writeFile;
  t.mock.method(fs, "writeFile", async () => {
    // The destination appeared after the initial check. Failure to open a
    // file need not report EEXIST, even if the file is already there.
    await write(zip, "other writer", { flag: "wx" });
    throw Object.assign(new Error("too many open files"), { code: "EMFILE" });
  });
  const create = withPackage(zip, "init", schemas, (root) =>
    fs.cp(source, root, { recursive: true })
  );
  await assert.rejects(create, { code: "EMFILE" });
  assert.equal(await fs.readFile(zip, "utf8"), "other writer");
  assert.deepEqual((await fs.readdir(dir)).sort(), ["cap.zip", "source"]);
});

test("a long ZIP filename leaves room for staging an add", async (t) => {
  const name = "a".repeat(226) + ".ocf.zip";
  const zip = await init(t, name);
  success(add(zip, person, stakeholder));
  success(run(["validate", zip]));
  assert.deepEqual(await fs.readdir(dirname(zip)), [name]);
});

test("ZIP add preserves directory entries and refuses to replace one with a file", async (t) => {
  const zip = await init(t, "cap.zip");
  const entries = unzipSync(await fs.readFile(zip));
  const folder = people + "/";
  entries[folder] = new Uint8Array();
  entries["empty/"] = new Uint8Array();
  const bytes = Buffer.from(zipSync(entries));
  await fs.writeFile(zip, bytes);
  refused(add(zip, person, stakeholder), /Cannot replace ZIP directory/);
  assert.deepEqual(await fs.readFile(zip), bytes);
  success(add(zip, tx, acceptance));
  const updated = unzipSync(await fs.readFile(zip));
  for (const name of [folder, "empty/"])
    assert.deepEqual(updated[name], entries[name]);
  success(run(["validate", zip]));

  entries[folder] = Buffer.from("unexpected data");
  const invalid = Buffer.from(zipSync(entries));
  await fs.writeFile(zip, invalid);
  refused(add(zip, tx, acceptance), /ZIP directory contains data/);
  assert.deepEqual(await fs.readFile(zip), invalid);
});

test("ZIP directory entries reserve names without needing scratch directories", async (t) => {
  const zip = await init(t, "cap.zip");
  const entries = unzipSync(await fs.readFile(zip));
  const nested = people + "/nested/";
  const long = "a".repeat(300) + "/";
  entries[nested] = new Uint8Array();
  entries[long] = new Uint8Array();
  await fs.writeFile(zip, zipSync(entries));

  await withPackage(zip, "list", schemas, async (root) => {
    assert.deepEqual(await fs.readdir(root), [manifestName]);
  });
  success(run(["validate", zip]));
  success(run(["list", zip]));
  refused(add(zip, person, stakeholder), /Cannot replace ZIP directory/);
  success(add(zip, tx, acceptance));
  const updated = unzipSync(await fs.readFile(zip));
  for (const name of [nested, long])
    assert.deepEqual(updated[name], entries[name]);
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
  const bytes = await fs.readFile(zip);
  const files = unzipSync(bytes);
  const extras = ["__proto__", "a/b"];
  assert.deepEqual(Object.keys(files), [manifestName, people, ...extras]);
  for (const key of extras) assert.deepEqual(Buffer.from(files[key]), extra);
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

test("ZIPs enforce size limits, a root manifest and safe, unique paths", async (t) => {
  const zip = await init(t, "test.zip", ...current);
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
  const entries = unzipSync(original);
  const manifest = entries[manifestName];
  const nested = { ["dir/" + manifestName]: manifest };
  await fs.writeFile(zip, zipSync(nested));
  refused(run(["validate", zip]), /test\.zip[\\/]Manifest.ocf.json/);
  await fs.writeFile(zip, zipSync({ ...entries, ...nested }));
  refused(run(["validate", zip]), /Nested OCF/);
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
