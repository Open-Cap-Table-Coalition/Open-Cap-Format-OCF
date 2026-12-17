import { beforeAll, describe, expect, it } from "@jest/globals";

import { readSchemas } from "../../../schema-utils/Loaders.js";
import { main_schema_base } from "../../../schema-utils/RefRebase.js";
import Schema from "../Schema.js";

describe("the constraints a generated page states", () => {
  let schema: Schema;

  beforeAll(async () => {
    schema = new Schema((await readSchemas()) as any[]);
  });

  const page = (path: string): string =>
    (
      schema.findSchemaNodeById(
        `${main_schema_base}${path}.schema.json`
      ) as unknown as { markdownOutput: () => string }
    ).markdownOutput();
  const row = (path: string, property: string): string =>
    page(path)
      .split("\n")
      .find((line) => line.startsWith(`| ${property} `)) ?? "";

  it("states the length of a string type", () => {
    expect(page("types/CountryCode")).toContain("_Length: 2_");
    expect(page("types/CountrySubdivisionCode")).toContain(
      "_Minimum length: 1; maximum length: 3_"
    );
  });

  it.each([
    ["types/vesting/VestingScheduleCliff", "length", "Minimum: 0"],
    [
      "objects/transactions/issuance/WarrantIssuance",
      "vestings",
      "At least 1 item",
    ],
    [
      "objects/transactions/issuance/WarrantIssuance",
      "quantity_source",
      "Default: `UNSPECIFIED`",
    ],
    [
      "objects/transactions/issuance/ConvertibleIssuance",
      "conversion_triggers",
      "At least 1 item",
    ],
  ])("states on %s that %s has: %s", (path, property, note) => {
    expect(row(path, property)).toContain(note);
  });

  it("writes a null branch without empty parentheses", () => {
    const found = page(
      "objects/transactions/issuance/EquityCompensationIssuance"
    );
    expect(found).toContain("`NULL`");
    expect(found).not.toContain("_()_");
  });

  it.each([
    [
      "objects/Document",
      "- Exactly one of:\n    - `path` is present\n    - `uri` is present",
    ],
    [
      "objects/StockPlan",
      "    - `stock_class_id` is present and `stock_class_ids` is absent",
    ],
    [
      "objects/Issuer",
      "    - `country_subdivision_of_formation` and `country_subdivision_name_of_formation` are not both present",
    ],
    [
      "types/conversion_mechanisms/ValuationBasedConversionMechanism",
      "    - `valuation_type` is `CAP` and `valuation_amount` is present",
    ],
    [
      "objects/transactions/issuance/EquityCompensationIssuance",
      "- `vesting_template_id` requires `vesting_start_date`",
    ],
  ])("states the rules of %s", (path, text) => {
    expect(page(path)).toContain(text);
  });

  it("keeps a | or a line break in schema text inside its table cell", () => {
    const made = new Schema([
      {
        $id: `${main_schema_base}types/Cells.schema.json`,
        title: "Type - Cells",
        description: "Cells",
        type: "object",
        properties: {
          amount: {
            type: "string",
            description: "Amount | in the currency\nof the issuer",
          },
          // As typed: a\|b, where the pipe already follows a backslash.
          pattern: { type: "string", description: "a\\|b and \\d" },
          label: { type: "string", pattern: "[^\t\n]" },
        },
      } as any,
    ]);
    const found = (
      made.findSchemaNodeById(
        `${main_schema_base}types/Cells.schema.json`
      ) as unknown as { markdownOutput: () => string }
    ).markdownOutput();

    expect(found).toContain("Amount \\| in the currency</br>of the issuer");
    // An odd run of backslashes keeps the pipe escaped; others are untouched.
    expect(found).toContain("a\\\\\\|b and \\d");
    expect(found).toContain("_Pattern: `[^\\t\\n]`_");
  });
});
