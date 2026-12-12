import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { verifyDirectory } from "../lib/export.mjs";
import { catalog, localSchemas } from "../lib/schema.mjs";
import { run } from "./support/cli.mjs";
import { main_schema_base } from "../build/RefRebase.js";
import { extend, filepath } from "./support/extend.mjs";
import {
  checkRegistry,
  current,
  exported,
  registered,
  registryDir,
  registryWith,
  releaseSource,
  schemas,
  stakeholder,
} from "./support/extension-fixture.mjs";

const ref = (name) => ({ $ref: "#/definitions/" + name });
const record = (type) => ({
  type: "object",
  properties: { object_type: { const: type }, id: { type: "string" } },
  required: ["object_type", "id"],
  additionalProperties: false,
});
// Copies the test registry and gives a profile's schema a record type.
async function registryWithHolds(t, { type = "TX_EXAMPLE_HOLD", rows = [] }) {
  const dir = await registryWith(t, {}, ...rows);
  const path = join(dir, "profiles/ocf.example/1.0.0/schema.json");
  const schema = JSON.parse(await readFile(path));
  schema.properties.holds = { type: "array", items: ref("Hold") };
  schema.definitions = { Hold: record(type) };
  await writeFile(path, JSON.stringify(schema));
  return { dir, path, schema };
}
// A reference narrowed to one object type, as OCIP-0001 writes it.
const narrowed = (reference, type) => ({
  allOf: [
    reference,
    {
      type: "object",
      properties: { object_type: { const: type } },
      required: ["object_type"],
    },
  ],
});
const hold = { object_type: "TX_EXAMPLE_HOLD", id: "h1" };

test("a reference must name a core object present in the export", async (t) => {
  const out = await exported(t, current);
  const reference = (object_id) => ({
    payload: {
      date: "2024-01-01",
      about: { object_type: "STAKEHOLDER", object_id },
    },
  });
  await extend(out, reference("p1"));
  assert.deepEqual(await checkRegistry(out), []);
  await extend(out, reference("p2"));
  await assert.rejects(
    checkRegistry(out),
    /references missing object STAKEHOLDER:p2/
  );
});

test("extension records can inherit their id from a release schema", async (t) => {
  const source = await releaseSource(t);
  const out = await exported(t, source);
  const validate = [
    "validate",
    out,
    ...source,
    "--include-extensions",
    "--registry-dir",
  ];
  const { dir, path, schema } = await registryWithHolds(t, {});
  schema.definitions.Hold = {
    type: "object",
    allOf: [
      { $ref: main_schema_base + "primitives/objects/Object.schema.json" },
    ],
    properties: {
      id: {},
      comments: {},
      object_type: { const: hold.object_type },
    },
    additionalProperties: false,
  };
  await writeFile(path, JSON.stringify(schema));
  await extend(out, {
    payload: {
      date: "2024-01-01",
      holds: [hold],
      about: { object_type: hold.object_type, object_id: hold.id },
    },
  });
  const inherited = run([...validate, dir]);
  assert.equal(inherited.status, 0, inherited.stderr);
});

test("references accept the object types of included extensions, in extension files only", async (t) => {
  const out = await exported(t, current);
  const { dir } = await registryWithHolds(t, {});
  const check = () => checkRegistry(out, dir);
  const referring = (object_type, object_id) => ({
    payload: {
      date: "2024-01-01",
      holds: [hold],
      about: { object_type, object_id },
    },
  });

  await extend(out, referring("TX_EXAMPLE_HOLD", "h1"));
  assert.deepEqual(await check(), []);
  await extend(out, referring("TX_EXAMPLE_HOLD", "h2"));
  await assert.rejects(check(), /references missing object TX_EXAMPLE_HOLD:h2/);
  await extend(out, referring("TX_TYPO", "h1"));
  await assert.rejects(
    check(),
    /\/about\/object_type must be equal to one of the allowed values/
  );

  // Core records still cannot refer to an extension's objects.
  const document = (object_type) => ({
    object_type: "DOCUMENT",
    id: "d1",
    md5: "0".repeat(32),
    path: "a.pdf",
    related_objects: [{ object_type, object_id: "x" }],
  });
  schemas.validate(document("STAKEHOLDER"), "document");
  assert.throws(
    () => schemas.validate(document("TX_EXAMPLE_HOLD"), "document"),
    /related_objects\/0\/object_type must be equal to one of the allowed/
  );
});

