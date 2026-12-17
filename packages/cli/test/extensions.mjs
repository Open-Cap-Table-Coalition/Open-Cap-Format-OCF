import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import {
  mkdir,
  readFile,
  rename,
  rm,
  stat,
  symlink,
  writeFile,
} from "node:fs/promises";
import { basename, dirname, join } from "node:path";
import { test } from "node:test";
import { verifyDirectory } from "../lib/export.mjs";
import { catalog } from "../lib/schema.mjs";
import { run } from "./support/cli.mjs";
import { extend, filepath } from "./support/extend.mjs";
import {
  checkRegistry,
  current,
  developmentVersion,
  exported,
  registered,
  registryDir,
  registryWith,
  releaseSource,
  schemas,
  selected,
  stakeholder,
} from "./support/extension-fixture.mjs";

const optIn = "--include-extensions";
const unchecked =
  "ocf.example 1.0.0 was not checked against the extension registry; pass " +
  optIn;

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
  const check = (dir = registryDir) => checkRegistry(out, dir);
  const example = { id: "ocf.example", version: "1.0.0" };

  await extend(out, { profiles: [{ ...example, version: "1.0.1" }] });
  await assert.rejects(check(), /unregistered extension ocf.example 1.0.1/);
  await extend(out, {
    profiles: [],
    profile_files: [],
    vendor_extensions: [example],
  });
  // The wrong list for the ID is not a registry matter, registered or not:
  // the manifest schema gives each list the IDs of its own namespace.
  await assert.rejects(
    check(),
    /\/vendor_extensions\/0\/id must match pattern/
  );
  // The CLI checks the namespace itself too, for schemas that do not.
  const loose = structuredClone(selected);
  const lists = loose["files/OCFManifestFile.schema.json"].properties;
  lists.vendor_extensions.items = lists.profiles.items;
  await assert.rejects(
    verifyDirectory(out, catalog(loose), {
      includeExtensions: true,
      registryDir,
    }),
    { message: 'vendor_extensions IDs must start with "com.": ocf.example' }
  );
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
  // The dependencies of the declared extensions never lead back to one.
  const itself = await registryWith(t, {
    requires_profiles: [{ id: "ocf.example", version: ">=1.0.0" }],
  });
  await assert.rejects(check(itself), {
    message: "Circular requires_profiles dependency: ocf.example → ocf.example",
  });
  const other = "profiles/ocf.other/data.json";
  await mkdir(dirname(join(out, other)), { recursive: true });
  await writeFile(join(out, other), await readFile(join(out, filepath)));
  const { profile_files } = JSON.parse(
    await readFile(join(out, "Manifest.ocf.json"))
  );
  await extend(out, {
    profiles: [example, { id: "ocf.other", version: "1.0.0" }],
    profile_files: [...profile_files, { ...profile_files[0], filepath: other }],
  });
  const requires = (id) => ({
    requires_profiles: [{ id, version: ">=1.0.0" }],
  });
  const circular = await registryWith(t, requires("ocf.other"), {
    ...registered,
    id: "ocf.other",
    ...requires("ocf.example"),
  });
  await assert.rejects(check(circular), {
    message:
      "Circular requires_profiles dependency: ocf.example → ocf.other → ocf.example",
  });
  const chained = await registryWith(t, requires("ocf.other"), {
    ...registered,
    id: "ocf.other",
  });
  assert.deepEqual(await check(chained), []);
  await rm(dirname(join(out, other)), { recursive: true });
  // Many extensions that share dependencies are each walked once: forty
  // rows that each require every later one, with one cycle at the far end.
  const ids = Array.from({ length: 40 }, (_, i) => "ocf.dense-" + i);
  const dense = (last) =>
    ids.map((id, i) => ({
      ...registered,
      id,
      requires_profiles: [
        ...ids.slice(i + 1).map((id) => ({ id, version: ">=1.0.0" })),
        ...(i === ids.length - 1 ? last : []),
      ],
    }));
  for (const id of ids) {
    const file = "profiles/" + id + "/data.json";
    await mkdir(dirname(join(out, file)), { recursive: true });
    await writeFile(join(out, file), await readFile(join(out, filepath)));
  }
  await extend(out, {
    profiles: [example, ...ids.map((id) => ({ id, version: "1.0.0" }))],
    profile_files: [
      ...profile_files,
      ...ids.map((id) => ({
        ...profile_files[0],
        filepath: "profiles/" + id + "/data.json",
      })),
    ],
  });
  assert.deepEqual(await check(await registryWith(t, {}, ...dense([]))), []);
  await assert.rejects(
    check(
      await registryWith(t, {}, ...dense([{ id: ids[38], version: ">=1.0.0" }]))
    ),
    {
      message:
        "Circular requires_profiles dependency: ocf.dense-38 → ocf.dense-39 → ocf.dense-38",
    }
  );
  for (const id of ids)
    await rm(join(out, "profiles", id), { recursive: true });
  await extend(out);
  const outside = await registryWith(t, { schema: "../schema.json" });
  await assert.rejects(check(outside), /registry\.json \/profiles\/0\/schema/);
  // The CLI keeps schemas inside the registry even if its schema allows more.
  await writeFile(join(outside, "registry.schema.json"), "{}");
  await assert.rejects(check(outside), /outside the registry/);
});

test("extension schemas resolve core types when the selected schemas use release IDs", async (t) => {
  const source = await releaseSource(t);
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
  const check = (dir) => checkRegistry(out, dir);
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
  const check = (registryDir) => checkRegistry(out, registryDir);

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

  // A registry can loosen the schema it publishes. The row fields the CLI
  // reads are checked whatever that schema requires.
  const loose = async (changes) => {
    const dir = await registryWith(t, changes);
    const file = join(dir, "registry.schema.json");
    const schema = JSON.parse(await readFile(file));
    const row = schema.definitions.profileRow;
    delete row.required;
    delete row.properties.requires_profiles.items.required;
    await writeFile(file, JSON.stringify(schema));
    return dir;
  };
  assert.deepEqual(await check(await loose({})), []);
  const invalid = (fields) => ({
    message:
      "Registry row ocf.example 1.0.0 has no valid " +
      fields +
      ", which registry format 1 requires",
  });
  for (const key of [
    "status",
    "schema",
    "requires_ocf",
    "min_ocf_version",
    "requires_profiles",
  ])
    await assert.rejects(
      check(await loose({ [key]: undefined })),
      invalid(key)
    );
  await assert.rejects(
    check(await loose({ requires_profiles: [{ id: "ocf.other" }] })),
    invalid("requires_profiles")
  );
  await assert.rejects(
    check(await loose({ schema: undefined, requires_profiles: undefined })),
    invalid("schema, requires_profiles")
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
  const check = (out) => checkRegistry(out, registryDir);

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
  const check = (dir) => checkRegistry(out, dir);
  const modified = await registryWith(t, {});
  const path = join(modified, "profiles/ocf.example/1.0.0/schema.json");
  const schema = JSON.parse(await readFile(path));
  schema.properties.date = { const: "2030-01-01" };
  await writeFile(path, JSON.stringify(schema));
  assert.deepEqual(await check(registryDir), []);
  await assert.rejects(check(modified), /date must be equal to constant/);
  assert.deepEqual(await check(registryDir), []);
});

test("a listed extension file must belong to a declared extension, with or without registry checks", async (t) => {
  const out = await exported(t, current);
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
  const check = (registryDir) => checkRegistry(out, registryDir);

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
