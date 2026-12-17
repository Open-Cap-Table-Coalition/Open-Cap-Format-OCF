import { beforeAll, describe, expect, it } from "@jest/globals";
import { readdir, readFile } from "node:fs/promises";

import { readSchemas } from "./Loaders.js";
import {
  errorsOf,
  fileSchemasOf,
  objectTypesWithoutSamples,
  ocfAjv,
  ocfValidator,
  schemaProblems,
} from "./OcfValidator.js";
import { release_url } from "./Constants.js";
import { main_schema_base, rebaseRefs } from "./RefRebase.js";
import type { RawSchemaJson } from "./SchemaComposer.js";

const STAKEHOLDER = "objects/Stakeholder.schema.json";

describe("schemaProblems", () => {
  let schemas: RawSchemaJson[];
  // The schemas of /schema, with one of them changed.
  const changed = (path: string, change: (schema: RawSchemaJson) => void) =>
    schemas.map((schema) => {
      if (schema.$id !== main_schema_base + path) return schema;
      const copy = structuredClone(schema);
      change(copy);
      return copy;
    });

  beforeAll(async () => {
    schemas = await readSchemas();
  });

  it("finds nothing wrong with /schema", () => {
    expect(schemaProblems(schemas)).toEqual([]);
  });

  // Ajv accepts this schema, and validates data against it. Only the
  // conventions say OCF does not write a requirement this way.
  it("reports a schema that is valid JSON Schema and breaks an approved pattern", () => {
    const problems = schemaProblems(
      changed(STAKEHOLDER, (schema) => {
        schema.if = { required: ["name"] };
        schema.then = { required: ["issuer_assigned_id"] };
      })
    );
    expect(problems).toHaveLength(2);
    expect(problems[0]).toMatch(/^objects\/Stakeholder\.schema\.json#\/if: /);
    expect(problems[1]).toMatch(/^objects\/Stakeholder\.schema\.json#\/then: /);
  });

  it("reports a $ref no schema answers, as a pattern and as a schema that does not compile", () => {
    const problems = schemaProblems(
      changed(STAKEHOLDER, (schema) => {
        schema.properties!.name.$ref = main_schema_base + "types/Nope.json";
      })
    );
    expect(problems).toContainEqual(
      expect.stringMatching(/Stakeholder\.schema\.json#.* does not resolve$/)
    );
    expect(problems).toContainEqual(
      expect.stringMatching(
        /objects\/Stakeholder\.schema\.json does not compile: can't resolve reference .*types\/Nope\.json/
      )
    );
    // A file schema that holds the stakeholder does not compile either.
    expect(problems).toContainEqual(
      expect.stringMatching(/files\/StakeholdersFile\.schema\.json does not/)
    );
  });

  // docs:generate-release renames every schema for the release, and the
  // release branch is then checked with the same command.
  describe("on a release branch", () => {
    const base = `${release_url}/9.9.9/`;
    const released = (from: RawSchemaJson[]) =>
      from.map((schema) => ({
        ...rebaseRefs(schema, base),
        $id: schema.$id.replace(main_schema_base, base),
      }));

    it("finds nothing wrong with /schema", () => {
      expect(schemaProblems(released(schemas))).toEqual([]);
    });

    it("checks an OCF file against the schemas of the release", async () => {
      const { check } = ocfValidator(released(schemas));
      const sample = await readFile("samples/Stakeholders.ocf.json");
      const file = JSON.parse(sample.toString());
      expect(check(file)).toEqual([]);
      delete file.items[0].name;
      expect(check(file)).toMatchObject([{ at: "/items/0/name" }]);
    });

    it("reports a broken pattern as it does on main", () => {
      const problems = schemaProblems(
        released(
          changed(STAKEHOLDER, (schema) => {
            schema.properties!.name.type = "object";
          })
        )
      );
      expect(problems).toHaveLength(1);
      expect(problems[0]).toMatch(
        /^objects\/Stakeholder\.schema\.json#\/properties\/name\/type: /
      );
    });
  });

  it("reports a schema that is not valid JSON Schema", () => {
    expect(
      schemaProblems(
        changed(STAKEHOLDER, (schema) => {
          (schema as { required: unknown }).required = "name";
        })
      )
    ).toContainEqual(
      expect.stringMatching(/^the schemas do not load: schema is invalid: /)
    );
  });
});

describe("ocfAjv", () => {
  it("knows OCF's formats and annotation keywords", () => {
    const schema = {
      $id: "test://A",
      type: "string",
      format: "date",
      "x-ocf-stability": "alpha",
    };
    const validate = ocfAjv([schema]).getSchema("test://A")!;
    expect(validate("2026-01-31")).toBe(true);
    expect(validate("31 January")).toBe(false);
  });

  // Ajv checks a keyword's value when it compiles the schema that holds it,
  // which is why schemaProblems compiles every schema.
  it.each([
    ["x-ocf-stability", "shaky"],
    ["x-ocf-version-dispatcher", "yes"],
  ])("rejects %s: %j when the schema is compiled", (keyword, value) => {
    const ajv = ocfAjv([{ $id: "test://A", type: "string", [keyword]: value }]);
    expect(() => ajv.getSchema("test://A")).toThrow(keyword);
  });
});

type OcfFile = { file_type: string; items: { [key: string]: any }[] };

describe("the validator over /samples", () => {
  let schemas: RawSchemaJson[];
  let validator: ReturnType<typeof ocfValidator>;
  const samples: { [name: string]: OcfFile } = {};
  const check = (file: unknown) =>
    validator.check(file).map(({ at, message }) => `${at}: ${message}`);
  // A copy of a sample, changed.
  const sample = (name: string, change: (file: OcfFile) => void = () => {}) => {
    const copy = structuredClone(samples[name]);
    change(copy);
    return copy;
  };

  beforeAll(async () => {
    schemas = await readSchemas();
    validator = ocfValidator(schemas);
    for (const name of await readdir("samples"))
      samples[name.replace(".ocf.json", "")] = JSON.parse(
        (await readFile(`samples/${name}`)).toString()
      );
  });

  it("finds a schema for every file type from the schemas themselves", () => {
    expect(validator.fileTypes.sort()).toEqual(
      schemas
        .find((schema) => schema.$id.endsWith("enums/FileType.schema.json"))!
        .enum.sort()
    );
  });

  it("refuses two schemas that declare one file type", () => {
    const file = "files/StakeholdersFile.schema.json";
    const copy = schemas.find(({ $id }) => $id === main_schema_base + file)!;
    expect(() =>
      ocfValidator([...schemas, { ...copy, $id: copy.$id + "2" }])
    ).toThrow(
      `${copy.$id} and ${copy.$id}2 both declare OCF_STAKEHOLDERS_FILE`
    );
  });

  it("accepts every sample", () => {
    for (const [name, file] of Object.entries(samples))
      expect([name, validator.check(file)]).toEqual([name, []]);
  });

  it("reports a file type no schema declares, where no file was checked before", () => {
    expect(check({ file_type: "OCF_BOGUS_FILE", stuff: [] })).toEqual([
      expect.stringMatching(
        /^\/file_type: "OCF_BOGUS_FILE" is not an OCF file type: .*OCF_MANIFEST_FILE/
      ),
    ]);
    expect(check([])).toEqual([": an OCF file is a JSON object"]);
  });

  it.each([
    "TX_STOCK_REISSUANCE",
    "TX_EQUITY_COMPENSATION_REISSUANCE",
    "TX_EQUITY_COMPENSATION_TRANSFER",
    "TX_STOCK_TRANSFER",
    "TX_CONVERTIBLE_TRANSFER",
    "TX_WARRANT_TRANSFER",
  ])("checks the resulting security IDs on %s", (type) => {
    const event = sample("Transactions").items.find(
      (item) => item.object_type === type
    )!;
    const checkIds = (ids: unknown) =>
      validator.checkObject({ ...event, resulting_security_ids: ids });
    const at = "/resulting_security_ids";
    expect(checkIds(["a", "b"])).toEqual([]);
    expect(checkIds(undefined)).toContainEqual(
      expect.objectContaining({ at, keyword: "required" })
    );
    expect(checkIds("a")).toContainEqual(
      expect.objectContaining({ at, keyword: "type" })
    );
    expect(checkIds([1])).toContainEqual(
      expect.objectContaining({ at: at + "/0", keyword: "type" })
    );

    // Stock reissuances accepted both lists before grants could be reissued.
    if (type === "TX_STOCK_REISSUANCE") {
      expect(checkIds([])).toEqual([]);
      expect(checkIds(["a", "a"])).toEqual([]);
    } else {
      expect(checkIds([])).toContainEqual(
        expect.objectContaining({ at, keyword: "minItems" })
      );
      expect(checkIds(["a", "a"])).toContainEqual(
        expect.objectContaining({ at, keyword: "uniqueItems" })
      );
    }
  });

  it.each<[string, string, unknown]>([
    ["TX_EQUITY_COMPENSATION_REPRICING", "resulting_security_ids", ["new"]],
    [
      "TX_EQUITY_COMPENSATION_REISSUANCE",
      "new_exercise_price",
      { amount: "1", currency: "USD" },
    ],
    ["TX_EQUITY_COMPENSATION_REISSUANCE", "split_transaction_id", "split"],
    ["TX_EQUITY_COMPENSATION_REISSUANCE", "balance_security_id", "balance"],
  ])("%s rejects %s", (type, field, value) => {
    const file = sample("Transactions");
    const event = file.items.find((item) => item.object_type === type)!;
    file.items = [{ ...event, [field]: value }];
    expect(check(file)).toEqual([
      `/items/0/${field}: must NOT have additional properties`,
    ]);
  });

  // A value that is not a string can be any size or depth, so it is not shown.
  it("reports a type that is not a string without printing it", () => {
    let deep: unknown = [];
    for (let i = 0; i < 10_000; i++) deep = [deep];
    expect(check({ file_type: deep })).toEqual([
      expect.stringMatching(
        /^\/file_type: must be a string that names an OCF file type: .*OCF_MANIFEST_FILE/
      ),
    ]);
    const file = sample("Stakeholders", (file) => {
      file.items = [{ object_type: deep }, null as any];
    });
    expect(check(file)).toEqual([
      "/items/0/object_type: must be a string that names an OCF object type",
      "/items/1: must be object",
    ]);
  });

  it("reports an object type no schema declares", () => {
    expect(
      check(
        sample("Stakeholders", (file) => {
          file.items[1].object_type = "NOT_A_TYPE";
        })
      )
    ).toEqual(['/items/1/object_type: "NOT_A_TYPE" is not an OCF object type']);
  });

  it("allows stakeholders with the same name and requires the holder ID on each issuance", () => {
    const holders = sample("Stakeholders");
    holders.items = ["sh-1", "sh-2"].map((id) => ({
      object_type: "STAKEHOLDER",
      id,
      name: { legal_name: "John Smith" },
      stakeholder_type: "INDIVIDUAL",
    }));
    expect(check(holders)).toEqual([]);

    const file = sample("Transactions");
    const stock = file.items.find(
      (item) => item.object_type === "TX_STOCK_ISSUANCE"
    )!;
    file.items = holders.items.map(({ id }) => ({
      ...stock,
      id: `issue-${id}`,
      security_id: `stock-${id}`,
      stakeholder_id: id,
    }));
    expect(check(file)).toEqual([]);
    delete file.items[1].stakeholder_id;
    expect(check(file)).toEqual([
      "/items/1/stakeholder_id: must have required property 'stakeholder_id'",
    ]);
  });

  it("reports what is wrong with a record against the schema of its own type", () => {
    expect(
      check(
        sample("Stakeholders", (file) => {
          delete file.items[0].name;
          file.items[2].nickname = "Bo";
          file.items[3].stakeholder_type = "ROBOT";
        })
      )
    ).toEqual([
      "/items/0/name: must have required property 'name'",
      "/items/2/nickname: must NOT have additional properties",
      '/items/3/stakeholder_type: must be equal to one of the allowed values: ["INDIVIDUAL","INSTITUTION"]',
    ]);
  });

  it("accepts optional display labels on legends and both forms of vesting terms", () => {
    const legends = sample("StockLegends");
    delete legends.items[0].code;
    expect(check(legends)).toEqual([]);
    // A space, a no-break space and a byte order mark.
    for (const code of [0x20, 0xa0, 0xfeff]) {
      legends.items[0].code = String.fromCodePoint(code);
      expect(check(legends)).toEqual([
        expect.stringContaining("/items/0/code: must match pattern"),
      ]);
    }

    const terms = sample("VestingTerms");
    terms.items = [
      terms.items[0],
      {
        object_type: "VESTING_TERMS",
        id: "sale",
        statements: [
          { order: 1, event_condition: { event_id: "sale" }, percentage: "1" },
        ],
      },
    ];
    for (const item of terms.items)
      item.acceleration_description = "Single trigger";
    expect(check(terms)).toEqual([]);
    for (const item of terms.items) {
      item.acceleration_description = "";
      expect(validator.checkObject(item)).toContainEqual(
        expect.objectContaining({
          at: "/acceleration_description",
          keyword: "pattern",
        })
      );
    }
  });

  it("reports what is wrong with the file around its items", () => {
    expect(
      check(
        sample("Stakeholders", (file) => {
          Object.assign(file, { surprise: true });
        })
      )
    ).toEqual(["/surprise: must NOT have additional properties"]);
    expect(check({ file_type: "OCF_STAKEHOLDERS_FILE" })).toEqual([
      "/items: must have required property 'items'",
    ]);
    // Both are reported when a record is wrong too.
    expect(
      check(
        sample("Stakeholders", (file) => {
          Object.assign(file, { surprise: true });
          delete file.items[0].name;
        })
      )
    ).toEqual([
      "/items/0/name: must have required property 'name'",
      "/surprise: must NOT have additional properties",
    ]);
  });

  it("checks a file without items, the manifest, against its schema", () => {
    expect(
      check(
        sample("Manifest", (file) => {
          (file as { [key: string]: any }).issuer.legal_name = 7;
        })
      )
    ).toEqual(["/issuer/legal_name: must be string"]);
    // It may not have items, so what they hold is not looked at.
    const file = sample("Manifest", (file) => {
      file.items = [null as any];
    });
    expect(check(file)).toEqual([
      "/items: must NOT have additional properties",
    ]);
  });

  it("accepts stock issuances with or without a certificate type", () => {
    const file = sample("Transactions");
    const stock = file.items.find(
      (item) => item.object_type === "TX_STOCK_ISSUANCE"
    )!;
    file.items = [stock];
    delete stock.certificate_type;
    expect(check(file)).toEqual([]);
    for (const type of ["PHYSICAL", "DIGITAL", "UNCERTIFICATED", "UNKNOWN"]) {
      stock.certificate_type = type;
      expect(check(file)).toEqual([]);
    }
    stock.certificate_type = "PAPER";
    expect(check(file)).toEqual([
      expect.stringContaining(
        "/items/0/certificate_type: must be equal to one of the allowed values"
      ),
    ]);
  });

  it.each([
    [
      "TX_EQUITY_COMPENSATION_CANCELLATION",
      "TX_EQUITY_COMPENSATION_CANCELLATION",
    ],
    ["TX_PLAN_SECURITY_CANCELLATION", "TX_EQUITY_COMPENSATION_CANCELLATION"],
    ["TX_STOCK_CANCELLATION", "TX_STOCK_CANCELLATION"],
  ])("accepts %s with or without a cancellation type", (name, sampled) => {
    const file = sample("Transactions");
    const cancellation = file.items.find(
      (item) => item.object_type === sampled
    )!;
    file.items = [cancellation];
    cancellation.object_type = name;
    delete cancellation.cancellation_type;
    expect(check(file)).toEqual([]);
    for (const type of ["FORFEITURE", "OTHER"]) {
      cancellation.cancellation_type = type;
      expect(check(file)).toEqual([]);
    }
    cancellation.cancellation_type = "EXPIRATION";
    expect(check(file)).toEqual([
      '/items/0/cancellation_type: must be equal to one of the allowed values: ["FORFEITURE","OTHER"]',
    ]);
  });

  it.each([
    ["test-advisor-safe-forfeiture", "portion_cancelled"],
    ["test-fixed-share-transfer", "portion_transferred"],
  ])("requires exactly one of amount or a portion on %s", (id, field) => {
    const event = sample("Transactions").items.find((item) => item.id === id)!;
    const amount = { amount: "12000", currency: "USD" };
    const oneOf = expect.objectContaining({ at: "", keyword: "oneOf" });
    expect(validator.checkObject(event)).toEqual([]);
    expect(validator.checkObject({ ...event, amount })).toContainEqual(oneOf);
    delete event[field];
    expect(validator.checkObject(event)).toContainEqual(oneOf);
    expect(validator.checkObject({ ...event, amount })).toEqual([]);

    event[field] = { numerator: "1" };
    expect(validator.checkObject(event)).toContainEqual(
      expect.objectContaining({
        at: `/${field}/denominator`,
        keyword: "required",
      })
    );
    event[field].denominator = 1;
    expect(validator.checkObject(event)).toContainEqual(
      expect.objectContaining({ at: `/${field}/denominator`, keyword: "type" })
    );
    event[field].denominator = "1";
    delete event.balance_security_id;
    expect(validator.checkObject(event)).toEqual([]);
  });

  it("accepts a convertible issuance that says or omits whether side letters apply", () => {
    const file = sample("Transactions");
    const convertible = file.items.find(
      (item) => item.id === "test-convertible-issuance-all-fields"
    )!;
    file.items = [convertible];
    delete convertible.has_side_letters;
    expect(check(file)).toEqual([]);
    for (const value of [true, false]) {
      convertible.has_side_letters = value;
      expect(check(file)).toEqual([]);
    }
    for (const value of [null, "YES", "UNKNOWN"]) {
      convertible.has_side_letters = value;
      expect(check(file)).toEqual([
        "/items/0/has_side_letters: must be boolean",
      ]);
    }
  });

  it("accepts either convertible vesting field, both together or neither", () => {
    const file = sample("Transactions");
    const safe = file.items.find(
      (item) => item.id === "test-safe-issuance-with-vestings"
    )!;
    expect(safe.vestings).toHaveLength(4);
    file.items = [safe];
    expect(check(file)).toEqual([]);
    safe.vesting_terms_id = "one-year-quarterly";
    expect(check(file)).toEqual([]);
    delete safe.vestings;
    expect(check(file)).toEqual([]);
    delete safe.vesting_terms_id;
    expect(check(file)).toEqual([]);
  });

  it("accepts vesting terms on a zero-investment SAFE for a percentage of capitalization", () => {
    const file = sample("Transactions");
    const safe = file.items.find(
      (item) => item.id === "test-advisor-safe-issuance"
    )!;
    expect(safe.investment_amount.amount).toBe("0");
    expect(safe.vesting_terms_id).toBe("advisor-safe-schedule");
    expect(safe).not.toHaveProperty("vestings");
    expect(
      safe.conversion_triggers[0].conversion_right.conversion_mechanism
    ).toMatchObject({
      type: "FIXED_PERCENT_OF_CAPITALIZATION_CONVERSION",
      converts_to_percent: "0.01",
    });
    file.items = [safe];
    expect(check(file)).toEqual([]);
  });

  it.each<[string, unknown, string]>([
    ["vesting_terms_id", 7, "vesting_terms_id: must be string"],
    ["vestings", [], "vestings: must NOT have fewer than 1 items"],
    [
      "vestings",
      [{ date: "2021-06-01" }],
      "vestings/0/amount: must have required property 'amount'",
    ],
    [
      "vestings",
      [{ date: "2021-06-01", amount: 12000 }],
      "vestings/0/amount: must be string",
    ],
    [
      "vestings",
      [{ date: "2021-02-30", amount: "12000" }],
      'vestings/0/date: must match format "date"',
    ],
    [
      "vestings",
      [{ date: "2021-06-01", amount: "12000", currency: "USD" }],
      "vestings/0/currency: must NOT have additional properties",
    ],
    [
      "vesting_start_date",
      "2021-03-01",
      "vesting_start_date: must NOT have additional properties",
    ],
  ])("rejects %s set to %j on a convertible", (field, value, problem) => {
    const file = sample("Transactions");
    const safe = file.items.find(
      (item) => item.id === "test-safe-issuance-with-vestings"
    )!;
    file.items = [{ ...safe, [field]: value }];
    expect(check(file)).toEqual([`/items/0/${problem}`]);
  });

  it("uses the same vesting field types as a warrant issuance", () => {
    const fields = (type: string) =>
      schemas.find((s) => s.$id === validator.objectSchemas[type])!.properties!;
    const warrant = fields("TX_WARRANT_ISSUANCE");
    const convertible = fields("TX_CONVERTIBLE_ISSUANCE");
    expect(convertible.vesting_terms_id.type).toBe(
      warrant.vesting_terms_id.type
    );
    expect(convertible.vestings).toMatchObject({
      type: warrant.vestings.type,
      items: warrant.vestings.items,
      minItems: warrant.vestings.minItems,
    });
  });

  it("reports a valid record in a file that does not hold its type", () => {
    const file = sample("Stakeholders", (file) => {
      file.items = [samples.StockClasses.items[0]];
    });
    expect(check(file)).toEqual([
      "/items/0: a valid STOCK_CLASS, which OCF_STAKEHOLDERS_FILE does not accept among its items",
    ]);
  });

  it("reports every error in a record when asked to", () => {
    const file = sample("Stakeholders", (file) => {
      delete file.items[0].name;
      delete file.items[0].stakeholder_type;
    });
    expect(validator.check(file)).toHaveLength(1);
    const all = ocfValidator(schemas, { allErrors: true });
    expect(all.check(file)).toHaveLength(2);
    // More errors than a function call takes arguments.
    for (let i = 0; i < 200_000; i++) file.items[0][`extra_${i}`] = i;
    expect(all.check(file)).toHaveLength(200_002);
  });

  it("checks a record on its own as it checks a file's item", () => {
    const [record] = samples.Stakeholders.items;
    expect(validator.checkObject(record)).toEqual([]);
    // The keyword is the schema's, for a tool that sorts problems by it.
    expect(validator.checkObject({ ...record, name: undefined })).toEqual([
      {
        at: "/name",
        keyword: "required",
        message: "must have required property 'name'",
      },
    ]);
    expect(
      validator.checkObject({ ...record, object_type: "NOT_A_TYPE" })
    ).toEqual([
      {
        at: "/object_type",
        message: '"NOT_A_TYPE" is not an OCF object type',
      },
    ]);
    for (const value of [null, [], "STAKEHOLDER", 7])
      expect(validator.checkObject(value)).toEqual([
        { at: "", message: "must be object" },
      ]);
  });

  it("checks a file as the type a package lists it under", () => {
    const file = sample("Stakeholders");
    expect(validator.check(file, "OCF_STAKEHOLDERS_FILE")).toEqual([]);
    // What it says it is, and everything else wrong with it as that type.
    expect(
      validator
        .check(file, "OCF_STOCK_CLASSES_FILE")
        .slice(0, 2)
        .map(({ at, message }) => `${at}: ${message}`)
    ).toEqual([
      '/file_type: must be equal to constant: "OCF_STOCK_CLASSES_FILE"',
      "/items/0: a valid STAKEHOLDER, which OCF_STOCK_CLASSES_FILE does not accept among its items",
    ]);
    delete file.items[0].name;
    expect(validator.check(file, "OCF_STOCK_CLASSES_FILE")[1]).toEqual({
      at: "/items/0/name",
      keyword: "required",
      message: "must have required property 'name'",
    });
    expect(validator.check(null, "OCF_STAKEHOLDERS_FILE")).toEqual([
      { at: "", message: "an OCF file is a JSON object" },
    ]);
  });

  it("says which schema each object type's records are checked against", () => {
    expect(validator.objectTypes).toContain("STAKEHOLDER");
    expect(validator.objectSchemas.STAKEHOLDER).toBe(
      main_schema_base + "objects/Stakeholder.schema.json"
    );
    // A versioned record is checked against its dispatcher.
    expect(validator.objectSchemas.VESTING_TERMS).toBe(
      main_schema_base + "objects/VestingTerms.schema.json"
    );
    expect(Object.keys(validator.objectSchemas).sort()).toEqual(
      [...validator.objectTypes].sort()
    );
  });

  it("reads each file type's schema in one place", () => {
    const files = fileSchemasOf(schemas);
    expect([...files.keys()].sort()).toEqual(validator.fileTypes.sort());
    expect(files.get("OCF_STAKEHOLDERS_FILE")!.$id).toBe(
      main_schema_base + "files/StakeholdersFile.schema.json"
    );
  });

  it("takes the options a tool gives its own Ajv", () => {
    // An inherited property is not the object's own.
    const inherited = Object.create({ nickname: "Bo" });
    Object.assign(inherited, samples.Stakeholders.items[0]);
    expect(validator.checkObject(inherited)).not.toEqual([]);
    const own = ocfValidator(schemas, { ownProperties: true });
    expect(own.checkObject(inherited)).toEqual([]);
  });

  it("reads Ajv's errors at the value each is about, with the keyword that failed", () => {
    const validate = ocfAjv([]).compile({
      type: "object",
      properties: { name: { type: "string" }, kind: { const: "A" } },
      required: ["name"],
      additionalProperties: false,
    });
    expect(validate({})).toBe(false);
    expect(errorsOf(validate)).toEqual([
      {
        at: "/name",
        keyword: "required",
        message: "must have required property 'name'",
      },
    ]);
    expect(validate({ name: "Bo", kind: "B" })).toBe(false);
    expect(errorsOf(validate, "/items/3")).toEqual([
      {
        at: "/items/3/kind",
        keyword: "const",
        message: 'must be equal to constant: "A"',
      },
    ]);
    expect(validate({ name: "Bo" })).toBe(true);
    expect(errorsOf(validate)).toEqual([]);
  });

  describe("objectTypesWithoutSamples", () => {
    const without = (files: unknown[]) =>
      objectTypesWithoutSamples(schemas, files);

    it("finds a sample for every object type", () => {
      expect(without(Object.values(samples))).toEqual([]);
    });

    it("names the object type whose samples are gone", () => {
      const rest = Object.entries(samples)
        .filter(([name]) => name !== "Valuations")
        .map(([, file]) => file);
      expect(without(rest)).toEqual(["VALUATION"]);
    });

    it("finds the issuer, which the manifest holds outside items", () => {
      const rest = Object.entries(samples)
        .filter(([name]) => name !== "Manifest")
        .map(([, file]) => file);
      expect(without(rest)).toEqual(["ISSUER"]);
    });

    it("needs no sample for the old name a rename wrapper keeps", () => {
      expect(without([])).not.toContain("TX_PLAN_SECURITY_ISSUANCE");
      expect(without([])).toContain("TX_EQUITY_COMPENSATION_ISSUANCE");
    });

    // The related_objects of a document name the types of other objects.
    it("does not count a reference to an object as a sample of it", () => {
      const reference = { object_type: "VALUATION", object_id: "x" };
      const document = {
        object_type: "DOCUMENT",
        related_objects: [reference],
      };
      expect(
        without([{ file_type: "OCF_DOCUMENTS_FILE", items: [document] }])
      ).toContain("VALUATION");
    });
  });
});