test("extension type names are accepted whatever file the schema source keeps ObjectType in", async (t) => {
  // A schema is known by its $id. One stored under another file name is the
  // same schema.
  const renamed = Object.fromEntries(
    Object.entries(await localSchemas(current[1])).map(([path, schema]) => [
      path === "enums/ObjectType.schema.json"
        ? "enums/ObjectTypes.schema.json"
        : path,
      schema,
    ])
  );
  const out = await exported(t, current);
  const { dir } = await registryWithHolds(t, {});
  await extend(out, {
    payload: {
      date: "2024-01-01",
      holds: [hold],
      about: { object_type: hold.object_type, object_id: hold.id },
    },
  });
  assert.deepEqual(
    await verifyDirectory(out, catalog(renamed), {
      includeExtensions: true,
      registryDir: dir,
    }),
    []
  );
});

test("extension references distinguish colons in the type from colons in the ID", async (t) => {
  const out = await exported(t, current);
  const { dir, path, schema } = await registryWithHolds(t, {});
  schema.definitions = {
    Note: record("NOTE"),
    Archived: record("NOTE:ARCHIVED"),
  };
  schema.properties.holds.items = { anyOf: [ref("Note"), ref("Archived")] };
  await writeFile(path, JSON.stringify(schema));
  const holds = [{ object_type: "NOTE", id: "ARCHIVED:42" }];
  const about = { object_type: "NOTE:ARCHIVED", object_id: "42" };
  const check = async () => {
    await extend(out, { payload: { date: "2024-01-01", holds, about } });
    return checkRegistry(out, dir);
  };
  await assert.rejects(check(), /references missing object NOTE:ARCHIVED:42/);
  holds.push({ object_type: "NOTE:ARCHIVED", id: "42" });
  assert.deepEqual(await check(), []);
});

test("an extension cannot redefine a core object type, but can narrow a reference to one", async (t) => {
  const out = await exported(t, current);
  const { dir, path, schema } = await registryWithHolds(t, {
    type: "STAKEHOLDER",
  });
  const check = () => checkRegistry(out, dir);
  await extend(out);
  await assert.rejects(
    check(),
    /ocf.example 1.0.0 redefines object type STAKEHOLDER/
  );

  // The reference shape of the OCIP-0001 worked example declares no type.
  delete schema.properties.holds;
  delete schema.definitions;
  schema.properties.about = narrowed(schema.properties.about, "STAKEHOLDER");
  await writeFile(path, JSON.stringify(schema));
  await extend(out, {
    payload: {
      date: "2024-01-01",
      about: { object_type: "STAKEHOLDER", object_id: "p1" },
    },
  });
  assert.deepEqual(await check(), []);
});

test("a reference finds a record stored under the older or newer name of its type", async (t) => {
  const older = "TX_PLAN_SECURITY_ISSUANCE";
  const newer = "TX_EQUITY_COMPENSATION_ISSUANCE";
  const issuance = {
    id: "iss-1",
    security_id: "s1",
    date: "2019-12-12",
    security_law_exemptions: [],
    stakeholder_id: "p1",
    custom_id: "CA-1",
    compensation_type: "RSU",
    quantity: "50",
    expiration_date: null,
    termination_exercise_windows: [],
  };
  for (const [stored, named] of [
    [older, newer],
    [newer, older],
  ]) {
    const out = await exported(t, current, [
      stakeholder,
      { ...issuance, object_type: stored },
    ]);
    const check = () => checkRegistry(out, registryDir);
    const referring = (object_type, object_id) => ({
      payload: { date: "2024-01-01", about: { object_type, object_id } },
    });
    await extend(out, referring(named, "iss-1"));
    assert.deepEqual(await check(), []);
    await extend(out, referring(named, "iss-2"));
    await assert.rejects(
      check(),
      new RegExp("references missing object " + named + ":iss-2")
    );
    // Only the two names of one type are interchangeable.
    await extend(out, referring("TX_EQUITY_COMPENSATION_EXERCISE", "iss-1"));
    await assert.rejects(
      check(),
      /references missing object TX_EQUITY_COMPENSATION_EXERCISE:iss-1/
    );
  }
});

test("a core record that shares its type and ID with another is refused", async (t) => {
  const out = await exported(t, current, [stakeholder, stakeholder]);
  const about = { object_type: "STAKEHOLDER", object_id: stakeholder.id };
  await extend(out, { payload: { date: "2024-01-01", about } });
  await assert.rejects(checkRegistry(out), /duplicate object STAKEHOLDER:p1/);
});

