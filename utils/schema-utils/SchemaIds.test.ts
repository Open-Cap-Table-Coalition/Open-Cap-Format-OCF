import { describe, expect, it } from "@jest/globals";

import { release_url } from "./Constants.js";
import { main_schema_base } from "./RefRebase.js";
import {
  aggregateUnionsOf,
  schemaBasename,
  schemaFolder,
  schemaPath,
} from "./SchemaIds.js";

const path =
  "objects/transactions/issuance/versions/StockIssuance.v2.schema.json";

describe("reading a schema's place from its $id", () => {
  it.each([
    ["on main", main_schema_base + path],
    ["on another branch", main_schema_base.replace("/main/", "/a/b/") + path],
    ["in a release", `${release_url}/1.2.0/${path}`],
    ["in a pre-release", `${release_url}/1.3.0-beta.1/${path}`],
    ["on another host", `https://example.test/ocf/v/1.2.0/${path}`],
  ])("reads the path, the folder and the name %s", (_, id) => {
    expect(schemaPath(id)).toBe(path);
    expect(schemaFolder(id)).toBe("objects");
    expect(schemaBasename(id)).toBe("StockIssuance.v2");
  });

  it("keeps a folder named schema or v in the path", () => {
    expect(schemaPath(`${release_url}/1.2.0/types/schema/A.schema.json`)).toBe(
      "types/schema/A.schema.json"
    );
    expect(
      schemaPath(main_schema_base.replace("/main/", "/v/next/") + path)
    ).toBe(path);
  });

  it("returns an $id of neither form whole", () => {
    expect(schemaPath("test://enums/A.schema.json")).toBe(
      "test://enums/A.schema.json"
    );
    expect(schemaFolder("types/A.schema.json")).toBe("types");
    expect(schemaBasename("A")).toBe("A");
  });
});

describe("the Any… unions a schema's folder puts it in", () => {
  it.each([
    ["objects/Issuer", ["AnyObject"]],
    [
      "objects/transactions/vesting/VestingEvent",
      ["AnyObject", "AnyTransaction"],
    ],
    ["files/StakeholdersFile", ["AnyFile"]],
    ["primitives/objects/Object", []],
    ["types/Monetary", []],
  ])("%s", (path, unions) => {
    expect(aggregateUnionsOf(`${main_schema_base}${path}.schema.json`)).toEqual(
      unions
    );
  });
});
