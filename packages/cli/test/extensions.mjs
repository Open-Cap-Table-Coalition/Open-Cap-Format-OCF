import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import {
  cp,
  mkdir,
  mkdtemp,
  readFile,
  rename,
  rm,
  stat,
  symlink,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
import { after, test } from "node:test";
import { fileURLToPath } from "node:url";
import { verifyDirectory } from "../lib/export.mjs";
import { catalog, localSchemas } from "../lib/schema.mjs";
import { run } from "./support/cli.mjs";
import { extend, filepath } from "./support/extend.mjs";
import { extensionSchemas } from "./support/extension-schemas.mjs";

const path = (relative) => fileURLToPath(new URL(relative, import.meta.url));
const optIn = "--include-extensions";
const unchecked =
  "ocf.example 1.0.0 was not checked against the extension registry; pass " +
  optIn;
const registryDir = path("./support/registry");
// The one row of the test registry.
const [registered] = JSON.parse(
  await readFile(join(registryDir, "registry.json"))
).profiles;
// The checked-out schemas, with the manifest extension fields.
const schemaDir = await extensionSchemas(
  await mkdtemp(join(tmpdir(), "ocf-extension-schemas-"))
);
after(() => rm(schemaDir, { recursive: true, force: true }));
const developmentVersion = JSON.parse(
  await readFile(join(schemaDir, "files/OCFManifestFile.schema.json"))
).properties.ocf_version.const;
const current = ["--schema-dir", schemaDir];
const issuer = {
  id: "i1",
  object_type: "ISSUER",
  legal_name: "Example",
  formation_date: "2020-01-01",
  country_of_formation: "US",
};
const stakeholder = {
  object_type: "STAKEHOLDER",
  id: "p1",
  name: { legal_name: "A Lee" },
  stakeholder_type: "INDIVIDUAL",
};

// Exports a package with one stakeholder, or the given records, and no extensions.
async function exported(t, source = [], records = [stakeholder]) {
  const root = await mkdtemp(join(tmpdir(), "ocf-extensions-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  await writeFile(join(root, "issuer.json"), JSON.stringify(issuer));
  await writeFile(join(root, "input.json"), JSON.stringify(records));
  const out = join(root, "export");
  const result = run([
    "export",
    join(root, "input.json"),
    "--issuer",
    join(root, "issuer.json"),
    "--as-of",
    "2024-01-01",
    "--out",
    out,
    ...source,
  ]);
  assert.equal(result.status, 0, result.stderr);
  return out;
}

// Copies the test registry, changing its one row and optionally adding rows.
async function registryWith(t, changes, ...rows) {
  const dir = await mkdtemp(join(tmpdir(), "ocf-registry-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  await cp(registryDir, dir, { recursive: true });
  const file = join(dir, "registry.json");
  const index = JSON.parse(await readFile(file, "utf8"));
  index.profiles = [{ ...index.profiles[0], ...changes }, ...rows];
  await writeFile(file, JSON.stringify(index));
  return dir;
}

test("the bundled 1.2.0 schemas validate a plain package and reject extension fields", async (t) => {
  const out = await exported(t);
  const offline = [optIn, "--registry-dir", join(out, "no-registry")];
  assert.equal(run(["validate", out, ...offline]).status, 0);
  await extend(out);
  const result = run(["validate", out, optIn, "--registry-dir", registryDir]);
  assert.equal(result.status, 1);
  assert.match(result.stderr, /\/profiles must NOT have additional properties/);
});

test("the current schemas validate a package without and with a registered extension", async (t) => {
  const out = await exported(t, current);
  const manifest = JSON.parse(await readFile(join(out, "Manifest.ocf.json")));
  assert.equal(manifest.ocf_version, developmentVersion);
  // No extensions declared, so the registry is never read.
  const unread = [optIn, "--registry-dir", join(out, "no-registry")];
  const plain = run(["validate", out, ...current, ...unread]);
  assert.equal(plain.status, 0, plain.stderr);
  assert.equal(run(["validate", out, ...current]).stderr, "");

  // Without the flag the package is valid, and says what was left unchecked.
  await extend(out);
  const local = run(["validate", out, ...current]);
  assert.equal(local.status, 0, local.stderr);
  assert.equal(local.stderr, "Warning: " + unchecked + "\n");
  assert.deepEqual(
    JSON.parse(run(["validate", out, ...current, "--json"]).stderr).warnings,
    [{ message: unchecked }]
  );
  const registered = ["validate", out, ...current, optIn, "--registry-dir"];
  const supported = run([...registered, registryDir]);
  assert.equal(supported.status, 0, supported.stderr);
  assert.equal(supported.stderr, "");

  const empty = await registryWith(t, { version: "9.9.9" });
  const missingOptIn = run([
    "validate",
    out,
    ...current,
    "--registry-dir",
    empty,
  ]);
  assert.equal(missingOptIn.status, 1);
  assert.match(missingOptIn.stderr, /require --include-extensions/);
  const unsupported = run([...registered, empty]);
  assert.equal(unsupported.status, 1);
  assert.match(unsupported.stderr, /unregistered extension ocf.example 1.0.0/);

  const draft = await registryWith(t, { status: "draft" });
  const warned = run([...registered, draft]);
  assert.equal(warned.status, 0, warned.stderr);
  assert.equal(
    warned.stderr,
    "Warning: ocf.example 1.0.0 has registry status draft\n"
  );
  assert.deepEqual(JSON.parse(run([...registered, draft, "--json"]).stderr), {
    warnings: [{ message: "ocf.example 1.0.0 has registry status draft" }],
  });
});

test("--accepted-only refuses an extension whose registry status is not accepted", async (t) => {
  const out = await exported(t, current);
  await extend(out);
  const schemas = catalog(await localSchemas(schemaDir));
  const validate = (...args) => run(["validate", out, ...current, ...args]);
  const strict = [optIn, "--accepted-only", "--registry-dir"];

  const accepted = validate(...strict, registryDir);
  assert.equal(accepted.status, 0, accepted.stderr);
  assert.equal(accepted.stderr, "");

  const draft = await registryWith(t, { status: "draft" });
  const refused = validate(...strict, draft);
  assert.equal(refused.status, 1);
  assert.equal(
    refused.stderr,
    "ocf.example 1.0.0 has registry status draft; --accepted-only requires accepted\n"
  );
  // Without the option the same package is valid, with a warning.
  assert.equal(validate(optIn, "--registry-dir", draft).status, 0);

  for (const status of ["review", "deprecated", "superseded"])
    await assert.rejects(
      verifyDirectory(out, schemas, {
        includeExtensions: true,
        acceptedOnly: true,
        registryDir: await registryWith(t, { status }),
      }),
      new RegExp("has registry status " + status + "; --accepted-only")
    );

  // It tightens the registry checks, so it needs them switched on.
  const alone = validate("--accepted-only");
  assert.equal(alone.status, 1);
  assert.match(alone.stderr, /--accepted-only requires --include-extensions/);

  const vendor = { id: "com.example.notes", version: "1.0.0" };
  const vendorRegistry = await registryWith(t, { ...vendor, status: "vendor" });
  const manifestPath = join(out, "Manifest.ocf.json");
  const manifest = JSON.parse(await readFile(manifestPath));
  const [entry] = manifest.profile_files;
  const vendorFile = "vendor/com.example.notes/data.json";
  await mkdir(dirname(join(out, vendorFile)), { recursive: true });
  await rename(join(out, entry.filepath), join(out, vendorFile));
  manifest.profiles = [];
  manifest.profile_files = [];
  manifest.vendor_extensions = [vendor];
  manifest.vendor_extension_files = [{ ...entry, filepath: vendorFile }];
  await writeFile(manifestPath, JSON.stringify(manifest));
  const normal = validate(optIn, "--registry-dir", vendorRegistry);
  assert.equal(normal.status, 0, normal.stderr);
  assert.equal(normal.stderr, "");
  const strictVendor = validate(...strict, vendorRegistry);
  assert.equal(strictVendor.status, 1);
  assert.match(
    strictVendor.stderr,
    /has registry status vendor; --accepted-only/
  );
});

test("the directory API checks extension option combinations even for plain packages", async (t) => {
  const out = await exported(t, current);
  const schemas = catalog(await localSchemas(schemaDir));
  const check = (options) => verifyDirectory(out, schemas, options);
  await assert.rejects(
    check({ acceptedOnly: true }),
    /--accepted-only requires --include-extensions/
  );
  for (const source of [{ registryDir }, { registryRef: "main" }])
    await assert.rejects(
      check(source),
      /Registry source options require --include-extensions/
    );
  await assert.rejects(
    check({ includeExtensions: true, registryDir, registryRef: "main" }),
    /Choose one registry source/
  );
});

test("extension declarations, files, and registry rows are cross-checked", async (t) => {
  const out = await exported(t, current);
  const schemas = catalog(await localSchemas(schemaDir));
  const check = (dir = registryDir) =>
    verifyDirectory(out, schemas, {
      registryDir: dir,
      includeExtensions: true,
    });
  const example = { id: "ocf.example", version: "1.0.0" };

  await extend(out, { profiles: [{ ...example, version: "1.0.1" }] });
  await assert.rejects(check(), /unregistered extension ocf.example 1.0.1/);
  await extend(out, {
    profiles: [],
    profile_files: [],
    vendor_extensions: [example],
  });
  // The wrong list for the ID is not a registry matter, registered or not.
  await assert.rejects(check(), {
    message: 'vendor_extensions IDs must start with "com.": ocf.example',
  });
  await extend(out, { profiles: [] });
  const missingRegistry = join(out, "no-registry");
  await assert.rejects(
    check(missingRegistry),
    /does not belong to a declared extension/
  );
  for (const version of [example.version, "2.0.0"]) {
    await extend(out, { profiles: [example, { ...example, version }] });
    await assert.rejects(
      check(missingRegistry),
      /Duplicate extension ID: ocf.example/
    );
  }
  await extend(out, { profile_files: [] });
  await assert.rejects(check(), /has no profile_files/);

  await extend(out, { payload: { date: "yesterday" } });
  await assert.rejects(check(), /\/date must match format "date"/);
  await extend(out, { payload: { date: "2024-01-01", shares: "1" } });
  await assert.rejects(check(), /must NOT have additional properties/);
  const reference = (object_id) => ({
    payload: {
      date: "2024-01-01",
      about: { object_type: "STAKEHOLDER", object_id },
    },
  });
  await extend(out, reference("p1"));
  assert.deepEqual(await check(), []);
  await extend(out, reference("p2"));
  await assert.rejects(check(), /references missing object STAKEHOLDER:p2/);

  await extend(out);
  await writeFile(join(out, filepath), " ", { flag: "a" });
  await assert.rejects(check(), /checksum/);
  await assert.rejects(verifyDirectory(out, schemas), /checksum/);
  await extend(out);

  const rejected = await registryWith(t, { status: "rejected" });
  await assert.rejects(check(rejected), /was rejected by the extension/);
  const superseded = await registryWith(t, {
    status: "superseded",
    superseded_by: { id: "ocf.example", version: "2.0.0" },
  });
  assert.deepEqual(await check(superseded), [
    "ocf.example 1.0.0 has registry status superseded, superseded by ocf.example 2.0.0",
  ]);

  const matching = await registryWith(t, {
    min_ocf_version: developmentVersion.split(/[-+]/)[0] + "-rc.1+build",
    requires_ocf: developmentVersion.split(".", 2).join(".") + ".*",
  });
  assert.deepEqual(await check(matching), []);
  const numericSuffix = await registryWith(t, {
    requires_ocf: "=" + developmentVersion.split(/[-+]/)[0] + "-1",
  });
  assert.deepEqual(await check(numericSuffix), []);
  const nonmatching = await registryWith(t, { requires_ocf: "2.*" });
  await assert.rejects(check(nonmatching), /requires OCF 2\.\*/);
  const newer = await registryWith(t, { min_ocf_version: "9.0.0" });
  await assert.rejects(check(newer), /requires OCF >=9.0.0/);
  const ranged = await registryWith(t, { requires_ocf: ">=1.0.0 <1.2.0" });
  await assert.rejects(check(ranged), /requires OCF >=1.0.0 <1.2.0/);
  const dependent = await registryWith(
    t,
    { requires_profiles: [{ id: "ocf.other", version: ">=1.0.0 <2.0.0" }] },
    { ...registered, id: "ocf.other", version: "2.0.0" }
  );
  await assert.rejects(check(dependent), /requires ocf.other >=1.0.0 <2.0.0/);
  const outside = await registryWith(t, { schema: "../schema.json" });
  await assert.rejects(check(outside), /registry\.json \/profiles\/0\/schema/);
  // The CLI keeps schemas inside the registry even if its schema allows more.
  await writeFile(join(outside, "registry.schema.json"), "{}");
  await assert.rejects(check(outside), /outside the registry/);
});

test("extension schemas resolve core types when the selected schemas use release IDs", async (t) => {
  // A release moves every core $id and $ref from the main branch URL to the
  // hosted one. Registry schemas keep referring to core types on main.
  const main =
    "https://raw.githubusercontent.com/Open-Cap-Table-Coalition/Open-Cap-Format-OCF/main/schema/";
  const hosted = "https://schema.opencaptablecoalition.com/v/9.9.9/";
  const released = await mkdtemp(join(tmpdir(), "ocf-release-schemas-"));
  t.after(() => rm(released, { recursive: true, force: true }));
  for (const [file, schema] of Object.entries(await localSchemas(schemaDir))) {
    await mkdir(dirname(join(released, file)), { recursive: true });
    await writeFile(
      join(released, file),
      JSON.stringify(schema).replaceAll(main, hosted)
    );
  }
  const source = ["--schema-dir", released];
  const out = await exported(t, source);
  await extend(out);
  const validate = ["validate", out, ...source, optIn, "--registry-dir"];
  const valid = run([...validate, registryDir]);
  assert.equal(valid.status, 0, valid.stderr);
  assert.equal(valid.stderr, "");
  // The core Date type is applied, not skipped.
  await extend(out, { payload: { date: "yesterday" } });
  const invalid = run([...validate, registryDir]);
  assert.equal(invalid.status, 1);
  assert.match(invalid.stderr, /\/date must match format "date"/);

  const { dir, path, schema } = await registryWithHolds(t, {});
  schema.definitions = {
    record: {
      allOf: [{ $ref: main + "primitives/objects/Object.schema.json" }],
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

test("references accept the object types of included extensions, in extension files only", async (t) => {
  const out = await exported(t, current);
  const schemas = catalog(await localSchemas(schemaDir));
  const { dir } = await registryWithHolds(t, {});
  const check = () =>
    verifyDirectory(out, schemas, {
      includeExtensions: true,
      registryDir: dir,
    });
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
  const schemas = catalog(await localSchemas(schemaDir));
  const { dir, path, schema } = await registryWithHolds(t, {});
  schema.properties.holds.items.properties.object_type = {
    enum: ["NOTE", "NOTE:ARCHIVED"],
  };
  await writeFile(path, JSON.stringify(schema));
  const holds = [{ object_type: "NOTE", id: "ARCHIVED:42" }];
  const about = { object_type: "NOTE:ARCHIVED", object_id: "42" };
  const check = async () => {
    await extend(out, { payload: { date: "2024-01-01", holds, about } });
    return verifyDirectory(out, schemas, {
      includeExtensions: true,
      registryDir: dir,
    });
  };
  await assert.rejects(check(), /references missing object NOTE:ARCHIVED:42/);
  holds.push({ object_type: "NOTE:ARCHIVED", id: "42" });
  assert.deepEqual(await check(), []);
});

test("a profile can forbid a core record type without declaring it", async (t) => {
  const out = await exported(t, current);
  const schemas = catalog(await localSchemas(schemaDir));
  const { dir, path, schema } = await registryWithHolds(t, {
    type: "STAKEHOLDER",
  });
  schema.properties.holds.items = { not: schema.properties.holds.items };
  await writeFile(path, JSON.stringify(schema));
  const check = async (holds) => {
    await extend(out, { payload: { date: "2024-01-01", holds } });
    return verifyDirectory(out, schemas, {
      includeExtensions: true,
      registryDir: dir,
    });
  };
  assert.deepEqual(await check([]), []);
  await assert.rejects(
    check([{ object_type: "STAKEHOLDER", id: "p1" }]),
    /must NOT be valid/
  );
});

test("an extension cannot redefine a core object type, but can narrow a reference to one", async (t) => {
  const out = await exported(t, current);
  const schemas = catalog(await localSchemas(schemaDir));
  const { dir, path, schema } = await registryWithHolds(t, {
    type: "STAKEHOLDER",
  });
  const check = () =>
    verifyDirectory(out, schemas, {
      includeExtensions: true,
      registryDir: dir,
    });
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
  const schemas = catalog(await localSchemas(schemaDir));
  const example = { id: "ocf.example", version: "1.0.0" };
  const other = { id: "ocf.other", version: "1.0.0" };
  const row = JSON.parse(await readFile(join(registryDir, "registry.json")))
    .profiles[0];
  const { dir, schema } = await registryWithHolds(t, {
    rows: [
      { ...row, ...other, schema: "profiles/ocf.other/1.0.0/schema.json" },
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
  const check = () =>
    verifyDirectory(out, schemas, {
      includeExtensions: true,
      registryDir: dir,
    });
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
  const schemas = catalog(await localSchemas(schemaDir));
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
    const check = () =>
      verifyDirectory(out, schemas, {
        includeExtensions: true,
        registryDir,
      });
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

test("extension checks are refused for anything but validating a directory", async (t) => {
  const out = await exported(t, current);
  await extend(out);
  const manifest = join(out, "Manifest.ocf.json");
  const refused = /--include-extensions applies only to validating a directory/;
  const registry = [optIn, "--registry-dir", registryDir];
  for (const [args, input] of [
    [["validate", manifest, ...current, ...registry]],
    [["validate", "-", ...current, optIn], JSON.stringify(stakeholder)],
    [["describe", "STAKEHOLDER", optIn]],
    [["object", "STAKEHOLDER", optIn], JSON.stringify(stakeholder)],
    [
      [
        "export",
        join(out, "..", "input.json"),
        "--issuer",
        join(out, "..", "issuer.json"),
        "--as-of",
        "2024-01-01",
        "--out",
        join(out, "..", "again"),
        ...current,
        optIn,
        "--registry-ref",
        "nonsense",
      ],
    ],
  ]) {
    const result = run(args, input);
    assert.equal(result.status, 1, args.join(" "));
    assert.match(result.stderr, refused);
    assert.equal(result.stdout, "");
  }
  await assert.rejects(stat(join(out, "..", "again")), { code: "ENOENT" });
  // Without the flag these still work.
  assert.equal(run(["validate", manifest, ...current]).status, 0);
});

test("the registry is read from one commit: main by default, or a chosen branch, tag, or SHA", async (t) => {
  const out = await exported(t, current);
  await extend(out);
  const schemas = catalog(await localSchemas(schemaDir));
  const repository = "Open-Cap-Table-Coalition/OCF-Extensions-DRAFT";
  const api = "https://api.github.com/repos/" + repository + "/commits/";
  const raw = "https://raw.githubusercontent.com/" + repository + "/";
  const sha = "a".repeat(40);
  const pinned = "B".repeat(40);
  const files = [
    "registry.json",
    "registry.schema.json",
    "profiles/ocf.example/1.0.0/schema.json",
  ];
  // Verifies with the given options and returns the reported commit and URLs.
  const read = async (options) => {
    const urls = [];
    const commits = [];
    const get = async (url) => {
      urls.push(url);
      if (url.startsWith(api)) return { sha };
      const path = url.slice(url.indexOf("/", raw.length) + 1);
      return JSON.parse(await readFile(join(registryDir, path)));
    };
    const reportCommit = (commit) => commits.push(commit);
    const warnings = await verifyDirectory(out, schemas, {
      ...options,
      get,
      reportCommit,
    });
    assert.deepEqual(warnings, options.includeExtensions ? [] : [unchecked]);
    return { urls, commits };
  };
  const at = (commit) => files.map((file) => raw + commit + "/" + file);

  assert.deepEqual(await read({}), { urls: [], commits: [] });
  assert.deepEqual(await read({ includeExtensions: true }), {
    urls: [api + "main", ...at(sha)],
    commits: [sha],
  });
  assert.deepEqual(
    await read({ includeExtensions: true, registryRef: "feature/test" }),
    {
      urls: [api + "feature%2Ftest", ...at(sha)],
      commits: [sha],
    }
  );
  // A full SHA needs no lookup.
  assert.deepEqual(
    await read({ includeExtensions: true, registryRef: pinned }),
    {
      urls: at(pinned.toLowerCase()),
      commits: [pinned.toLowerCase()],
    }
  );

  const both = run([
    "validate",
    out,
    ...current,
    "--registry-dir",
    registryDir,
    "--registry-ref",
    "main",
  ]);
  assert.equal(both.status, 1);
  assert.match(both.stderr, /Choose one registry source/);
});

test("local registry reads stay within the resolved registry directory", async (t) => {
  const out = await exported(t, current);
  await extend(out);
  const schemas = catalog(await localSchemas(schemaDir));
  const check = (dir) =>
    verifyDirectory(out, schemas, {
      includeExtensions: true,
      registryDir: dir,
    });
  const dir = await registryWith(t, {});
  const alias = join(dirname(out), "registry-link");
  await symlink(dir, alias);
  assert.deepEqual(await check(alias), []);
  for (const name of ["registry.json", "registry.schema.json", "profiles"]) {
    const file = join(dir, name);
    await rename(file, file + ".saved");
    await symlink(join(registryDir, name), file);
    await assert.rejects(check(alias), /Path outside registry/);
    await rm(file);
    await rename(file + ".saved", file);
  }
});

test("a registry that does not match its own schema is refused", async (t) => {
  const out = await exported(t, current);
  await extend(out);
  const schemas = catalog(await localSchemas(schemaDir));
  const check = (registryDir) =>
    verifyDirectory(out, schemas, {
      includeExtensions: true,
      registryDir,
    });

  await assert.rejects(
    check(await registryWith(t, { min_ocf_version: undefined })),
    {
      message:
        "registry.json /profiles/0/min_ocf_version must have required property 'min_ocf_version'",
    }
  );
  await assert.rejects(
    check(await registryWith(t, { status: undefined })),
    /registry\.json \/profiles\/0\/status must have required property 'status'/
  );
  await assert.rejects(
    check(await registryWith(t, { requires_profiles: 5 })),
    /registry\.json \/profiles\/0\/requires_profiles must be array/
  );
  // A row the package does not use is checked too.
  await assert.rejects(
    check(await registryWith(t, {}, { id: "ocf.other", version: "1.0.0" })),
    /registry\.json \/profiles\/1\/status must have required property 'status'/
  );

  const bare = await registryWith(t, {});
  await rm(join(bare, "registry.schema.json"));
  await assert.rejects(check(bare), /registry\.schema\.json/);
});

test("an empty registry option is refused and never falls back to the network", async (t) => {
  const out = await exported(t, current);
  await extend(out);
  const validate = ["validate", out, ...current, optIn];
  const noDir = run([...validate, "--registry-dir", ""]);
  assert.equal(noDir.status, 1);
  assert.match(noDir.stderr, /--registry-dir needs a directory/);
  const noRef = run([...validate, "--registry-ref", ""]);
  assert.equal(noRef.status, 1);
  assert.match(noRef.stderr, /--registry-ref needs a branch, tag, or SHA/);

  // As a library, an empty directory is still a directory, not the default.
  const schemas = catalog(await localSchemas(schemaDir));
  await assert.rejects(
    verifyDirectory(out, schemas, {
      includeExtensions: true,
      registryDir: "",
      get: () => assert.fail("unexpected network request"),
    }),
    { code: "ENOENT" }
  );
});

test("registry checks find unlisted profile and vendor payloads before any lookup", async (t) => {
  const out = await exported(t, current);
  await extend(out);
  const schemas = catalog(await localSchemas(schemaDir));
  const check = () =>
    verifyDirectory(out, schemas, {
      includeExtensions: true,
      registryDir: join(out, "missing"),
    });
  for (const [dir, list] of [
    ["profiles/ocf.example/nested", "profile_files"],
    ["vendor/com.example.other", "vendor_extension_files"],
  ]) {
    const file = dir + "/extra.json";
    await mkdir(join(out, dir), { recursive: true });
    await writeFile(join(out, file), "{}");
    await assert.rejects(check(), {
      message: file + " is not listed in " + list,
    });
    await rm(join(out, file));
  }

  // A file the manifest lists as a core file is still in the wrong list.
  const path = join(out, "Manifest.ocf.json");
  const manifest = JSON.parse(await readFile(path));
  const [entry] = manifest.stakeholders_files;
  const moved = "vendor/com.example.other/" + basename(entry.filepath);
  await rename(join(out, entry.filepath), join(out, moved));
  entry.filepath = moved;
  await writeFile(path, JSON.stringify(manifest));
  await assert.rejects(check(), {
    message: moved + " is not listed in vendor_extension_files",
  });
});

test("symbolic links are refused in the profile and vendor directories", async (t) => {
  const schemas = catalog(await localSchemas(schemaDir));
  const check = (out) =>
    verifyDirectory(out, schemas, {
      includeExtensions: true,
      registryDir,
    });

  // A listed file whose payload sits outside the directory of its extension.
  const file = await exported(t, current);
  await extend(file);
  await rename(join(file, filepath), join(file, "elsewhere.json"));
  await symlink("../../elsewhere.json", join(file, filepath));
  await assert.rejects(check(file), {
    message: "Symbolic link in extension directory: " + filepath,
  });

  const directory = await exported(t, current);
  await extend(directory);
  await rename(join(directory, dirname(filepath)), join(directory, "real"));
  await symlink("../real", join(directory, dirname(filepath)));
  await assert.rejects(check(directory), {
    message: "Symbolic link in extension directory: " + dirname(filepath),
  });
});

test("reusing a catalog applies the selected registry's schema content", async (t) => {
  const out = await exported(t, current);
  await extend(out);
  const schemas = catalog(await localSchemas(schemaDir));
  const check = (dir) =>
    verifyDirectory(out, schemas, {
      includeExtensions: true,
      registryDir: dir,
    });
  const modified = await registryWith(t, {});
  const path = join(modified, "profiles/ocf.example/1.0.0/schema.json");
  const schema = JSON.parse(await readFile(path));
  schema.properties.date = { const: "2030-01-01" };
  await writeFile(path, JSON.stringify(schema));
  assert.deepEqual(await check(registryDir), []);
  await assert.rejects(check(modified), /date must be equal to constant/);
  assert.deepEqual(await check(registryDir), []);
});

test("core objects are only traversed for enabled extension reference checks", async (t) => {
  const out = await exported(t, current);
  const schemas = catalog(await localSchemas(schemaDir));
  const checkFile = schemas.checkFile;
  schemas.checkFile = (type, data, file) => {
    checkFile(type, data, file);
    if (data.items)
      data.items[Symbol.iterator] = () =>
        assert.fail("unexpected reference index");
  };
  assert.deepEqual(
    await verifyDirectory(out, schemas, { includeExtensions: true }),
    []
  );
  await extend(out);
  assert.deepEqual(await verifyDirectory(out, schemas), [unchecked]);
  const { stakeholders_files } = JSON.parse(
    await readFile(join(out, "Manifest.ocf.json"))
  );
  await writeFile(join(out, stakeholders_files[0].filepath), " ", {
    flag: "a",
  });
  await assert.rejects(verifyDirectory(out, schemas), /checksum/);
});

test("an extension record's type is found however its id and object_type are joined", async (t) => {
  const schemas = catalog(await localSchemas(schemaDir));
  const core =
    "https://raw.githubusercontent.com/Open-Cap-Table-Coalition/Open-Cap-Format-OCF/main/schema/";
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
  const check = () =>
    verifyDirectory(out, schemas, {
      includeExtensions: true,
      registryDir: dir,
    });
  const declare = async (type) => {
    schema.properties.holds.items = { ...object, ...typed(type) };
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
  await declare("STAKEHOLDER");
  await assert.rejects(check(), /redefines object type STAKEHOLDER/);
});

test("a listed extension file must belong to a declared extension, with or without registry checks", async (t) => {
  const out = await exported(t, current);
  const schemas = catalog(await localSchemas(schemaDir));
  const unowned = {
    message: filepath + " does not belong to a declared extension",
  };

  // Listed, but nothing is declared.
  await extend(out, { profiles: [] });
  await assert.rejects(verifyDirectory(out, schemas), unowned);
  const result = run(["validate", out, ...current]);
  assert.equal(result.status, 1);
  assert.equal(result.stderr, unowned.message + "\n");
  // Listed under another extension's folder, or in the other list.
  await extend(out, { profiles: [{ id: "ocf.other", version: "1.0.0" }] });
  await assert.rejects(verifyDirectory(out, schemas), unowned);
  const { profile_files } = JSON.parse(
    await readFile(join(out, "Manifest.ocf.json"))
  );
  await extend(out, {
    profile_files: [],
    vendor_extension_files: profile_files,
  });
  await assert.rejects(verifyDirectory(out, schemas), unowned);

  await extend(out);
  assert.deepEqual(await verifyDirectory(out, schemas), [unchecked]);
});

test("unlisted files under profiles/ and vendor/ are refused without registry checks", async (t) => {
  const out = await exported(t, current);
  const schemas = catalog(await localSchemas(schemaDir));
  const check = (options) => verifyDirectory(out, schemas, options);
  await extend(out);
  assert.deepEqual(await check(), [unchecked]);

  for (const [file, list] of [
    ["profiles/ocf.example/.hidden.json", "profile_files"],
    ["vendor/notes.txt", "vendor_extension_files"],
  ]) {
    await mkdir(dirname(join(out, file)), { recursive: true });
    await writeFile(join(out, file), "{}");
    const unlisted = { message: file + " is not listed in " + list };
    await assert.rejects(check(), unlisted);
    await assert.rejects(check({ includeExtensions: true }), unlisted);
    await rm(join(out, file));
  }
  await symlink(join(out, filepath), join(out, "profiles/link.json"));
  await assert.rejects(check(), {
    message: "Symbolic link in extension directory: profiles/link.json",
  });

  // The bundled 1.2.0 schemas have no extension lists, so they do not
  // reserve the directories.
  const plain = await exported(t);
  await mkdir(join(plain, "vendor"));
  await writeFile(join(plain, "vendor/notes.txt"), "notes");
  for (const options of [[], [optIn, "--registry-dir", registryDir]]) {
    const result = run(["validate", plain, ...options]);
    assert.equal(result.status, 0, result.stderr);
  }
});

test("a file that is not JSON is named in the error", async (t) => {
  const out = await exported(t, current);
  const schemas = catalog(await localSchemas(schemaDir));
  const check = (options) => verifyDirectory(out, schemas, options);
  const withRegistry = { includeExtensions: true, registryDir };
  const starts = (name) => (message) =>
    message.startsWith(name + " is not valid JSON: ");
  const notJson = (name) => (error) => starts(name)(error.message);
  const path = join(out, "Manifest.ocf.json");

  await extend(out);
  const manifest = JSON.parse(await readFile(path));
  const corrupt = async (entry) => {
    const bytes = "not json";
    await writeFile(join(out, entry.filepath), bytes);
    entry.md5 = createHash("md5").update(bytes).digest("hex");
    await writeFile(path, JSON.stringify(manifest));
  };
  await corrupt(manifest.profile_files[0]);
  await assert.rejects(check(), notJson(filepath));
  await assert.rejects(check(withRegistry), notJson(filepath));
  const result = run(["validate", out, ...current, "--json"]);
  assert.ok(starts(filepath)(JSON.parse(result.stderr).errors[0].message));

  const [core] = manifest.stakeholders_files;
  await corrupt(core);
  await assert.rejects(check(), notJson(core.filepath));
  await writeFile(path, "not json");
  await assert.rejects(check(), notJson("Manifest.ocf.json"));

  // The registry's own files are named the same way.
  const clean = await exported(t, current);
  await extend(clean);
  const broken = await registryWith(t, {});
  await writeFile(join(broken, "registry.json"), "not json");
  await assert.rejects(
    verifyDirectory(clean, schemas, {
      includeExtensions: true,
      registryDir: broken,
    }),
    notJson("registry.json")
  );
});

test("malformed registry content is reported as the registry's", async (t) => {
  const out = await exported(t, current);
  await extend(out);
  const schemas = catalog(await localSchemas(schemaDir));
  const check = (registryDir) =>
    verifyDirectory(out, schemas, { includeExtensions: true, registryDir });

  // The index is checked against its schema before anything is read from it.
  const empty = await registryWith(t, {});
  await writeFile(join(empty, "registry.json"), "null");
  await assert.rejects(check(empty), {
    message: "registry.json must be object",
  });
  // A schema that allows anything does not make an empty index readable.
  await writeFile(join(empty, "registry.schema.json"), "{}");
  await assert.rejects(check(empty), {
    message: "Unsupported extension registry undefined",
  });
  const later = await registryWith(t, {});
  const index = JSON.parse(await readFile(join(later, "registry.json")));
  await writeFile(
    join(later, "registry.json"),
    JSON.stringify({ ...index, version: "2.0.0" })
  );
  await writeFile(join(later, "registry.schema.json"), "{}");
  await assert.rejects(check(later), {
    message: "Unsupported extension registry 2.0.0",
  });

  // The registry schema's version pattern allows what semver does not.
  await assert.rejects(
    check(await registryWith(t, { min_ocf_version: "01.2.0" })),
    { message: "ocf.example 1.0.0 has unsupported min_ocf_version 01.2.0" }
  );
});