test("core objects are only traversed for enabled extension reference checks", async (t) => {
  const out = await exported(t, current);
  const instrumented = { ...schemas };
  instrumented.checkFile = (type, data, file) => {
    schemas.checkFile(type, data, file);
    if (data.items)
      data.items[Symbol.iterator] = () =>
        assert.fail("unexpected reference index");
  };
  assert.deepEqual(
    await verifyDirectory(out, instrumented, { includeExtensions: true }),
    []
  );
  await extend(out);
  assert.match(
    (await verifyDirectory(out, instrumented))[0],
    /was not checked/
  );
  const { stakeholders_files } = JSON.parse(
    await readFile(join(out, "Manifest.ocf.json"))
  );
  await writeFile(join(out, stakeholders_files[0].filepath), " ", {
    flag: "a",
  });
  await assert.rejects(verifyDirectory(out, instrumented), /checksum/);
});

test("a schema $id may end in an empty fragment", async (t) => {
  const out = await exported(t, current);
  const { dir, path, schema } = await registryWithHolds(t, {});
  const payload = (object_id) => ({
    date: "2024-01-01",
    holds: [hold],
    about: { object_type: hold.object_type, object_id },
  });
  // draft-07's own $id ends in "#", and many schemas copy the habit.
  schema.$id += "#";
  await writeFile(path, JSON.stringify(schema));
  await extend(out, { payload: payload(hold.id) });
  assert.deepEqual(await checkRegistry(out, dir), []);
  await extend(out, { payload: payload("h2") });
  await assert.rejects(
    checkRegistry(out, dir),
    /references missing object TX_EXAMPLE_HOLD:h2/
  );
  schema.$id += "/definitions/Hold";
  await writeFile(path, JSON.stringify(schema));
  await assert.rejects(
    checkRegistry(out, dir),
    /#\/\$id: an \$id is a URL without a fragment/
  );
});

test("records are found whatever characters the schema $id uses", async (t) => {
  const out = await exported(t, current);
  const { dir, path, schema } = await registryWithHolds(t, {});
  const about = { object_type: hold.object_type, object_id: hold.id };
  await extend(out, { payload: { date: "2024-01-01", holds: [hold], about } });
  // Two URL parsers need not spell these the same way.
  for (const part of ["%7Euser", "%41", "a%2fb", "[x]", "x|y", "s?a=%2f"]) {
    schema.$id = "https://example.test/profiles/" + part;
    await writeFile(path, JSON.stringify(schema));
    assert.deepEqual(await checkRegistry(out, dir), [], part);
  }
});

test("only records at declared locations satisfy references", async (t) => {
  const out = await exported(t, current);
  const { dir, path, schema } = await registryWithHolds(t, {});
  // A hold inside another object, or in an array inside one, is not at the
  // payload root or in a named top-level array.
  schema.definitions.Batch = {
    type: "object",
    properties: {
      id: { type: "string" },
      first: ref("Hold"),
      holds: { type: "array", items: ref("Hold") },
    },
    additionalProperties: false,
  };
  schema.properties.batches = { type: "array", items: ref("Batch") };
  schema.properties.latest = ref("Batch");
  await writeFile(path, JSON.stringify(schema));
  const about = { object_type: hold.object_type, object_id: hold.id };
  const batch = { id: "b1", first: hold, holds: [hold] };
  const payload = {
    date: "2024-01-01",
    about,
    batches: [batch],
    latest: batch,
  };
  await extend(out, { payload });
  await assert.rejects(checkRegistry(out, dir), /references missing object/);
  await extend(out, { payload: { ...payload, holds: [hold] } });
  assert.deepEqual(await checkRegistry(out, dir), []);
});

