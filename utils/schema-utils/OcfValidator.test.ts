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

  describe("the manifest's extension fields", () => {
    const md5 = "0".repeat(32);
    // The problems in the sample manifest with `fields` added.
    const manifest = (fields: object) =>
      check(sample("Manifest", (file) => Object.assign(file, fields)));
    // The problems in the sample manifest with `entry` alone in `field`.
    const listing = (field: string, entry: object) =>
      manifest({ [field]: [entry] });

    it("accepts declared profiles and vendor extensions, with their files", () => {
      expect(
        manifest({
          profiles: [{ id: "ocf.example", version: "1.0.0" }],
          profile_files: [{ filepath: "profiles/ocf.example/a.json", md5 }],
          vendor_extensions: [
            { id: "com.example.notes", version: "2.1.0-beta+1" },
          ],
          vendor_extension_files: [
            { filepath: "vendor/com.example.notes/a.json", md5 },
          ],
        })
      ).toEqual([]);
      expect(manifest({ profiles: [], profile_files: [] })).toEqual([]);
    });

    it("reports a declaration that lacks an id or a version, or adds a field", () => {
      expect(listing("profiles", { id: "ocf.example" })).toEqual([
        "/profiles/0/version: must have required property 'version'",
      ]);
      expect(listing("vendor_extensions", { version: "1.0.0" })).toEqual([
        "/vendor_extensions/0/id: must have required property 'id'",
      ]);
      const extra = { id: "ocf.example", version: "1.0.0", x: 1 };
      expect(listing("profiles", extra)).toEqual([
        "/profiles/0/x: must NOT have additional properties",
      ]);
    });

    it.each([
      ["profiles", ""],
      ["profiles", "x.y"],
      ["profiles", "ocf.../x"],
      ["vendor_extensions", "com.example"],
      // Each list takes the ids of its own namespace only.
      ["profiles", "com.example.notes"],
      ["vendor_extensions", "ocf.example"],
    ])("reports an id in %s that is not an extension id: %j", (field, id) => {
      expect(listing(field, { id, version: "1.0.0" })).toEqual([
        expect.stringMatching(`^/${field}/0/id: must match pattern`),
      ]);
    });

    // Semantic Versioning 2.0.0 allows no leading zero in a number and no
    // empty identifier.
    it.each(["1.0", "01.2.3", "1.0.0-01", "1.0.0-alpha..1", "1.0.0+."])(
      "reports a version that is not semver: %j",
      (version) => {
        expect(listing("profiles", { id: "ocf.example", version })).toEqual([
          expect.stringMatching("^/profiles/0/version: must match pattern"),
        ]);
      }
    );

    it.each(["0.0.0", "10.20.30", "1.0.0-0.3.7", "1.0.0-x-y.1", "1.0.0+001"])(
      "accepts semver version %j",
      (version) => {
        expect(
          listing("vendor_extensions", { id: "com.a.b", version })
        ).toEqual([]);
      }
    );

    it("reports a listed file without its checksum", () => {
      const file = { filepath: "vendor/com.example.notes/a.json" };
      expect(listing("vendor_extension_files", file)).toEqual([
        "/vendor_extension_files/0/md5: must have required property 'md5'",
      ]);
    });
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
