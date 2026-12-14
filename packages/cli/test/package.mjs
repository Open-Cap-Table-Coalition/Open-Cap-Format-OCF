import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { unzipSync, zipSync } from "fflate";
import { run } from "./support/cli.mjs";

const md5 = (bytes) => createHash("md5").update(bytes).digest("hex");
const issuer = {
  id: "i1",
  object_type: "ISSUER",
  legal_name: "Example",
  formation_date: "2020-01-01",
  country_of_formation: "US",
};
const person = (id, legal_name = "A Lee") => ({
  id,
  name: { legal_name },
  stakeholder_type: "INDIVIDUAL",
});
const acceptance = { id: "t1", security_id: "s1", date: "2023-01-01" };

// A folder for one test, holding issuer.json, and an initialized package.
async function initialized(t, name = "package") {
  const root = await mkdtemp(join(tmpdir(), "ocf-cli-package-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  await writeFile(join(root, "issuer.json"), JSON.stringify(issuer));
  const target = join(root, name);
  const init = ["init", target, "--issuer", join(root, "issuer.json")];
  const result = run([...init, "--as-of", "2024-01-01"]);
  assert.equal(result.status, 0, result.stderr);
  return { root, target, init };
}
const add = (target, type, record) =>
  run(["add", target, type, "--in", "-"], JSON.stringify(record));
const read = async (dir, file) => JSON.parse(await readFile(join(dir, file)));
const text = (dir, file) => readFile(join(dir, file), "utf8");
const lines = ({ stdout }) => stdout.trim().split("\n");

test("init writes a package that validates and lists only its issuer", async (t) => {
  const { target, init } = await initialized(t);
  assert.equal(run(["validate", target]).status, 0);
  const manifest = await read(target, "Manifest.ocf.json");
  assert.deepEqual(manifest.issuer, issuer);
  assert.equal(manifest.as_of, "2024-01-01");
  assert.deepEqual(manifest.transactions_files, []);
  const listed = run(["list", target]);
  assert.equal(listed.status, 0, listed.stderr);
  assert.equal(listed.stdout, "ISSUER\ti1\tManifest.ocf.json\n");
  const again = run([...init, "--as-of", "2024-01-01"]);
  assert.equal(again.status, 1);
  assert.match(again.stderr, /Output must be a new or empty directory/);
  const undated = run(["init", target + "2", "--issuer", init[3]]);
  assert.equal(undated.status, 1);
  assert.match(undated.stderr, /init requires --as-of/);
});

test("add puts each record in the file for its type and updates only its checksum", async (t) => {
  const { target } = await initialized(t);
  const before = await read(target, "Manifest.ocf.json");
  const first = add(target, "STAKEHOLDER", person("p1"));
  assert.equal(first.status, 0, first.stderr);
  assert.deepEqual(JSON.parse(first.stdout), {
    ...person("p1"),
    object_type: "STAKEHOLDER",
  });
  assert.equal(add(target, "STAKEHOLDER", person("p2")).status, 0);
  const tx = add(target, "TX_CONVERTIBLE_ACCEPTANCE", acceptance);
  assert.equal(tx.status, 0, tx.stderr);
  const manifest = await read(target, "Manifest.ocf.json");
  const people = await readFile(join(target, "Stakeholders.ocf.json"));
  assert.deepEqual(manifest.stakeholders_files, [
    { filepath: "./Stakeholders.ocf.json", md5: md5(people) },
  ]);
  assert.deepEqual(
    JSON.parse(people).items.map(({ id }) => id),
    ["p1", "p2"]
  );
  assert.equal(manifest.transactions_files.length, 1);
  const unchanged = (m) => ({
    ...m,
    generated_at: undefined,
    stakeholders_files: undefined,
    transactions_files: undefined,
  });
  assert.deepEqual(unchanged(manifest), unchanged(before));
  assert.notEqual(manifest.generated_at, before.generated_at);
  assert.equal(run(["validate", target]).status, 0);
  assert.deepEqual(lines(run(["list", target])), [
    "ISSUER\ti1\tManifest.ocf.json",
    "TX_CONVERTIBLE_ACCEPTANCE\tt1\t./Transactions.ocf.json",
    "STAKEHOLDER\tp1\t./Stakeholders.ocf.json",
    "STAKEHOLDER\tp2\t./Stakeholders.ocf.json",
  ]);
  const people2 = run(["list", target, "--type", "STAKEHOLDER"]);
  assert.equal(lines(people2).length, 2);
  const unknown = run(["list", target, "--type", "NOPE"]);
  assert.equal(unknown.status, 1);
  assert.match(unknown.stderr, /Unknown object_type: "NOPE"/);
  // Every entry that names the file gets its new checksum.
  const [entry] = manifest.stakeholders_files;
  manifest.stakeholders_files.push({
    ...entry,
    filepath: entry.filepath.slice(2),
  });
  await writeFile(join(target, "Manifest.ocf.json"), JSON.stringify(manifest));
  assert.equal(add(target, "STAKEHOLDER", person("p3")).status, 0);
  assert.equal(run(["validate", target]).status, 0);
  // An id is printed on one line, whatever it holds.
  assert.equal(add(target, "STAKEHOLDER", person("a\nb")).status, 0);
  assert.match(run(["list", target]).stdout, /\nSTAKEHOLDER\ta\\nb\t/);
});

test("add refuses what it cannot add and leaves the package as it was", async (t) => {
  const { target } = await initialized(t);
  assert.equal(add(target, "STAKEHOLDER", person("p1")).status, 0);
  const snapshot = async () => [
    await text(target, "Manifest.ocf.json"),
    await text(target, "Stakeholders.ocf.json"),
  ];
  const saved = await snapshot();
  for (const [args, input, message] of [
    [["STAKEHOLDER"], { id: "p2" }, /<stdin> \/name must have required/],
    [["ISSUER"], issuer, /ISSUER is not kept in an items file/],
    [["STAKEHOLDER"], issuer, /\/object_type conflicts with STAKEHOLDER/],
    [["TX_NOPE"], person("p2"), /Unknown object_type: "TX_NOPE"/],
    [[], undefined, /^ocf describe TYPE/],
  ]) {
    const result = run(
      ["add", target, ...args, "--in", "-"],
      JSON.stringify(input)
    );
    assert.equal(result.status, 1, args.join(" "));
    assert.match(result.stderr, message);
    assert.equal(result.stdout, "");
  }
  assert.deepEqual(await snapshot(), saved);
  // A file that fails its checksum is not rewritten with a new one.
  await writeFile(join(target, "Stakeholders.ocf.json"), saved[1] + " ");
  const tampered = add(target, "STAKEHOLDER", person("p2"));
  assert.equal(tampered.status, 1);
  assert.match(tampered.stderr, /Stakeholders.ocf.json MD5 checksum mismatch/);
  assert.equal(await text(target, "Manifest.ocf.json"), saved[0]);
  // A file the manifest does not list is not overwritten.
  await writeFile(join(target, "Transactions.ocf.json"), "keep");
  await writeFile(join(target, "Stakeholders.ocf.json"), saved[1]);
  const unlisted = add(target, "TX_CONVERTIBLE_ACCEPTANCE", acceptance);
  assert.equal(unlisted.status, 1);
  assert.match(unlisted.stderr, /Transactions.ocf.json is not listed/);
  assert.equal(await text(target, "Transactions.ocf.json"), "keep");
});

test("add asks for each field the schema requires when no record is given", async (t) => {
  const { target } = await initialized(t);
  // Enter for a new id, the name, the stakeholder type by name, then done.
  const answers = ["", "A Lee", "", "INDIVIDUAL", ""];
  const asked = run(["add", target, "STAKEHOLDER"], answers.join("\n") + "\n");
  assert.equal(asked.status, 0, asked.stderr);
  const record = JSON.parse(asked.stdout);
  assert.match(record.id, /^[0-9a-f]{8}-[0-9a-f]{4}-/);
  assert.deepEqual(record.name, { legal_name: "A Lee" });
  assert.equal(record.stakeholder_type, "INDIVIDUAL");
  assert.match(asked.stderr, /\/name\/legal_name: /);
  // A warrant's exercise trigger is built by choosing each flavor.
  const warrant = [
    ...["w1", "2024-02-01", "w-sec-1", "W-1", "p1", "0", "1.00", "USD"],
    ...["1", "ELECTIVE_AT_WILL", "T1", "WARRANT_CONVERSION_RIGHT", "3"],
    ...["1000", "converts_to_stock_class_id", "common", ""],
    ...["nope", "", "quantity", "1000", ""],
  ];
  const built = run(
    ["add", target, "TX_WARRANT_ISSUANCE"],
    warrant.join("\n") + "\n"
  );
  assert.equal(built.status, 0, built.stderr);
  assert.match(built.stderr, /1\) AUTOMATIC_ON_CONDITION/);
  assert.match(built.stderr, /Not one of the fields listed: nope/);
  const issued = JSON.parse(built.stdout);
  assert.equal(issued.quantity, "1000");
  const [{ type, conversion_right: right }] = issued.exercise_triggers;
  assert.equal(type, "ELECTIVE_AT_WILL");
  assert.equal(right.conversion_mechanism.converts_to_quantity, "1000");
  assert.equal(right.converts_to_stock_class_id, "common");
  // Input that ends before the record does adds nothing.
  const saved = await text(target, "Manifest.ocf.json");
  const ended = run(["add", target, "STAKEHOLDER"], "p9\n");
  assert.equal(ended.status, 1);
  assert.match(ended.stderr, /Input ended at: \/name\/legal_name:/);
  assert.equal(await text(target, "Manifest.ocf.json"), saved);
  // A record that the answers leave invalid is refused.
  const late = run(
    ["add", target, "TX_CONVERTIBLE_ACCEPTANCE"],
    "t\nnot-a-date\ns\n\n"
  );
  assert.equal(late.status, 1);
  assert.match(late.stderr, /\/date must match format "date"/);
});

test("a zip package is read, changed and validated like a directory", async (t) => {
  const { root, target, init } = await initialized(t, "new/cap.ocf.zip");
  assert.equal(add(target, "STAKEHOLDER", person("p1")).status, 0);
  assert.equal(run(["validate", target]).status, 0);
  assert.deepEqual(lines(run(["list", target])), [
    "ISSUER\ti1\tManifest.ocf.json",
    "STAKEHOLDER\tp1\t./Stakeholders.ocf.json",
  ]);
  const entries = unzipSync(await readFile(target));
  assert.deepEqual(Object.keys(entries), [
    "Manifest.ocf.json",
    "Stakeholders.ocf.json",
  ]);
  const manifest = JSON.parse(Buffer.from(entries["Manifest.ocf.json"]));
  assert.equal(
    manifest.stakeholders_files[0].md5,
    md5(entries["Stakeholders.ocf.json"])
  );
  // The target is refused before the issuer's fields are asked for.
  const exists = run(["init", target, "--as-of", "2024-01-01"], "");
  assert.equal(exists.status, 1);
  assert.equal(exists.stderr, "Output must not exist yet: " + target + "\n");
  // Problems name the zip, not the folder it was unpacked into.
  const zipped = async (name, files) => {
    const path = join(root, name);
    await writeFile(path, zipSync(files));
    return run(["validate", path]);
  };
  const people = entries["Stakeholders.ocf.json"];
  const mismatch = await zipped("bad.zip", {
    ...entries,
    "Stakeholders.ocf.json": Buffer.concat([people, Buffer.from(" ")]),
  });
  assert.equal(mismatch.status, 1);
  assert.match(mismatch.stderr, /^\.\/Stakeholders.ocf.json MD5 checksum/);
  const invalid = await zipped("invalid.zip", {
    ...entries,
    "Manifest.ocf.json": Buffer.from(JSON.stringify({ ...manifest, as_of: 1 })),
  });
  assert.equal(invalid.status, 1);
  assert.match(invalid.stderr, /^\S*invalid\.zip\/Manifest\.ocf\.json \/as_of/);
  assert.doesNotMatch(invalid.stderr, /ocf-package-/);
  const nested = await zipped("nested.zip", {
    "folder/Manifest.ocf.json": entries["Manifest.ocf.json"],
  });
  assert.equal(nested.status, 1);
  assert.match(nested.stderr, /nested\.zip\/Manifest\.ocf\.json/);
  for (const name of ["../escape.json", "a//b.json", "a\\b.json"]) {
    const unsafe = await zipped("unsafe.zip", { ...entries, [name]: people });
    assert.equal(unsafe.status, 1, name);
    assert.match(unsafe.stderr, /entry is not a relative path/);
  }
  await mkdir(join(root, "empty"));
  assert.equal(run(["add", join(root, "empty"), "STAKEHOLDER"]).status, 1);
});
