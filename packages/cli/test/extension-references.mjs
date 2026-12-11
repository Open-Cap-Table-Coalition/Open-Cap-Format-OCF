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
      definitions: undefined,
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
  // A reference is narrowed in one way only, so the dependency is never
  // missed. Other ways to say the same thing are not approved patterns.
  for (const about of [
    {
      allOf: [plain.about, { properties: { object_type: { anyOf: [fixed] } } }],
    },
    { allOf: [plain.about], properties: { object_type: fixed } },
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
    await assert.rejects(
      check(),
      /ocf\.other\/1\.0\.0\/schema\.json#\/properties\/about/
    );
  }
  referringSchema.properties.about = narrowed(plain.about, hold.object_type);
  await writeFile(otherSchema, JSON.stringify(referringSchema));
  await assert.rejects(check(), /must list ocf.example in requires_profiles/);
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

test("a record declares its type with a const, an id, and an enum only for a rename", async (t) => {
  const out = await exported(t, current);
  const { dir, path, schema } = await registryWithHolds(t, {});
  await extend(out);
  const check = async (change) => {
    const copy = structuredClone(schema);
    change(copy.definitions.Hold, copy);
    await writeFile(path, JSON.stringify(copy));
    return checkRegistry(out, dir);
  };
  const at = (pointer, message) =>
    new RegExp("schema\\.json#/definitions/Hold" + pointer + ": .*" + message);

  await assert.rejects(
    check((hold) => {
      hold.properties.object_type = {
        const: "TX_HOLD",
        enum: ["TX_HOLD", "STAKEHOLDER"],
      };
    }),
    at("/properties/object_type", "use exactly one of const or enum")
  );
  // The type is declared on the record itself, not in a branch or a dependency.
  for (const object_type of [
    { anyOf: [{ const: "TX_HOLD" }] },
    { oneOf: [{ const: "TX_HOLD" }] },
    { type: "string" },
    { $ref: main_schema_base + "enums/ObjectType.schema.json" },
  ])
    await assert.rejects(
      check((hold) => {
        hold.properties.object_type = object_type;
      }),
      at("/properties/object_type", "")
    );
  await assert.rejects(
    check((hold) => {
      delete hold.properties.object_type;
      hold.required = ["id"];
      hold.dependencies = {
        id: { properties: { object_type: { const: "TX_HOLD" } } },
      };
    }),
    at("/dependencies/id", "list of property names")
  );
  // An enum is the old and new names of one renamed record. Other names
  // would reserve types that no rename wrapper explains.
  await assert.rejects(
    check((hold) => {
      hold.properties.object_type = { enum: ["STAKEHOLDER", "TX_HOLD"] };
    }),
    at("/properties/object_type", "use a const")
  );
  await assert.rejects(
    check((hold, root) => {
      root.definitions.Other = structuredClone(hold);
      root.properties.others = { type: "array", items: ref("Other") };
    }),
    /TX_EXAMPLE_HOLD is declared by .*#\/definitions\/Hold, .*#\/definitions\/Other/
  );
  for (const change of [
    (hold) => (hold.required = ["object_type"]),
    (hold) => (hold.properties.id = { type: "integer" }),
    (hold) => delete hold.properties.id,
    // An id that references a schema references a string type.
    (hold, root) => {
      root.definitions.Kind = { type: "string", enum: ["A", "B"] };
      hold.properties.id = ref("Kind");
    },
    (hold) =>
      (hold.properties.id = {
        $ref: main_schema_base + "types/Monetary.schema.json",
      }),
  ])
    await assert.rejects(
      check(change),
      at("", "a record declares a string id")
    );
  // A string type is a schema of its own here, as it is in /schema.
  assert.deepEqual(
    await check((hold, root) => {
      root.definitions.HoldId = { type: "string", pattern: "^h" };
      hold.properties.id = {
        description: "Starts with h.",
        ...ref("HoldId"),
      };
    }),
    []
  );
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

// Extension schemas follow the approved patterns of DesignPatterns.md.
test("extension schemas use only approved patterns, and never if/then/else", async (t) => {
  const out = await exported(t, current);
  const { dir, path, schema } = await registryWithHolds(t, {});
  await extend(out, { payload: { date: "2024-01-01", holds: [hold] } });
  const check = async (change) => {
    const copy = structuredClone(schema);
    change(copy, copy.definitions.Hold);
    await writeFile(path, JSON.stringify(copy));
    return checkRegistry(out, dir);
  };
  const at = (pointer, message) =>
    new RegExp("schema\\.json#" + pointer + ": .*" + message);

  for (const keyword of ["if", "then", "else"]) {
    await assert.rejects(
      check((s, hold) => {
        hold[keyword] = { required: ["id"] };
      }),
      at("/definitions/Hold/" + keyword, "do not use if/then/else")
    );
    await assert.rejects(
      check((s) => {
        s[keyword] = { required: ["date"] };
      }),
      at("/" + keyword, "do not use if/then/else")
    );
  }
  await assert.rejects(
    check((s) => {
      s.dependencies = { date: { required: ["holds"] } };
    }),
    at("/dependencies/date", "list of property names")
  );

  // Every violation is reported, each at its own location.
  await assert.rejects(
    check((s, hold) => {
      s.properties.notes = { type: "array", items: { type: "object" } };
      s.properties.metadata = { type: "object" };
      s.properties.amount = { type: "number" };
      s.properties.kind = { type: "string", enum: ["A", "B"] };
      s.properties.holds.items = { not: ref("Hold") };
      hold.patternProperties = { "^x-": {} };
      s.$defs = { Other: record("TX_OTHER") };
      s.definitions.Alias = ref("Hold");
      s.definitions.Loose = { type: "object", properties: {} };
      s.properties.missing = ref("Missing");
      s.properties.relative = { $ref: "other.schema.json" };
    }),
    (error) => {
      const lines = error.message.split("\n");
      for (const [pointer, message] of [
        ["/properties/notes/items", "own schema"],
        ["/properties/metadata", "own schema"],
        ["/properties/amount", "Numeric"],
        ["/properties/kind/enum", "enum schema of its own"],
        ["/properties/holds/items/not", "only used inside a rule"],
        ["/definitions/Hold/patternProperties", "does not use"],
        ["/\\$defs", "does not use"],
        ["/definitions/Alias", "not an approved kind of schema"],
        ["/definitions/Loose", "set additionalProperties to false"],
        ["/properties/missing", "#/definitions/Missing does not resolve"],
        ["/properties/relative", "other.schema.json does not resolve"],
      ])
        assert.ok(
          lines.some((line) => at(pointer, message).test(line)),
          pointer + " in\n" + error.message
        );
      assert.equal(lines.length, 11, error.message);
      return true;
    }
  );

  // Property names and data that spell keywords are not keywords, and the
  // approved ways to state a requirement are accepted.
  assert.deepEqual(
    await check((s) => {
      s.properties.if = { type: "string", default: "then" };
      s.properties.then = { type: "string", default: "else" };
      s.dependencies = { date: ["holds"] };
      s.anyOf = [{ required: ["holds"] }, { required: ["about"] }];
    }),
    []
  );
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

test("a payload declares its record arrays in its own properties, with their items", async (t) => {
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
  const { $schema, $id, definitions, ...v1 } = schema;
  const v2 = structuredClone(v1);
  v2.properties.note = { type: "string" };
  const versioned = (extra) => ({
    $schema,
    $id,
    definitions: { ...definitions, v1, v2 },
    anyOf: [ref("v1"), ref("v2")],
    ...extra,
  });
  const at = (pointer, message) =>
    new RegExp("schema\\.json" + pointer + ": .*" + message);

  // A dispatcher over whole payloads would hide the holds array inside its
  // versions, where nothing reads it.
  await assert.rejects(
    check(versioned({ "x-ocf-version-dispatcher": true })),
    at(
      "",
      "versions one record; declare arrays of records in the payload's own properties"
    )
  );
  // The same choice without the marker is still a dispatcher. A payload with
  // properties of its own cannot hold one at all.
  await assert.rejects(
    check(versioned({})),
    at("", "x-ocf-version-dispatcher")
  );
  await assert.rejects(
    check({
      ...schema,
      definitions: { ...definitions, v1 },
      anyOf: [ref("v1")],
    }),
    at("#/anyOf", "does not choose between whole shapes")
  );
  await assert.rejects(
    check({ $schema, $id, definitions, anyOf: [v1] }),
    at("", "not an approved kind of schema")
  );
  // A branch cannot say what an array holds, whatever the payload's own
  // declaration leaves open.
  for (const holds of [
    { type: "array" },
    { type: "array", items: {} },
    { type: "array", items: { type: "object" } },
  ])
    await assert.rejects(
      check({
        ...schema,
        properties: { ...schema.properties, holds },
        anyOf: [{ properties: { holds: { items: ref("Hold") } } }],
      }),
      (error) =>
        /#\/properties\/holds(\/items)?: /.test(error.message) &&
        at("#/anyOf/0/properties/holds", "const").test(error.message)
    );
  // Nor can it split a record between the payload and a branch.
  await assert.rejects(
    check({
      ...schema,
      properties: {
        ...schema.properties,
        holds: {
          type: "array",
          items: { type: "object", properties: { id: { type: "string" } } },
        },
      },
      anyOf: [
        {
          properties: {
            holds: {
              items: { properties: { object_type: { const: "STAKEHOLDER" } } },
            },
          },
        },
      ],
    }),
    (error) =>
      at("#/properties/holds/items", "own schema").test(error.message) &&
      at("#/anyOf/0/properties/holds", "const").test(error.message)
  );

  // A rule requires or forbids fields of the payload. The array says how
  // many records it holds.
  assert.deepEqual(
    await check({
      ...schema,
      properties: {
        ...schema.properties,
        holds: { ...schema.properties.holds, minItems: 1 },
      },
      anyOf: [{ required: ["holds"] }, { required: ["about"] }],
    }),
    []
  );

  // A payload that is one record can still be versioned.
  const one = structuredClone(definitions.Hold);
  one.properties.about = schema.properties.about;
  await extend(out, { payload: { ...hold, about } });
  assert.deepEqual(
    await check({
      $schema,
      $id,
      definitions: { one },
      "x-ocf-version-dispatcher": true,
      anyOf: [ref("one")],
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

test("a graduated profile shares the ID namespace of the core types it promoted, from the graduation release", async (t) => {
  const out = await exported(t, current);
  const { dir } = await registryWithHolds(t, { type: "STAKEHOLDER" });
  const file = join(dir, "registry.json");
  const registry = JSON.parse(await readFile(file));
  const row = registry.profiles[0];
  row.status = "superseded";
  const graduate = (version, object_types) => {
    row.superseded_by = { ocf: true, version, object_types };
    return writeFile(file, JSON.stringify(registry));
  };
  const payload = (id) => ({
    date: "2024-01-01",
    holds: [{ object_type: "STAKEHOLDER", id }],
    about: { object_type: "STAKEHOLDER", object_id: id },
  });
  await extend(out, { payload: payload("p2") });
  const redefines = /redefines object type STAKEHOLDER/;
  // Before the graduation release the core type is not the profile's.
  await graduate("9.0.0", ["STAKEHOLDER"]);
  await assert.rejects(checkRegistry(out, dir), redefines);
  // Only the types the graduation pointer names were promoted (OCIP-0001 §5,
  // §9). A pointer that names none, or another, promoted fields only.
  for (const object_types of [undefined, [], ["STOCK_CLASS"]]) {
    await graduate("1.2.0", object_types);
    await assert.rejects(checkRegistry(out, dir), redefines);
  }
  await graduate("1.2.0", ["STAKEHOLDER"]);
  assert.match((await checkRegistry(out, dir))[0], /superseded/);
  await extend(out, { payload: payload("p1") });
  await assert.rejects(
    checkRegistry(out, dir),
    /duplicate object STAKEHOLDER:p1/
  );
});

test("a graduated record keeps one identity under its old name and its core name", async (t) => {
  const out = await exported(t, current);
  const { dir, path, schema } = await registryWithHolds(t, {});
  const old = "TX_OLD_STAKEHOLDER";
  schema.definitions = {
    Hold: {
      ...record("STAKEHOLDER"),
      properties: {
        object_type: { enum: ["STAKEHOLDER", old] },
        id: { type: "string" },
      },
    },
    OldHold: {
      allOf: [ref("Hold")],
      properties: { object_type: { const: old } },
    },
  };
  await writeFile(path, JSON.stringify(schema));
  const file = join(dir, "registry.json");
  const registry = JSON.parse(await readFile(file));
  Object.assign(registry.profiles[0], {
    status: "superseded",
    superseded_by: {
      ocf: true,
      version: "1.2.0",
      object_types: ["STAKEHOLDER"],
    },
  });
  await writeFile(file, JSON.stringify(registry));
  const payload = (id, stored, referenced) => ({
    date: "2024-01-01",
    holds: [{ object_type: stored, id }],
    about: { object_type: referenced, object_id: id },
  });
  // Stored under the old name, and found by the core name and by its own.
  for (const referenced of ["STAKEHOLDER", old]) {
    await extend(out, { payload: payload("p2", old, referenced) });
    assert.match((await checkRegistry(out, dir))[0], /superseded/);
  }
  // p1 is a stakeholder of the core file: the old name is the same type.
  await extend(out, { payload: payload("p1", old, old) });
  await assert.rejects(
    checkRegistry(out, dir),
    /duplicate object TX_OLD_STAKEHOLDER:p1/
  );
});

test("the reader finds names, renames, locations and narrowed references", () => {
  const OBJECT_REFERENCE = {
    $ref: main_schema_base + "types/ObjectReference.schema.json",
  };
  const found = schemas.extensionRecords({
    type: "object",
    properties: {
      holds: { type: "array", items: ref("Hold") },
      notes: { type: "array", items: ref("Note") },
      stakeholders: { type: "array", items: OBJECT_REFERENCE },
      tags: { type: "array", items: { type: "string" } },
    },
    additionalProperties: false,
    definitions: {
      Hold: {
        "x-ocf-version-dispatcher": true,
        anyOf: [ref("HoldV1"), ref("HoldV2")],
      },
      HoldV1: {
        ...record(),
        properties: {
          ...record().properties,
          object_type: { enum: ["TX_HOLD", "TX_OLD_HOLD"] },
        },
      },
      HoldV2: {
        ...record(),
        properties: {
          ...record().properties,
          object_type: { enum: ["TX_HOLD", "TX_OLD_HOLD"] },
          security: narrowed(OBJECT_REFERENCE, "TX_STOCK_ISSUANCE"),
        },
      },
      OldHold: {
        allOf: [ref("Hold")],
        properties: { object_type: { const: "TX_OLD_HOLD" } },
      },
      Note: {
        type: "object",
        properties: {
          id: { type: "string" },
          about: narrowed(OBJECT_REFERENCE, "TX_HOLD"),
        },
        required: ["id"],
        additionalProperties: false,
      },
    },
  });
  assert.deepEqual([...found.names].sort(), ["TX_HOLD", "TX_OLD_HOLD"]);
  assert.deepEqual(
    [...found.aliases],
    [
      ["TX_HOLD", "TX_HOLD"],
      ["TX_OLD_HOLD", "TX_HOLD"],
    ]
  );
  assert.deepEqual(
    found.locations.map(({ field, types, uri }) => [
      field,
      [...types].sort().join(),
      uri.split("#")[1],
    ]),
    [["holds", "TX_HOLD,TX_OLD_HOLD", "/definitions/Hold"]]
  );
  assert.deepEqual([...found.namedReferences].sort(), [
    "TX_HOLD",
    "TX_STOCK_ISSUANCE",
  ]);
});

test("a payload schema is an object schema, or a dispatcher over one of its records", () => {
  const rejects = (schema, message) =>
    assert.throws(() => schemas.extensionRecords(schema), message);
  const dispatcher = (...versions) => ({
    "x-ocf-version-dispatcher": true,
    anyOf: versions,
  });
  rejects([], /a schema is an object/);
  rejects(
    { type: "string", enum: ["A"] },
    /a payload schema is an object schema, or a version dispatcher/
  );
  // A core record belongs in a core file.
  rejects(
    dispatcher({ $ref: main_schema_base + "objects/Stakeholder.schema.json" }),
    /versions one record/
  );
  // A dispatcher lists a record's versions, not another dispatcher.
  rejects(
    {
      type: "object",
      properties: { holds: { type: "array", items: ref("Outer") } },
      additionalProperties: false,
      definitions: {
        Outer: dispatcher(ref("Inner")),
        Inner: dispatcher(ref("Hold")),
        Hold: record("TX_HOLD"),
      },
    },
    /#\/definitions\/Outer\/anyOf\/0: .*#\/definitions\/Inner is not a record; a version is an object schema/
  );
});

test("the reader rejects what it would otherwise misread", () => {
  const rejects = (schema, message) =>
    assert.throws(
      () => schemas.extensionRecords(schema),
      (error) => {
        assert.equal(error.constructor, Error, error.stack);
        assert.match(error.message, message);
        return true;
      }
    );
  const payload = (items, definitions) => ({
    type: "object",
    properties: { holds: { type: "array", items } },
    additionalProperties: false,
    definitions,
  });
  const hold = record("TX_HOLD");

  // A versioned payload record cannot hold arrays of records: nothing reads
  // an array from inside a version.
  const version = record("TX_ROOT");
  version.properties.holds = { type: "array", items: ref("Hold") };
  rejects(
    {
      "x-ocf-version-dispatcher": true,
      anyOf: [ref("V1")],
      definitions: { V1: version, Hold: hold },
    },
    /versions one record; declare arrays of records in the payload's own properties/
  );
  // A core version comes and goes, and a release can leave it out. Its
  // dispatcher's $id is the one that stays.
  rejects(
    payload(
      { $ref: main_schema_base + "types/Date.schema.json" },
      {
        Hold: {
          ...hold,
          properties: {
            ...hold.properties,
            terms: {
              $ref:
                main_schema_base +
                "objects/versions/VestingTerms.v1.schema.json",
            },
          },
        },
      }
    ),
    /#\/definitions\/Hold\/properties\/terms: .*VestingTerms\.v1\.schema\.json is a version of .*objects\/VestingTerms\.schema\.json; reference the dispatcher/
  );
  // A core object is pointed to, never held.
  rejects(
    payload({ $ref: main_schema_base + "objects/Stakeholder.schema.json" }),
    /#\/properties\/holds\/items: .*objects\/Stakeholder\.schema\.json is a core object schema; .*ObjectReference/
  );
  // No schema of the bundle refers back to itself.
  rejects(
    payload(ref("Hold"), {
      Hold: {
        ...hold,
        properties: { ...hold.properties, parent: ref("Hold") },
      },
    }),
    /#\/definitions\/Hold: refers back to itself/
  );
  // A name that a JSON pointer or a URL would spell differently could send
  // the reader and the validator to different definitions.
  for (const name of ["%48old", "100%", "a/b", "a~b", "a b", "a#b"])
    rejects(
      payload(ref("Hold"), { Hold: hold, [name]: record("TX_OTHER") }),
      /#\/definitions\/.*: a definition's name uses only/
    );
  // A primitive is open, so it would let any row through.
  rejects(
    payload(
      { $ref: main_schema_base + "primitives/objects/Object.schema.json" },
      {}
    ),
    /#\/properties\/holds\/items: .*is a primitive/
  );
  // A record with an object_id would be read as a reference to its own type.
  const referring = record("TX_HOLD");
  referring.properties.object_id = { type: "string" };
  rejects(
    payload(ref("Hold"), { Hold: referring }),
    /#\/definitions\/Hold\/properties\/object_id: .*ObjectReference/
  );

  // Malformed schemas are reported as violations.
  rejects({ ...payload(ref("Hold"), { Hold: hold }), $id: "http://" }, /\$id/);
  rejects(
    { ...payload(ref("Hold"), { Hold: hold }), $id: { toString: 2 } },
    /\$id/
  );
  rejects(
    {
      ...payload(ref("Hold"), { Hold: hold }),
      $id: "https://example.test/schema.json#v1",
    },
    /\$id: .*fragment/
  );
  rejects(payload({ oneOf: 5 }, { Hold: hold }), /#\/properties\/holds\/items/);
  rejects(
    payload({ anyOf: {} }, { Hold: hold }),
    /#\/properties\/holds\/items/
  );
  rejects(
    payload(ref("Hold"), {
      Hold: hold,
      Code: { type: "string", pattern: "(" },
    }),
    /#\/definitions\/Code\/pattern: .*regular expression/
  );
});

// The profile schema of OCIP-0001's worked example, with its reasons as an
// enum schema of their own.
test("the OCIP-0001 worked example declares no record type and names its target", () => {
  const example = {
    $schema: "http://json-schema.org/draft-07/schema",
    $id: "https://opencaptablecoalition.com/profiles/ocf.transfer-reason/1.0.0/schema.json",
    title: "OCF Transfer Reason Profile 1.0.0",
    type: "object",
    properties: {
      transfer_reasons: { type: "array", items: ref("TransferReason") },
    },
    required: ["transfer_reasons"],
    additionalProperties: false,
    definitions: {
      TransferReason: {
        type: "object",
        properties: {
          id: { type: "string" },
          target: narrowed(
            { $ref: main_schema_base + "types/ObjectReference.schema.json" },
            "TX_STOCK_TRANSFER"
          ),
          reason: ref("Reason"),
          reason_text: { type: "string" },
        },
        required: ["id", "target", "reason"],
        additionalProperties: false,
      },
      Reason: {
        type: "string",
        enum: [
          "SALE",
          "GIFT",
          "ESTATE",
          "ESCHEAT",
          "NOMINEE_TRANSFER",
          "OTHER",
        ],
      },
    },
  };
  const found = schemas.extensionRecords(example);
  assert.deepEqual([...found.names], []);
  assert.deepEqual(found.locations, []);
  assert.deepEqual([...found.namedReferences], ["TX_STOCK_TRANSFER"]);

  // As OCIP-0001 prints it, the reasons are listed inside the property.
  example.definitions.TransferReason.properties.reason = {
    type: "string",
    enum: example.definitions.Reason.enum,
  };
  assert.throws(
    () => schemas.extensionRecords(example),
    /#\/definitions\/TransferReason\/properties\/reason\/enum: .*enum schema of its own/
  );
});
