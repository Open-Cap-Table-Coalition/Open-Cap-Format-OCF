import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { run } from "./support/cli.mjs";

const checkout = [
  "--schema-dir",
  fileURLToPath(new URL("../../../schema", import.meta.url)),
];
const template = (type, ...options) => {
  const result = run(["template", type, ...options]);
  assert.equal(result.status, 0, result.stderr);
  return JSON.parse(result.stdout);
};

test("template prints the smallest record of a type, to fill in", () => {
  const record = template("STAKEHOLDER");
  assert.match(record.id, /^[0-9a-f]{8}-[0-9a-f]{4}-/);
  assert.deepEqual(
    { ...record, id: "p1" },
    {
      id: "p1",
      object_type: "STAKEHOLDER",
      name: { legal_name: "<string>" },
      stakeholder_type: "<INDIVIDUAL|INSTITUTION>",
    }
  );
  // As printed it is refused; with its placeholders replaced it is valid.
  const printed = run(["object", "STAKEHOLDER"], JSON.stringify(record));
  assert.equal(printed.status, 1);
  assert.match(printed.stderr, /\/stakeholder_type must be equal to one/);
  const filled = { ...record, stakeholder_type: "INDIVIDUAL" };
  filled.name = { legal_name: "A Lee" };
  assert.equal(
    run(["object", "STAKEHOLDER"], JSON.stringify(filled)).status,
    0
  );
  for (const args of [["template", "NOPE"], ["template"]])
    assert.equal(run(args).status, 1, args.join(" "));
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