test("bundled record unions, version dispatchers and rename wrappers use OCF identities", async (t) => {
  const out = await exported(t, current);
  const { dir, path, schema } = await registryWithHolds(t, {});
  const old = "TX_OLD_HOLD";
  const v1 = schema.definitions.Hold;
  v1.properties.object_type = { enum: [old, hold.object_type] };
  schema.definitions = {
    v1,
    v2: {
      ...v1,
      properties: { ...v1.properties, note: { type: "string" } },
    },
    current: {
      "x-ocf-version-dispatcher": true,
      anyOf: [ref("v1"), ref("v2")],
    },
    old: {
      allOf: [ref("current")],
      properties: { object_type: { const: old } },
    },
    annotation: {
      type: "object",
      properties: { note: { type: "string" } },
      required: ["note"],
      additionalProperties: false,
    },
  };
  // The array lists the renamed record, which accepts both names. Nothing
  // lists the wrapper: it only keeps the old name on record.
  schema.properties.holds.items = {
    anyOf: [ref("current"), ref("annotation")],
  };
  await writeFile(path, JSON.stringify(schema));
  for (const [stored, named] of [
    [old, hold.object_type],
    [hold.object_type, old],
  ]) {
    await extend(out, {
      payload: {
        date: "2024-01-01",
        holds: [{ ...hold, object_type: stored }, { note: "annotation" }],
        about: { object_type: named, object_id: hold.id },
      },
    });
    assert.deepEqual(await checkRegistry(out, dir), []);
  }
  // An annotation is not a record, so it satisfies no reference.
  await extend(out, {
    payload: {
      date: "2024-01-01",
      holds: [{ note: "annotation" }],
      about: { object_type: hold.object_type, object_id: hold.id },
    },
  });
  await assert.rejects(checkRegistry(out, dir), /references missing object/);

  // Every version of a renamed record accepts the old name.
  schema.definitions.v2.properties.object_type = { const: hold.object_type };
  await writeFile(path, JSON.stringify(schema));
  await assert.rejects(
    checkRegistry(out, dir),
    /#\/definitions\/current: its versions declare different object_type names/
  );
});

test("a renamed record is found under either name, and its wrapper is never listed", async (t) => {
  const out = await exported(t, current);
  const { dir, path, schema } = await registryWithHolds(t, {});
  const old = "TX_OLD_HOLD";
  const renamed = schema.definitions.Hold;
  renamed.properties.object_type = { enum: [hold.object_type, old] };
  schema.definitions = {
    current: renamed,
    old: {
      allOf: [ref("current")],
      properties: { object_type: { const: old } },
    },
  };
  schema.properties.holds.items = ref("current");
  await writeFile(path, JSON.stringify(schema));
  await extend(out, {
    payload: {
      date: "2024-01-01",
      holds: [{ ...hold, object_type: old }],
      about: { object_type: hold.object_type, object_id: hold.id },
    },
  });
  assert.deepEqual(await checkRegistry(out, dir), []);

  schema.properties.holds.items = ref("old");
  await writeFile(path, JSON.stringify(schema));
  await assert.rejects(
    checkRegistry(out, dir),
    /#\/properties\/holds\/items: .*#\/definitions\/old is a rename wrapper, .* reference the schema it wraps/
  );
  schema.properties.holds.items = ref("current");

  // The wrapped record accepts the old name with an enum.
  renamed.properties.object_type = { const: hold.object_type };
  await writeFile(path, JSON.stringify(schema));
  await assert.rejects(
    checkRegistry(out, dir),
    /#\/definitions\/old: wraps .*#\/definitions\/current, whose object_type must be an enum that accepts TX_OLD_HOLD/
  );
});

test("the payload root can be a referenceable record", async (t) => {
  const out = await exported(t, current);
  const { dir, path, schema } = await registryWithHolds(t, {});
  const root = schema.definitions.Hold;
  root.properties.about = schema.properties.about;
  await writeFile(
    path,
    JSON.stringify({ $schema: schema.$schema, $id: schema.$id, ...root })
  );
  await extend(out, {
    payload: {
      ...hold,
      about: { object_type: hold.object_type, object_id: hold.id },
    },
  });
  assert.deepEqual(await checkRegistry(out, dir), []);
});

test("a registered extension absent from the manifest supplies no targets", async (t) => {
  const out = await exported(t, current);
  const { dir, path, schema } = await registryWithHolds(t, {
    rows: [
      {
        ...registered,
        id: "ocf.absent",
        schema: "profiles/ocf.absent/1.0.0/schema.json",
      },
    ],
  });
  const absent = join(dir, "profiles/ocf.absent/1.0.0/schema.json");
  await mkdir(dirname(absent), { recursive: true });
  await writeFile(absent, JSON.stringify(schema));
  delete schema.properties.holds;
  delete schema.definitions;
  await writeFile(path, JSON.stringify(schema));
  await extend(out, {
    payload: {
      date: "2024-01-01",
      about: { object_type: hold.object_type, object_id: hold.id },
    },
  });
  await assert.rejects(
    checkRegistry(out, dir),
    /about\/object_type must be equal to one of the allowed values/
  );
});
