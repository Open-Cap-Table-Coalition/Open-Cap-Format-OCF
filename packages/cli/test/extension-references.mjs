import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { verifyDirectory } from "../lib/export.mjs";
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

// Copies the test registry and gives a profile's schema a record type.
async function registryWithHolds(t, { type = "TX_EXAMPLE_HOLD", rows = [] }) {
  const dir = await registryWith(t, {}, ...rows);
  const path = join(dir, "profiles/ocf.example/1.0.0/schema.json");
  const schema = JSON.parse(await readFile(path));
  schema.properties.holds = {
    type: "array",
    items: {
      type: "object",
      properties: { object_type: { const: type }, id: { type: "string" } },
      required: ["object_type", "id"],
      additionalProperties: false,
    },
  };
  await writeFile(path, JSON.stringify(schema));
  return { dir, path, schema };
}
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
  schema.definitions = {
    record: {
      allOf: [
        { $ref: main_schema_base + "primitives/objects/Object.schema.json" },
      ],
    },
  };
  schema.properties.holds.items = {
    allOf: [{ $ref: "#/definitions/record" }],
    properties: { object_type: { const: hold.object_type } },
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

test("extension references distinguish colons in the type from colons in the ID", async (t) => {
  const out = await exported(t, current);
  const { dir, path, schema } = await registryWithHolds(t, {});
  schema.properties.holds.items.properties.object_type = {
    enum: ["NOTE", "NOTE:ARCHIVED"],
  };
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

test("a profile can forbid a core record type without declaring it", async (t) => {
  const out = await exported(t, current);
  const { dir, path, schema } = await registryWithHolds(t, {
    type: "STAKEHOLDER",
  });
  const forbidden = schema.properties.holds.items;
  const check = async (holds) => {
    await extend(out, { payload: { date: "2024-01-01", holds } });
    return checkRegistry(out, dir);
  };
  for (const keyword of [undefined, "definitions", "$defs"]) {
    let rule = forbidden;
    if (keyword) {
      schema[keyword] = { forbidden };
      rule = { $ref: "#/" + keyword + "/forbidden" };
    }
    schema.properties.holds.items = { not: rule };
    await writeFile(path, JSON.stringify(schema));
    assert.deepEqual(await check([]), []);
    await assert.rejects(
      check([{ object_type: "STAKEHOLDER", id: "p1" }]),
      /must NOT be valid/
    );
    if (keyword) {
      schema.properties.holds.items = rule;
      await writeFile(path, JSON.stringify(schema));
      await assert.rejects(check([]), /redefines object type STAKEHOLDER/);
      delete schema[keyword];
    }
  }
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
  schema.properties.about = {
    allOf: [
      schema.properties.about,
      { properties: { object_type: { const: "STAKEHOLDER" } } },
    ],
  };
  await writeFile(path, JSON.stringify(schema));
  await extend(out, {
    payload: {
      date: "2024-01-01",
      about: { object_type: "STAKEHOLDER", object_id: "p1" },
    },
  });
  assert.deepEqual(await check(), []);
});

test("an extension can refer to the objects of another included extension", async (t) => {
  const out = await exported(t, current);
  const example = { id: "ocf.example", version: "1.0.0" };
  const other = { id: "ocf.other", version: "1.0.0" };
  const { dir, schema } = await registryWithHolds(t, {
    rows: [
      {
        ...registered,
        ...other,
        schema: "profiles/ocf.other/1.0.0/schema.json",
      },
    ],
  });
  const otherSchema = join(dir, "profiles/ocf.other/1.0.0/schema.json");
  await mkdir(dirname(otherSchema), { recursive: true });
  const plain = { ...schema.properties };
  delete plain.holds;
  await writeFile(
    otherSchema,
    JSON.stringify({
      ...schema,
      $id: "https://example.test/profiles/ocf.other/1.0.0/schema.json",
      properties: plain,
    })
  );
  const check = () => checkRegistry(out, dir);
  // The referring extension is declared and listed first.
  const declare = async (object_id) => {
    const bytes = JSON.stringify({
      date: "2024-01-01",
      about: { object_type: "TX_EXAMPLE_HOLD", object_id },
    });
    const otherFile = "profiles/ocf.other/data.json";
    await mkdir(dirname(join(out, otherFile)), { recursive: true });
    await writeFile(join(out, otherFile), bytes);
    const payload = { date: "2024-01-01", holds: [hold] };
    await extend(out, {
      payload,
      profiles: [other, example],
      profile_files: [
        {
          filepath: otherFile,
          md5: createHash("md5").update(bytes).digest("hex"),
        },
        {
          filepath,
          md5: createHash("md5").update(JSON.stringify(payload)).digest("hex"),
        },
      ],
    });
  };
  await declare("h1");
  assert.deepEqual(await check(), []);
  await declare("h2");
  await assert.rejects(
    check(),
    /ocf.other\/data.json references missing object TX_EXAMPLE_HOLD:h2/
  );

  // p1 exists as a core stakeholder, not as a hold.
  await declare("p1");
  await assert.rejects(check(), /references missing object TX_EXAMPLE_HOLD:p1/);

  // An open reference needs no mandatory dependency. A schema that fixes
  // its target type to the other extension does.
  const referringSchema = JSON.parse(await readFile(otherSchema));
  const fixed = { const: hold.object_type };
  await declare("h1");
  // Equivalent narrowings name the same dependency.
  for (const about of [
    { allOf: [plain.about, { properties: { object_type: fixed } }] },
    {
      allOf: [plain.about, { properties: { object_type: { anyOf: [fixed] } } }],
    },
    {
      properties: { object_type: fixed },
      anyOf: [
        {
          properties: { object_id: { type: "string" } },
          required: ["object_id"],
        },
      ],
    },
  ]) {
    referringSchema.properties.about = about;
    await writeFile(otherSchema, JSON.stringify(referringSchema));
    await assert.rejects(check(), /must list ocf.example in requires_profiles/);
  }
  const registryFile = join(dir, "registry.json");
  const index = JSON.parse(await readFile(registryFile));
  index.profiles.find((profile) => profile.id === other.id).requires_profiles =
    [example];
  await writeFile(registryFile, JSON.stringify(index));
  assert.deepEqual(await check(), []);

  // Two included extensions cannot define the same type.
  await writeFile(
    otherSchema,
    JSON.stringify({
      ...schema,
      $id: "https://example.test/profiles/ocf.other/1.0.0/schema.json",
    })
  );
  await assert.rejects(check(), /redefines object type TX_EXAMPLE_HOLD/);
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

test("unsupported identity declarations name the schema location, and a direct enum reserves all its names", async (t) => {
  const out = await exported(t, current);
  const { dir, path, schema } = await registryWithHolds(t, {});
  const items = schema.properties.holds.items;
  await extend(out);
  items.properties.object_type = {
    const: "TX_HOLD",
    enum: ["TX_HOLD", "STAKEHOLDER"],
  };
  await writeFile(path, JSON.stringify(schema));
  await assert.rejects(
    checkRegistry(out, dir),
    /#\/properties\/holds\/items\/properties\/object_type must use exactly one of const or enum/
  );
  for (const choice of ["anyOf", "oneOf"]) {
    items.properties.object_type = { [choice]: [{ const: "TX_HOLD" }] };
    await writeFile(path, JSON.stringify(schema));
    await assert.rejects(
      checkRegistry(out, dir),
      /#\/properties\/holds\/items.*direct string const or enum/
    );
  }
  delete items.properties.object_type;
  items.dependencies = {
    id: { properties: { object_type: { const: "TX_HOLD" } } },
  };
  await writeFile(path, JSON.stringify(schema));
  await assert.rejects(
    checkRegistry(out, dir),
    /#\/properties\/holds\/items\/dependencies\/id .*list of property names/
  );
  delete items.dependencies;
  items.properties.object_type = { enum: ["STAKEHOLDER", "TX_HOLD"] };
  items.oneOf = [{ properties: { object_type: { const: "TX_HOLD" } } }];
  await writeFile(path, JSON.stringify(schema));
  await assert.rejects(
    checkRegistry(out, dir),
    /redefines object type STAKEHOLDER/
  );
});

// OCF schemas do not use conditionals (DesignPatterns.md, Composition Rules).
test("extension schemas cannot use if/then/else or a schema as a dependency", async (t) => {
  const out = await exported(t, current);
  const { dir, path, schema } = await registryWithHolds(t, {});
  const items = schema.properties.holds.items;
  await extend(out, { payload: { date: "2024-01-01", holds: [hold] } });
  const check = async (change) => {
    const copy = structuredClone(schema);
    change(copy);
    await writeFile(path, JSON.stringify(copy));
    return checkRegistry(out, dir);
  };

  for (const keyword of ["if", "then", "else"]) {
    await assert.rejects(
      check((s) => {
        s.properties.holds.items[keyword] = { required: ["id"] };
      }),
      new RegExp(
        `#/properties/holds/items/${keyword} .*do not use if/then/else`
      )
    );
    await assert.rejects(
      check((s) => {
        s[keyword] = { required: ["date"] };
      }),
      new RegExp(`#/${keyword} .*do not use if/then/else`)
    );
  }
  await assert.rejects(
    check((s) => {
      s.definitions = { dated: { if: { required: ["date"] } } };
    }),
    /#\/definitions\/dated\/if .*do not use if\/then\/else/
  );
  await assert.rejects(
    check((s) => {
      s.dependencies = { date: { required: ["holds"] } };
    }),
    /#\/dependencies\/date .*list of property names/
  );

  // Property names and data that spell the keywords, and a dependency that
  // lists property names, are allowed.
  assert.deepEqual(
    await check((s) => {
      s.properties.if = { type: "string", default: "then", examples: ["else"] };
      s.properties.then = { const: { if: {}, else: {} } };
      s.dependencies = { date: ["holds"] };
    }),
    []
  );
  assert.equal(items.if, undefined);
});

test("only records at declared locations satisfy references", async (t) => {
  const out = await exported(t, current);
  const { dir, path, schema } = await registryWithHolds(t, {});
  schema.definitions = {
    record: schema.properties.holds.items,
    collection: { type: "array", items: { $ref: "#/definitions/record" } },
  };
  // Resolve the array through two references before locating its item schema.
  schema.definitions.alias = { $ref: "#/definitions/collection" };
  schema.properties.holds = { $ref: "#/definitions/alias" };
  schema.properties.notes = { type: "array", items: { type: "object" } };
  schema.properties.metadata = { type: "object" };
  await writeFile(path, JSON.stringify(schema));
  const about = { object_type: hold.object_type, object_id: hold.id };
  const payload = {
    date: "2024-01-01",
    about,
    notes: [hold],
    metadata: { nested: hold },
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
  const record = schema.properties.holds.items;
  record.properties.object_type = { enum: [old, hold.object_type] };
  const ref = (name) => ({ $ref: "#/definitions/" + name });
  schema.definitions = {
    v1: record,
    v2: {
      ...record,
      properties: { ...record.properties, note: { type: "string" } },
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
    },
  };
  schema.properties.holds.items = {
    anyOf: [ref("current"), ref("old"), ref("annotation")],
  };
  await writeFile(path, JSON.stringify(schema));
  for (const [stored, named] of [
    [old, hold.object_type],
    [hold.object_type, old],
  ]) {
    await extend(out, {
      payload: {
        date: "2024-01-01",
        holds: [{ ...hold, object_type: stored }],
        about: { object_type: named, object_id: hold.id },
      },
    });
    assert.deepEqual(await checkRegistry(out, dir), []);
  }
  await extend(out, {
    payload: {
      date: "2024-01-01",
      holds: [{ ...hold, note: "annotation", extra: true }],
      about: { object_type: hold.object_type, object_id: hold.id },
    },
  });
  await assert.rejects(checkRegistry(out, dir), /references missing object/);
});

test("a collection of rename wrappers accepts references under the replacement name", async (t) => {
  const out = await exported(t, current);
  const { dir, path, schema } = await registryWithHolds(t, {});
  const old = "TX_OLD_HOLD";
  const record = schema.properties.holds.items;
  record.properties.object_type = { enum: [hold.object_type, old] };
  schema.definitions = {
    current: record,
    old: {
      allOf: [{ $ref: "#/definitions/current" }],
      properties: { object_type: { const: old } },
    },
  };
  schema.properties.holds.items = { $ref: "#/definitions/old" };
  await writeFile(path, JSON.stringify(schema));
  await extend(out, {
    payload: {
      date: "2024-01-01",
      holds: [{ ...hold, object_type: old }],
      about: { object_type: hold.object_type, object_id: hold.id },
    },
  });
  assert.deepEqual(await checkRegistry(out, dir), []);

  // This target is reachable only through the old-name wrapper.
  record.properties.object_type.const = old;
  await writeFile(path, JSON.stringify(schema));
  await assert.rejects(
    checkRegistry(out, dir),
    /#\/definitions\/current\/properties\/object_type must use exactly one of const or enum/
  );
});

test("the payload root can be a referenceable record", async (t) => {
  const out = await exported(t, current);
  const { dir, path, schema } = await registryWithHolds(t, {});
  const root = schema.properties.holds.items;
  root.properties.about = schema.properties.about;
  await writeFile(path, JSON.stringify(root));
  await extend(out, {
    payload: {
      ...hold,
      about: { object_type: hold.object_type, object_id: hold.id },
    },
  });
  assert.deepEqual(await checkRegistry(out, dir), []);
});

test("a payload declares its record arrays in its own properties, not in a oneOf or anyOf branch", async (t) => {
  const out = await exported(t, current);
  const { dir, path, schema } = await registryWithHolds(t, {});
  const about = { object_type: hold.object_type, object_id: hold.id };
  await extend(out, {
    payload: { date: "2024-01-01", about, holds: [hold] },
  });
  const check = async (root) => {
    await writeFile(path, JSON.stringify(root));
    return checkRegistry(out, dir);
  };
  const ref = (name) => ({ $ref: "#/definitions/" + name });
  const { $schema, $id, ...v1 } = schema;
  const v2 = structuredClone(v1);
  v2.properties.note = { type: "string" };
  const versioned = (extra) => ({
    $schema,
    $id,
    definitions: { v1, v2 },
    anyOf: [ref("v1"), ref("v2")],
    ...extra,
  });
  const hidden =
    /#\/definitions\/v1\/properties\/holds .*payload's own properties/;

  // A payload-level version dispatcher, the same choice without the marker,
  // and an inline branch each hide the holds array.
  await assert.rejects(
    check(versioned({ "x-ocf-version-dispatcher": true })),
    hidden
  );
  await assert.rejects(check(versioned({})), hidden);
  await assert.rejects(
    check({ $schema, $id, anyOf: [v1] }),
    /#\/anyOf\/0\/properties\/holds .*payload's own properties/
  );
  // So does a branch that supplies the records of an array the payload
  // declares without items.
  await assert.rejects(
    check({
      ...schema,
      properties: { ...schema.properties, holds: { type: "array" } },
      definitions: { record: v1.properties.holds.items },
      anyOf: [{ properties: { holds: { items: ref("record") } } }],
    }),
    /#\/anyOf\/0\/properties\/holds .*payload's own properties/
  );

  // A rule branch may constrain an array the payload declares itself.
  assert.deepEqual(
    await check({
      ...schema,
      anyOf: [{ properties: { holds: { minItems: 1 } }, required: ["holds"] }],
    }),
    []
  );

  // A payload that is one record can still be versioned.
  const record = structuredClone(v1.properties.holds.items);
  record.properties.about = schema.properties.about;
  await extend(out, { payload: { ...hold, about } });
  assert.deepEqual(
    await check({
      $schema,
      $id,
      definitions: { record },
      "x-ocf-version-dispatcher": true,
      anyOf: [ref("record")],
    }),
    []
  );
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

test("a graduated profile shares the core type's ID namespace from the graduation release", async (t) => {
  const out = await exported(t, current);
  const { dir } = await registryWithHolds(t, { type: "STAKEHOLDER" });
  const file = join(dir, "registry.json");
  const registry = JSON.parse(await readFile(file));
  const row = registry.profiles[0];
  row.status = "superseded";
  row.superseded_by = { ocf: true, version: "9.0.0" };
  await writeFile(file, JSON.stringify(registry));
  const payload = (id) => ({
    date: "2024-01-01",
    holds: [{ object_type: "STAKEHOLDER", id }],
    about: { object_type: "STAKEHOLDER", object_id: id },
  });
  await extend(out, { payload: payload("p2") });
  await assert.rejects(
    checkRegistry(out, dir),
    /redefines object type STAKEHOLDER/
  );
  row.superseded_by.version = "1.2.0";
  await writeFile(file, JSON.stringify(registry));
  assert.match((await checkRegistry(out, dir))[0], /superseded/);
  await extend(out, { payload: payload("p1") });
  await assert.rejects(
    checkRegistry(out, dir),
    /duplicate object STAKEHOLDER:p1/
  );
});

test("only dispatcher versions can inherit a discriminator from a primitive", () => {
  const record = {
    type: "object",
    properties: {
      id: { type: "string" },
      object_type: { const: hold.object_type },
    },
    required: ["id", "object_type"],
  };
  const schema = {
    definitions: { record, v1: { allOf: [{ $ref: "#/definitions/record" }] } },
    properties: {
      rows: {
        type: "array",
        items: {
          "x-ocf-version-dispatcher": true,
          anyOf: [{ $ref: "#/definitions/v1" }],
        },
      },
    },
  };
  assert.deepEqual(
    [...schemas.extensionRecords(schema).names],
    [hold.object_type]
  );
  schema.properties.rows.items = { $ref: "#/definitions/v1" };
  assert.throws(
    () => schemas.extensionRecords(schema),
    /direct string const or enum/
  );
});
