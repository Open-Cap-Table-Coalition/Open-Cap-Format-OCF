import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { skeleton } from "../lib/prompt.mjs";
import { catalog, loadSchemas } from "../lib/schema.mjs";
import { run } from "./support/cli.mjs";

const checkout = [
  "--schema-dir",
  fileURLToPath(new URL("../../../schema", import.meta.url)),
];
const text = { $fill: "string" };
const template = (type, ...options) => {
  const result = run(["template", type, ...options]);
  assert.equal(result.status, 0, result.stderr);
  return JSON.parse(result.stdout);
};

test("template requires even nested free text to be filled in", () => {
  const record = template("STAKEHOLDER");
  assert.match(record.id, /^[0-9a-f]{8}-[0-9a-f]{4}-/);
  assert.deepEqual(
    { ...record, id: "p1" },
    {
      id: "p1",
      object_type: "STAKEHOLDER",
      name: { legal_name: text },
      stakeholder_type: "<INDIVIDUAL|INSTITUTION>",
    }
  );
  // Filling only the enum must still leave the name invalid.
  const printed = run(["object", "STAKEHOLDER"], JSON.stringify(record));
  assert.equal(printed.status, 1);
  assert.match(printed.stderr, /\/stakeholder_type must be equal to one/);
  const filled = { ...record, stakeholder_type: "INDIVIDUAL" };
  const partial = run(["object", "STAKEHOLDER"], JSON.stringify(filled));
  assert.equal(partial.status, 1);
  assert.match(partial.stderr, /\/name\/legal_name must be string/);
  filled.name = { legal_name: "A Lee" };
  assert.equal(
    run(["object", "STAKEHOLDER"], JSON.stringify(filled)).status,
    0
  );
  for (const args of [["template", "NOPE"], ["template"]])
    assert.equal(run(args).status, 1, args.join(" "));
});

