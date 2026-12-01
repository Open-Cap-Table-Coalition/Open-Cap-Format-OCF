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

test("an extension record's type is found however its id and object_type are joined", async (t) => {
  const core = main_schema_base;
  const object = { $ref: core + "primitives/objects/Object.schema.json" };
  const typed = (type) => ({ properties: { object_type: { const: type } } });
  const types = (items, definitions) =>
    schemas
      .extensionTypes({
        $id: "https://example.test/profiles/ocf.example/1.0.0/schema.json",
        properties: { holds: { type: "array", items } },
        definitions,
      })
      .sort();

  // Keywords beside a $ref apply to the same record as its target.
  assert.deepEqual(types({ ...object, ...typed("TX_HOLD") }), ["TX_HOLD"]);
  assert.deepEqual(
    types({
      ...object,
      properties: { object_type: { anyOf: [{ const: "TX_HOLD" }] } },
    }),
    ["TX_HOLD"]
  );
  assert.deepEqual(types({ $ref: "#/definitions/hold" }, { hold: object }), []);
  assert.deepEqual(
    types(
      { $ref: "#/definitions/hold", ...typed("TX_HOLD") },
      { hold: object }
    ),
    ["TX_HOLD"]
  );
  // Each branch of a choice is read with the record around it.
  for (const choice of ["oneOf", "anyOf"])
    assert.deepEqual(
      types({ ...object, [choice]: [typed("TX_HOLD"), typed("TX_RELEASE")] }),
      ["TX_HOLD", "TX_RELEASE"]
    );
  assert.deepEqual(
    types({
      properties: { object_type: { enum: ["TX_HOLD", "TX_RELEASE"] } },
      oneOf: [{ ...object, ...typed("TX_HOLD") }, { required: ["reason"] }],
    }),
    ["TX_HOLD"]
  );
  assert.deepEqual(
    types({
      ...object,
      properties: { object_type: { enum: ["STAKEHOLDER", "TX_HOLD"] } },
      oneOf: [{ properties: { object_type: { const: "TX_HOLD" } } }],
    }),
    ["TX_HOLD"]
  );
  assert.deepEqual(
    types({
      ...object,
      if: { required: ["released_on"] },
      then: typed("TX_RELEASE"),
      else: typed("TX_HOLD"),
    }),
    ["TX_HOLD", "TX_RELEASE"]
  );
  // The discriminator may itself be a local reference.
  assert.deepEqual(
    types(
      {
        properties: {
          id: { type: "string" },
          object_type: { $ref: "#/definitions/kind" },
        },
      },
      { kind: { const: "TX_HOLD" } }
    ),
    ["TX_HOLD"]
  );
  assert.deepEqual(
    types({
      properties: { id: { type: "string" } },
      required: ["id"],
      dependencies: {
        id: { properties: { object_type: { const: "TX_HOLD" } } },
      },
    }),
    ["TX_HOLD"]
  );
  assert.deepEqual(
    types({
      properties: { id: { type: "string" } },
      dependencies: {
        id: { properties: { object_type: { const: "TX_HOLD" } } },
      },
    }),
    []
  );
  assert.deepEqual(
    types({
      properties: { id: { type: "string" } },
      required: ["id"],
      dependencies: { id: ["object_type"] },
    }),
    []
  );
  // A core object used as it is, and a predicate, declare nothing.
  assert.deepEqual(types(object), []);
  assert.deepEqual(
    types({ $ref: core + "objects/Stakeholder.schema.json" }),
    []
  );
  assert.deepEqual(types({ ...object, if: typed("TX_HOLD") }), []);
  assert.deepEqual(types({ ...object, not: typed("TX_HOLD") }), []);
  // A definition that refers to itself is read once.
  assert.deepEqual(
    types(
      { $ref: "#/definitions/hold" },
      {
        hold: {
          ...object,
          anyOf: [{ $ref: "#/definitions/hold" }, { required: ["id"] }],
          properties: {
            object_type: { const: "TX_HOLD" },
            earlier: { $ref: "#/definitions/hold" },
          },
        },
      }
    ),
    ["TX_HOLD"]
  );

  // The same shape end to end: its records can be referenced, and it cannot
  // take a core type.
  const out = await exported(t, current);
  const { dir, path, schema } = await registryWithHolds(t, {});
  const check = () => checkRegistry(out, dir);
  const declare = async (type, item = { ...object, ...typed(type) }) => {
    schema.properties.holds.items = item;
    await writeFile(path, JSON.stringify(schema));
    await extend(out, {
      payload: {
        date: "2024-01-01",
        holds: [{ object_type: type, id: "h1" }],
        about: { object_type: type, object_id: "h1" },
      },
    });
  };
  await declare("TX_EXAMPLE_HOLD");
  assert.deepEqual(await check(), []);
  await declare("TX_EXAMPLE_HOLD", {
    ...object,
    properties: { object_type: { anyOf: [{ const: "TX_EXAMPLE_HOLD" }] } },
  });
  assert.deepEqual(await check(), []);
  await declare("STAKEHOLDER", {
    ...object,
    properties: { object_type: { anyOf: [{ const: "STAKEHOLDER" }] } },
  });
  await assert.rejects(check(), /redefines object type STAKEHOLDER/);
  await declare("TX_EXAMPLE_HOLD", {
    ...object,
    properties: { object_type: { enum: ["STAKEHOLDER", "TX_EXAMPLE_HOLD"] } },
    oneOf: [{ properties: { object_type: { const: "TX_EXAMPLE_HOLD" } } }],
  });
  assert.deepEqual(await check(), []);
  await declare("TX_EXAMPLE_HOLD", {
    properties: { id: { type: "string" } },
    required: ["id"],
    dependencies: {
      id: { properties: { object_type: { const: "TX_EXAMPLE_HOLD" } } },
    },
  });
  assert.deepEqual(await check(), []);
  await declare("STAKEHOLDER", {
    properties: { id: { type: "string" } },
    required: ["id"],
    dependencies: {
      id: { properties: { object_type: { const: "STAKEHOLDER" } } },
    },
  });
  await assert.rejects(check(), /redefines object type STAKEHOLDER/);
  await declare("STAKEHOLDER");
  await assert.rejects(check(), /redefines object type STAKEHOLDER/);
});
