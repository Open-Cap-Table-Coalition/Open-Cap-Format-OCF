/**
 * Validates the optional vesting fields on TX_CONVERTIBLE_ISSUANCE against the
 * real schema tree, compiled the same way `utils/validate.mjs` compiles it.
 *
 * `vesting_terms_id` and `vestings` mirror the fields that StockIssuance,
 * WarrantIssuance and EquityCompensationIssuance already carry. Both are
 * optional, so every convertible issuance that was valid before stays valid.
 */
import Ajv from "ajv";
import addFormats from "ajv-formats";
import fs from "fs";
import path from "path";

import {
  STABILITY_KEYWORD,
  STABILITY_LEVELS,
  VERSION_DISPATCHER_KEYWORD,
} from "./SchemaComposer.js";

const SCHEMA_ROOT = "./schema";
const BASE =
  "https://raw.githubusercontent.com/Open-Cap-Table-Coalition/Open-Cap-Format-OCF/main/schema/";
const CONVERTIBLE_ISSUANCE_ID = `${BASE}objects/transactions/issuance/ConvertibleIssuance.schema.json`;
const WARRANT_ISSUANCE_ID = `${BASE}objects/transactions/issuance/WarrantIssuance.schema.json`;

function listSchemaFiles(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return listSchemaFiles(full);
    return entry.name.endsWith(".schema.json") ? [full] : [];
  });
}

function loadSchemas(): any[] {
  return listSchemaFiles(SCHEMA_ROOT).map((file) =>
    JSON.parse(fs.readFileSync(file, "utf8"))
  );
}

function buildValidator(schemas: any[]) {
  const ajv = new Ajv({ schemas, allErrors: true });
  ajv.addKeyword({
    keyword: STABILITY_KEYWORD,
    metaSchema: { type: "string", enum: [...STABILITY_LEVELS] },
  });
  ajv.addKeyword({
    keyword: VERSION_DISPATCHER_KEYWORD,
    metaSchema: { type: "boolean" },
  });
  addFormats(ajv);
  const validate = ajv.getSchema(CONVERTIBLE_ISSUANCE_ID);
  if (!validate) throw new Error("ConvertibleIssuance schema not found");
  return validate;
}

const BASE_CONVERTIBLE = {
  object_type: "TX_CONVERTIBLE_ISSUANCE",
  id: "safe-issuance-1",
  security_id: "safe-1",
  date: "2024-03-01",
  stakeholder_id: "stakeholder-1",
  custom_id: "SAFE-1",
  security_law_exemptions: [],
  convertible_type: "SAFE",
  investment_amount: { amount: "48000", currency: "USD" },
  conversion_triggers: [
    {
      trigger_id: "SAFE-1.TRIG.1",
      type: "AUTOMATIC_ON_CONDITION",
      trigger_condition: "Next equity financing",
      conversion_right: {
        type: "CONVERTIBLE_CONVERSION_RIGHT",
        conversion_mechanism: {
          type: "SAFE_CONVERSION",
          conversion_timing: "PRE_MONEY",
          conversion_mfn: false,
        },
      },
    },
  ],
  seniority: 1,
};

const QUARTERLY_VESTINGS = [
  { date: "2024-06-01", amount: "12000" },
  { date: "2024-09-01", amount: "12000" },
  { date: "2024-12-01", amount: "12000" },
  { date: "2025-03-01", amount: "12000" },
];

describe("TX_CONVERTIBLE_ISSUANCE vesting fields", () => {
  const schemas = loadSchemas();
  const validate = buildValidator(schemas);

  it("still accepts a convertible with no vesting fields (fully vested on issuance)", () => {
    expect(validate(BASE_CONVERTIBLE)).toBe(true);
  });

  it("accepts vesting_terms_id", () => {
    expect(
      validate({ ...BASE_CONVERTIBLE, vesting_terms_id: "4yr-1yr-cliff" })
    ).toBe(true);
  });

  it("accepts an explicit vestings array", () => {
    expect(
      validate({ ...BASE_CONVERTIBLE, vestings: QUARTERLY_VESTINGS })
    ).toBe(true);
  });

  it("accepts both fields together, as warrants and stock do", () => {
    expect(
      validate({
        ...BASE_CONVERTIBLE,
        vesting_terms_id: "4yr-1yr-cliff",
        vestings: QUARTERLY_VESTINGS,
      })
    ).toBe(true);
  });

  it("rejects an empty vestings array", () => {
    expect(validate({ ...BASE_CONVERTIBLE, vestings: [] })).toBe(false);
  });

  it("rejects a vesting entry without an amount", () => {
    expect(
      validate({ ...BASE_CONVERTIBLE, vestings: [{ date: "2024-06-01" }] })
    ).toBe(false);
  });

  it("rejects a vesting entry with extra properties", () => {
    expect(
      validate({
        ...BASE_CONVERTIBLE,
        vestings: [{ date: "2024-06-01", amount: "1", currency: "USD" }],
      })
    ).toBe(false);
  });

  it("rejects a non-string vesting_terms_id", () => {
    expect(validate({ ...BASE_CONVERTIBLE, vesting_terms_id: 7 })).toBe(false);
  });

  it("keeps rejecting unknown properties", () => {
    expect(
      validate({ ...BASE_CONVERTIBLE, vesting_start_date: "2024-03-01" })
    ).toBe(false);
  });

  it("uses the same field types as WarrantIssuance", () => {
    const byId = (id: string) => schemas.find((s) => s.$id === id);
    const convertible = byId(CONVERTIBLE_ISSUANCE_ID).properties;
    const warrant = byId(WARRANT_ISSUANCE_ID).properties;
    expect(convertible.vesting_terms_id.type).toEqual(
      warrant.vesting_terms_id.type
    );
    expect(convertible.vestings.items).toEqual(warrant.vestings.items);
    expect(convertible.vestings.minItems).toEqual(warrant.vestings.minItems);
  });
});
