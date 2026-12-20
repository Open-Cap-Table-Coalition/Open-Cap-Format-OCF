import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { catalog, localSchemas } from "../lib/schema.mjs";
import { run } from "./support/cli.mjs";

const schemaDir = fileURLToPath(new URL("../../../schema", import.meta.url));
const stakeholder = {
  object_type: "STAKEHOLDER",
  id: "p1",
  name: { legal_name: "A Lee" },
  stakeholder_type: "INDIVIDUAL",
};

// Writes an OCF file and validates it with the checked-out schemas.
async function validated(t, data, ...options) {
  const root = await mkdtemp(join(tmpdir(), "ocf-cli-files-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const file = join(root, "Stakeholders.ocf.json");
  await writeFile(file, JSON.stringify(data));
  const result = run(["validate", file, "--schema-dir", schemaDir, ...options]);
  return { ...result, file };
}

test("a file is valid here when the repository's validator says so", async (t) => {
  const { status, stderr } = await validated(t, {
    file_type: "OCF_STAKEHOLDERS_FILE",
    items: [stakeholder],
  });
  assert.equal(status, 0, stderr);
});

test("a record that is wrong is reported once, against the schema of its own type", async (t) => {
  const items = [
    stakeholder,
    { ...stakeholder, id: "p2", object_type: "TX_NO_SUCH_TYPE" },
    { ...stakeholder, id: "p3", name: {} },
    null,
  ];
  const data = { file_type: "OCF_STAKEHOLDERS_FILE", items };
  const text = await validated(t, data);
  assert.equal(text.status, 1);
  assert.equal(text.stdout, "");
  // Not the errors of every schema the file's items could have matched.
  assert.deepEqual(text.stderr.trim().split("\n"), [
    text.file +
      ' /items/1/object_type "TX_NO_SUCH_TYPE" is not an OCF object type',
    text.file +
      " /items/2/name/legal_name must have required property 'legal_name'",
    text.file + " /items/3 must be object",
  ]);
  const json = await validated(t, data, "--json");
  assert.equal(json.status, 1);
  assert.deepEqual(JSON.parse(json.stderr).errors, [
    {
      source: json.file,
      path: "/items/1/object_type",
      message: '"TX_NO_SUCH_TYPE" is not an OCF object type',
    },
    {
      source: json.file,
      path: "/items/2/name/legal_name",
      keyword: "required",
      message: "must have required property 'legal_name'",
    },
    { source: json.file, path: "/items/3", message: "must be object" },
  ]);
});

test("a versioned record is reported against the version its fields select", async (t) => {
  const sample = new URL(
    "../../../samples/Transactions.ocf.json",
    import.meta.url
  );
  const { items } = JSON.parse(await readFile(sample));
  const stock = items.find((item) => item.object_type === "TX_STOCK_ISSUANCE");
  // A v1 issuance, by its vesting terms: v2 would add that it does not know them.
  const record = {
    ...stock,
    vesting_terms_id: "v1",
    certificate_type: "PAPER",
  };
  const data = { file_type: "OCF_TRANSACTIONS_FILE", items: [record] };
  for (const options of [[], ["--json"]]) {
    const { status, stderr } = await validated(t, data, ...options);
    assert.equal(status, 1);
    assert.match(stderr, /\/items\/0\/certificate_type/);
    assert.doesNotMatch(stderr, /vesting_terms_id|anyOf/);
  }
});

test("a valid record in a file that does not hold its type is named", async (t) => {
  const { status, stderr, file } = await validated(t, {
    file_type: "OCF_STOCK_CLASSES_FILE",
    items: [stakeholder],
  });
  assert.equal(status, 1);
  assert.equal(
    stderr.trim(),
    file +
      " /items/0 a valid STAKEHOLDER, which OCF_STOCK_CLASSES_FILE does not accept among its items"
  );
});

test("a file checked as one type is refused if it says it is another", async () => {
  const schemas = catalog(await localSchemas(schemaDir));
  const file = { file_type: "OCF_STAKEHOLDERS_FILE", items: [stakeholder] };
  schemas.checkFile("OCF_STAKEHOLDERS_FILE", file, "listed");
  // Everything else wrong with it, as the listed type, is reported too.
  assert.throws(
    () => schemas.checkFile("OCF_STOCK_CLASSES_FILE", file, "listed"),
    {
      message: [
        'listed /file_type must be equal to constant: "OCF_STOCK_CLASSES_FILE"',
        "listed /items/0 a valid STAKEHOLDER, which OCF_STOCK_CLASSES_FILE does not accept among its items",
      ].join("\n"),
    }
  );
  const nameless = { ...file, items: [{ ...stakeholder, name: {} }] };
  assert.throws(
    () => schemas.checkFile("OCF_STOCK_CLASSES_FILE", nameless, "listed"),
    {
      message: [
        'listed /file_type must be equal to constant: "OCF_STOCK_CLASSES_FILE"',
        "listed /items/0/name/legal_name must have required property 'legal_name'",
      ].join("\n"),
    }
  );
  assert.throws(() => schemas.checkFile("OCF_NO_SUCH_FILE", file, "listed"), {
    message: "listed unknown file type OCF_NO_SUCH_FILE",
  });
  for (const [value, message] of [
    [null, "listed an OCF file is a JSON object"],
    [[], "listed an OCF file is a JSON object"],
    [
      {},
      [
        'listed /file_type must be equal to constant: "OCF_STAKEHOLDERS_FILE"',
        "listed /items must have required property 'items'",
      ].join("\n"),
    ],
  ])
    assert.throws(
      () => schemas.checkFile("OCF_STAKEHOLDERS_FILE", value, "listed"),
      { message }
    );
});

test("a record on its own is checked the same way", async () => {
  const schemas = catalog(await localSchemas(schemaDir));
  schemas.validate(stakeholder, "record");
  for (const [value, message] of [
    [
      { ...stakeholder, object_type: "NOPE" },
      'record /object_type "NOPE" is not an OCF object type',
    ],
    [
      { id: "p1" },
      "record /object_type must be a string that names an OCF object type",
    ],
    [7, "record must be object"],
    [null, "record must be object"],
  ])
    assert.throws(() => schemas.validate(value, "record"), { message });
});

test("two schemas that declare one file type are refused", async () => {
  const schemas = await localSchemas(schemaDir);
  const original = schemas["files/StakeholdersFile.schema.json"];
  schemas["files/OtherFile.schema.json"] = {
    ...original,
    $id: original.$id.replace("StakeholdersFile", "OtherFile"),
  };
  assert.throws(
    () => catalog(schemas),
    /StakeholdersFile\.schema\.json and .*OtherFile\.schema\.json both declare OCF_STAKEHOLDERS_FILE/
  );
});

test("a schema source without file schemas still checks records", async () => {
  const records = Object.entries(await localSchemas(schemaDir)).filter(
    ([path]) => !path.startsWith("files/")
  );
  catalog(Object.fromEntries(records)).validate(stakeholder, "p1");
});