test("an untouched stock legend cannot be validated or added to a package", async (t) => {
  const type = "STOCK_LEGEND_TEMPLATE";
  const legend = template(type);
  const input = JSON.stringify(legend);
  const root = await mkdtemp(join(tmpdir(), "ocf-cli-legend-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const init = run(
    ["init", root, "--as-of", "2024-01-01"],
    "i1\nExample\n2020-01-01\nUS\n\n"
  );
  assert.equal(init.status, 0, init.stderr);
  const add = ["add", root, type, "--in", "-"];
  for (const args of [["object", type], ["validate", "-"], add]) {
    const result = run(args, input);
    assert.equal(result.status, 1, args.join(" "));
    assert.equal(result.stdout, "");
    assert.match(result.stderr, /\/name must be string/);
    assert.match(result.stderr, /\/text must be string/);
  }
  const list = run(["list", root, "--type", type]);
  assert.equal(list.status, 0, list.stderr);
  assert.equal(list.stdout, "");
  // No actual string, even the old placeholder, is reserved by validation.
  const filled = { ...legend, name: "Example", text: "<string>" };
  const saved = run(add, JSON.stringify(filled));
  assert.equal(saved.status, 0, saved.stderr);
  assert.deepEqual(JSON.parse(saved.stdout), filled);
});

test("a string pattern that accepts the hint still gets a placeholder of the wrong type", () => {
  assert.deepEqual(skeleton({ type: "string", pattern: ".+" }), {
    $fill: "string matching .+",
  });
});

test("template prefers the current stock plan field in the bundle and checkout", () => {
  for (const source of [[], checkout]) {
    const plan = template("STOCK_PLAN", ...source);
    assert.equal("stock_class_id" in plan, false);
    assert.deepEqual(plan.stock_class_ids, [text]);
    const completed = {
      ...plan,
      plan_name: "Plan",
      initial_shares_reserved: "10",
      stock_class_ids: ["common"],
    };
    const valid = run(
      ["object", "STOCK_PLAN", ...source],
      JSON.stringify(completed)
    );
    assert.equal(valid.status, 0, valid.stderr);
  }
});

test("an unavoidable deprecated field is retained and ties use schema order", () => {
  const old = { type: "string", deprecated: true };
  const result = skeleton({
    type: "object",
    properties: { first: old, second: old, always: old },
    required: ["always"],
    oneOf: [{ required: ["first"] }, { required: ["second"] }],
  });
  assert.deepEqual(result, { first: text, always: text });
});

test("a version planned for deprecation is still current", () => {
  const old = { "x-ocf-stability": "deprecated", const: "old" };
  const current = {
    "x-ocf-stability": "planned_deprecation",
    const: "current",
  };
  assert.equal(
    skeleton({ anyOf: [old, current, { const: "later" }] }),
    "current"
  );
  assert.equal(skeleton({ anyOf: [old] }), "old");
});

test("template skips deprecated fields introduced by nested rules and dependencies", () => {
  const result = skeleton({
    type: "object",
    properties: {
      old: { type: "string", deprecated: true },
      linked: { type: "string" },
      current: { type: "string", deprecated: false },
    },
    anyOf: [
      { oneOf: [{ required: ["linked"] }, { required: ["old"] }] },
      { required: ["current"] },
    ],
    dependencies: { linked: ["old"] },
  });
  assert.deepEqual(result, { current: text });
});

test("template takes the first shape a union allows and the fewest items", () => {
  const record = template("TX_CONVERTIBLE_ISSUANCE");
  assert.deepEqual(record.security_law_exemptions, []);
  assert.equal(record.seniority, "<integer>");
  assert.equal(
    record.investment_amount.currency,
    "<string matching ^[A-Z]{3}$>"
  );
  const [trigger, ...rest] = record.conversion_triggers;
  assert.equal(rest.length, 0);
  assert.equal(trigger.type, "AUTOMATIC_ON_CONDITION");
  const { conversion_mechanism: mechanism } = trigger.conversion_right;
  assert.equal(trigger.conversion_right.type, "CONVERTIBLE_CONVERSION_RIGHT");
  assert.deepEqual(mechanism, {
    type: "SAFE_CONVERSION",
    conversion_mfn: "<boolean>",
  });
});

test("template meets the first branch of a record's rule", () => {
  // One of relationship_started and relationship_ended is required.
  const type = "CE_STAKEHOLDER_RELATIONSHIP";
  const record = template(type, ...checkout);
  assert.match(record.relationship_started, /^<ADVISOR\|/);
  assert.equal("relationship_ended" in record, false);
  const filled = { ...record, date: "2024-01-01", stakeholder_id: "p1" };
  filled.relationship_started = "EMPLOYEE";
  const valid = run(["object", type, ...checkout], JSON.stringify(filled));
  assert.equal(valid.status, 0, valid.stderr);
});

test("template follows the first nested rule even when a fallback would validate", () => {
  const issuer = template("ISSUER", ...checkout);
  assert.match(issuer.country_subdivision_of_formation, /^<string matching /);
  assert.equal("country_subdivision_name_of_formation" in issuer, false);
});

test("template applies independent oneOf and anyOf rules together", async () => {
  // In OCF 1.1.0, issuance had this oneOf alongside the compensation anyOf
  // that the bundled schemas still have.
  const schemas = catalog(await loadSchemas({}));
  const issuance = schemas.describe("TX_EQUITY_COMPENSATION_ISSUANCE");
  issuance.oneOf = [
    { required: ["stock_class_id"] },
    { required: ["stock_plan_id"] },
  ];
  const result = skeleton(issuance);
  assert.deepEqual(result.stock_class_id, text);
  assert.equal("stock_plan_id" in result, false);
  assert.equal(result.compensation_type, "OPTION");
  assert.deepEqual(Object.keys(result.exercise_price), ["amount", "currency"]);
});

test("template follows dependencies of selected fields, including cycles", () => {
  const field = { type: "string" };
  const result = skeleton({
    type: "object",
    properties: { a: field, b: field, c: field, d: field, e: field },
    oneOf: [{ required: ["a"] }, { required: ["d"] }],
    dependencies: { a: ["b"], b: ["c"], c: ["a"], d: ["e"] },
  });
  assert.deepEqual(result, { a: text, b: text, c: text });
});

test("a renamed, versioned record is built from one of its versions", async (t) => {
  // TX_PLAN_SECURITY_ISSUANCE is the old name of a record with versions.
  const type = "TX_PLAN_SECURITY_ISSUANCE";
  const record = template(type, ...checkout);
  assert.equal(record.object_type, type);
  assert.equal(record.expiration_date, null);
  // The first branch of its rule is an option, which needs an exercise price.
  assert.equal(record.compensation_type, "OPTION");
  assert.deepEqual(Object.keys(record.exercise_price), ["amount", "currency"]);
  const root = await mkdtemp(join(tmpdir(), "ocf-cli-template-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const issuer = join(root, "issuer.json");
  await writeFile(
    issuer,
    JSON.stringify({
      id: "i1",
      legal_name: "Example",
      formation_date: "2020-01-01",
      country_of_formation: "US",
    })
  );
  const target = join(root, "package");
  const init = ["init", target, "--issuer", issuer, "--as-of", "2024-01-01"];
  assert.equal(run([...init, ...checkout]).status, 0);
  // The versions are offered first, then the chosen one's fields.
  const asked = run(["add", target, type, ...checkout], "1\n");
  assert.equal(asked.status, 1);
  assert.match(asked.stderr, /^\/:\n {2}1\) \[stable\] .+\n {2}2\) \[alpha\] /);
  assert.match(asked.stderr, /Input ended at: \/id/);
});
