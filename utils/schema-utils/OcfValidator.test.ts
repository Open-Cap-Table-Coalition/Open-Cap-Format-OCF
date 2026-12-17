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

  it.each([
    ["CE_STOCK_CLASS", "stock_class_id", "name", "votes_per_share"],
    ["CE_STOCK_PLAN", "stock_plan_id", "plan_name", "initial_shares_reserved"],
  ])(
    "checks required fields and numeric values on %s",
    (type, target, name, field) => {
      const event = sample("Transactions").items.find(
        (item) => item.object_type === type
      )!;
      const checkEvent = (changes: Record<string, unknown>) =>
        validator.checkObject({ ...event, ...changes });
      for (const key of ["id", "date", target, name, field])
        expect(checkEvent({ [key]: undefined })).toContainEqual(
          expect.objectContaining({ at: "/" + key, keyword: "required" })
        );
      expect(checkEvent({ [name]: "", [field]: "0.5" })).toEqual([]);
      expect(checkEvent({ [field]: "abc" })).toContainEqual(
        expect.objectContaining({ at: "/" + field, keyword: "pattern" })
      );
    }
  );

  it("requires exactly one stock class reference format on plan changes", () => {
    const event = sample("Transactions").items.find(
      (item) => item.object_type === "CE_STOCK_PLAN"
    )!;
    const { stock_class_ids, ...rest } = event;
    const stock_class_id = stock_class_ids[0];
    expect(validator.checkObject({ ...rest, stock_class_id })).toEqual([]);
    for (const invalid of [rest, { ...event, stock_class_id }])
      expect(validator.checkObject(invalid)).toContainEqual(
        expect.objectContaining({ keyword: "oneOf" })
      );
  });

  it("reports a file type no schema declares, where no file was checked before", () => {
    expect(check({ file_type: "OCF_BOGUS_FILE", stuff: [] })).toEqual([
      expect.stringMatching(
        /^\/file_type: "OCF_BOGUS_FILE" is not an OCF file type: .*OCF_MANIFEST_FILE/
      ),
    ]);
    expect(check([])).toEqual([": an OCF file is a JSON object"]);
  });

  // A value that is not a string can be any size or depth, so it is not shown.
  it("requires distinct replacement grants on an equity compensation reissuance", () => {
    const file = sample("Transactions");
    const change = file.items.find(
      (item) => item.object_type === "TX_EQUITY_COMPENSATION_REISSUANCE"
    )!;
    file.items = [change];
    change.resulting_security_ids = ["first", "second"];
    expect(check(file)).toEqual([]);
    for (const ids of [[], ["first", "first"], [1]]) {
      change.resulting_security_ids = ids;
      expect(check(file)[0]).toMatch(/^\/items\/0\/resulting_security_ids/);
    }
    delete change.resulting_security_ids;
    expect(check(file)).toEqual([
      "/items/0/resulting_security_ids: must have required property 'resulting_security_ids'",
    ]);
  });

  it("keeps the stock split reference on stock reissuances", () => {
    const file = sample("Transactions");
    const stock = file.items.find(
      (item) => item.object_type === "TX_STOCK_REISSUANCE"
    )!;
    file.items = [stock];
    stock.split_transaction_id = "split";
    expect(check(file)).toEqual([]);
    stock.object_type = "TX_EQUITY_COMPENSATION_REISSUANCE";
    expect(check(file)).toEqual([
      "/items/0/split_transaction_id: must NOT have additional properties",
    ]);
  });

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

  it.each([
    { vesting_terms_id: "terms" },
    { vesting_template_id: "template", vesting_start_date: "2021-03-01" },
  ])("accepts per-installment option allocations with %j", (terms) => {
    const file = sample("Transactions");
    const grant = file.items.find((item) => item.security_id === "option-3")!;
    const [first, second] = grant.vestings;
    file.items = [{ ...grant, ...terms }];
    expect(check(file)).toEqual([]);

    // One installment can be unreported even when another is entirely NSO.
    file.items[0].early_exercisable = false;
    file.items[0].vestings = [
      { date: first.date, amount: first.amount },
      {
        date: second.date,
        amount: second.amount,
        iso_quantity: "0",
        nso_quantity: second.amount,
      },
    ];
    expect(check(file)).toEqual([]);
  });

  it("requires both option quantities and checks the first exercisable year", () => {
    const grant = sample("Transactions").items.find(
      (item) => item.security_id === "option-3"
    )!;
    const [first, second] = grant.vestings;
    const checkSecond = (entry: Record<string, unknown>) =>
      validator.checkObject({
        ...grant,
        vestings: [first, entry],
      });
    for (const key of ["iso_quantity", "nso_quantity"]) {
      const at = "/vestings/1/" + key;
      const incomplete = { ...second };
      delete incomplete[key];
      expect(checkSecond(incomplete)).toContainEqual(
        expect.objectContaining({ at, keyword: "required" })
      );
      expect(checkSecond({ ...second, [key]: "many" })).toContainEqual(
        expect.objectContaining({ at, keyword: "pattern" })
      );
      expect(checkSecond({ ...second, [key]: 100 })).toContainEqual(
        expect.objectContaining({ at, keyword: "type" })
      );
    }
    for (const year of [0, 2021.5, "2021"])
      expect(
        checkSecond({ ...second, first_exercisable_year: year })
      ).toContainEqual(
        expect.objectContaining({ at: "/vestings/1/first_exercisable_year" })
      );
    const { date, amount, first_exercisable_year } = second;
    expect(
      checkSecond({ date, amount, first_exercisable_year })
    ).toContainEqual(
      expect.objectContaining({ at: "/vestings/1", keyword: "oneOf" })
    );
  });

  it.each(["TX_STOCK_ISSUANCE", "TX_WARRANT_ISSUANCE"])(
    "keeps ISO/NSO quantities off %s vestings",
    (type) => {
      const file = sample("Transactions");
      const issuance = file.items.find((item) => item.object_type === type)!;
      const entry = { date: "2027-01-01", amount: "100" };
      issuance.vestings = [entry];
      expect(validator.checkObject(issuance)).toEqual([]);
      issuance.vestings = [
        { ...entry, iso_quantity: "100", nso_quantity: "0" },
      ];
      expect(validator.checkObject(issuance)).toContainEqual(
        expect.objectContaining({
          at: "/vestings/0/iso_quantity",
          keyword: "additionalProperties",
        })
      );
    }
  );

  it("reports an object type no schema declares", () => {
    expect(
      check(
        sample("Stakeholders", (file) => {
          file.items[1].object_type = "NOT_A_TYPE";
        })
      )
    ).toEqual(['/items/1/object_type: "NOT_A_TYPE" is not an OCF object type']);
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
