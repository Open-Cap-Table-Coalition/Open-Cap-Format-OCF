import { beforeAll, describe, expect, it } from "@jest/globals";

import { cartaVesting } from "./CartaVesting.js";
import { readJson, readSchemas } from "./Loaders.js";
import type { RawSchemaJson } from "./SchemaComposer.js";
import { schemaPath } from "./SchemaIds.js";

// Exercise the JSON boundary between a producer and an independent reader.
const transfer = (value: unknown) => JSON.parse(JSON.stringify(value));

describe("Carta v1alpha1 vesting", () => {
  let schemas: RawSchemaJson[];
  let exchange: ReturnType<typeof cartaVesting>;
  let terms: Record<string, any>[];
  let grants: Record<string, any>[];

  beforeAll(async () => {
    schemas = await readSchemas();
    exchange = cartaVesting(schemas);
    terms = (await readJson("samples/VestingTerms.v2.ocf.json")).items;
    grants = (await readJson("samples/VestingTransactions.v2.ocf.json")).items;
  });

  it("round-trips the native records through serialized OCF without normalization", () => {
    for (const { id, template } of terms) {
      const record = exchange.importTemplate(id, template);
      expect(transfer(exchange.exportTemplate(transfer(record)))).toStrictEqual(
        template
      );
    }
    for (const { vesting, ...base } of grants) {
      const record = exchange.importVesting(base, vesting);
      expect(transfer(exchange.exportVesting(transfer(record)))).toStrictEqual(
        vesting
      );
    }
  });

  it("retains the guide's 37 releases and the pre-issue cliff", () => {
    const [monthly] = grants;
    const {
      periods: [p],
    } = transfer(exchange.exportTemplate(terms[0]));
    const applied = transfer(exchange.exportVesting(monthly));
    const total = BigInt(monthly.quantity);
    const cliff = (total * BigInt(p.cliffPercentage.value)) / 100n;
    const remainder = (total * BigInt(p.percentage.value)) / 100n;
    const count = BigInt(p.length - p.cliffLength);
    const amounts = [cliff];
    for (let i = 1n; i <= count; i++)
      amounts.push((remainder * i) / count - (remainder * (i - 1n)) / count);
    expect(amounts).toEqual([
      25000n,
      ...Array(12).fill([2083n, 2083n, 2084n]).flat(),
    ]);
    const first = new Date(applied.vestingStartDate.value);
    first.setUTCMonth(first.getUTCMonth() + p.cliffLength);
    expect(first.toISOString().slice(0, 10)).toBe("2024-01-02");
    expect(first.getTime()).toBeLessThan(Date.parse(monthly.date));
    expect(applied.vestedQuantity.value).toBe("25000.00000000000000000000");
  });

  it("keeps the actual quantity even when the rounding choice is unavailable", () => {
    const { vesting, ...base } = grants[1];
    const [earned] = vesting.vestingEvents;
    const { performanceCondition } = terms[1].template.periods[0];
    expect(earned.vestDate).toEqual(performanceCondition.evaluationDate);
    expect(earned.targetQuantity.value).toBe("25000");
    expect(earned.maxQuantity.value).toBe("37500");
    expect(performanceCondition.payoutPercentage.value).toBe("120");
    expect(earned.vestedQuantity.value).toBe("30000");
    const reported = {
      ...earned,
      targetQuantity: { value: "1001" },
      vestedQuantity: { value: "1201" },
    };
    const grant = exchange.importVesting(base, { vestingEvents: [reported] });
    const result = transfer(exchange.exportVesting(grant));
    expect(result.vestingEvents[0].vestedQuantity.value).toBe("1201");
  });

  it("retains all cadence and calendar choices, including a partial final interval", () => {
    const { template } = terms[0];
    for (const vestingMethod of [
      "DAILY",
      "WEEKLY",
      "MONTHLY",
      "BI_MONTHLY",
      "QUARTERLY",
      "SEMI_ANNUALLY",
      "ANNUALLY",
    ]) {
      for (const vestingOccurs of [
        "SAME_DAY_AS_START_DATE",
        "SAME_DAY_AS_START_DATE_MINUS_ONE",
        "FIRST_DAY_OF_MONTH",
        "LAST_DAY_OF_MONTH",
      ]) {
        const source = {
          ...template,
          periods: [
            {
              ...template.periods[0],
              vestingMethod,
              vestingOccurs,
              length: 50,
              immediatePercentage: { value: "1.00" },
              cliffPercentage: { value: "33.3333333333" },
              percentage: { value: "65.6666666667" },
            },
          ],
        };
        const terms = exchange.importTemplate("calendar", source);
        expect(
          transfer(exchange.exportTemplate(transfer(terms)))
        ).toStrictEqual(source);
      }
    }
  });

  it("distinguishes scheduled, pending and failed conditions and their dates", () => {
    const source = {
      ...terms[0].template,
      vestingScheduleType: "HYBRID",
      periods: [
        {
          order: 1,
          length: 1,
          lengthUnit: "YEAR",
          percentage: { value: "50" },
          performanceCondition: {
            type: "PERFORMANCE_CONDITION_TYPE_MARKET",
            status: "PERFORMANCE_CONDITION_STATUS_NOT_EVALUATED",
          },
        },
        { order: 2, milestoneName: "IPO", percentage: { value: "25" } },
        {
          order: 3,
          percentage: { value: "25" },
          performanceCondition: {
            type: "PERFORMANCE_CONDITION_TYPE_EVENT_NON_MARKET",
            status: "PERFORMANCE_CONDITION_STATUS_NOT_ACHIEVED",
            evaluationDate: { value: "2025-02-15" },
            payoutPercentage: { value: "0" },
          },
        },
      ],
    };
    const record = exchange.importTemplate("hybrid", source);
    expect(transfer(exchange.exportTemplate(transfer(record)))).toStrictEqual(
      source
    );
    const { vesting, ...base } = grants[0];
    const events = [
      {
        id: "a",
        vestDate: { value: "2024-01-02" },
        performanceCondition: true,
        vested: false,
      },
      {
        id: "b",
        performanceCondition: true,
        vested: false,
        quantity: { value: "2.50e4" },
      },
    ];
    for (const fields of [
      {},
      { vestingEvents: [] },
      {
        vestingEvents: events,
        vestingSchedule: {
          ...vesting.vestingSchedule,
          lastModifiedDate: { value: "2025-02-15" },
        },
      },
    ]) {
      const grant = exchange.importVesting(base, fields);
      expect(transfer(exchange.exportVesting(transfer(grant)))).toStrictEqual(
        fields
      );
    }
  });

  it("rejects mixed input and reports OCF terms that a native export would lose", () => {
    const [monthly] = terms;
    const [grant] = grants;
    expect(() => exchange.importVesting(grant, {})).toThrow("/vesting");
    expect(() =>
      exchange.importTemplate("x", {
        ...monthly.template,
        periods: [{ period: 1 }],
      })
    ).toThrow("/template/periods/0/period");
    expect(() =>
      exchange.exportTemplate({
        ...monthly,
        acceleration_description: "Single trigger",
      })
    ).toThrow("/acceleration_description");
    expect(() =>
      exchange.exportTemplate({ ...monthly, allocation_type: "BACK_LOADED" })
    ).toThrow("/allocation_type");
    expect(() =>
      exchange.exportTemplate({
        ...monthly,
        period_terms: [{ order: 1, event_id: "ipo" }],
      })
    ).toThrow("/period_terms");
    expect(() =>
      exchange.exportVesting({ ...grant, credit_at_issuance: true })
    ).toThrow("/credit_at_issuance");
  });

  it("exports a record that writes out an OCF default", () => {
    const standard = (path: string, name: string) =>
      schemas.find(({ $id }) => schemaPath($id) === path)?.properties?.[name]
        .default;
    const allocation_type = standard(
      "objects/versions/VestingTerms.v2.schema.json",
      "allocation_type"
    );
    const credit_at_issuance = standard(
      "primitives/objects/transactions/issuance/GrantVesting.schema.json",
      "credit_at_issuance"
    );
    expect([allocation_type, credit_at_issuance]).not.toContain(undefined);
    expect(
      transfer(exchange.exportTemplate({ ...terms[0], allocation_type }))
    ).toStrictEqual(terms[0].template);
    expect(
      transfer(exchange.exportVesting({ ...grants[0], credit_at_issuance }))
    ).toStrictEqual(grants[0].vesting);
  });
});
