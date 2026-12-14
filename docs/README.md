# Open Cap Table Format (OCF)

![](./images/ocf_mark.png)

**An open data standard for company capitalization: who owns what, on what terms, and how it got
that way.** OCF is a set of JSON Schemas that lets cap table platforms, law firms and investors
exchange cap tables without keying them in again.

[Documentation](https://open-cap-table-coalition.github.io/Open-Cap-Format-OCF/) ·
[Quickstart](#quickstart) ·
[Schemas](https://github.com/Open-Cap-Table-Coalition/Open-Cap-Format-OCF/tree/main/schema) ·
[Releases](https://github.com/Open-Cap-Table-Coalition/Open-Cap-Format-OCF/releases) ·
[Coalition website](https://www.opencaptablecoalition.com/) ·
[Blog](https://medium.com/@opencaptable)

OCF is developed in the open by the
[Open Cap Table Coalition](https://www.opencaptablecoalition.com/), a non-profit trade organization
of more than 35 law firms, equity management providers and other startup ecosystem members working
to make cap table data interoperable, transparent and portable.

## Highlights

-   **History, not just a snapshot.** A security starts with an issuance. Transfers, exercises,
    conversions and cancellations are added as new records, so you can trace how the cap table got
    to where it is.
-   **The instruments startups use.** Stock, options, RSUs, SARs, warrants, SAFEs and convertible
    notes, along with stock plans, valuations and financings.
-   **Complex terms as data.** Vesting is a graph of time-based and event-based conditions. A
    conversion states what a security converts into, what triggers it and how the amount is
    calculated.
-   **Plain JSON.** The schemas are JSON Schema Draft 7, so any language can read and validate OCF.
-   **Tools included.** An offline command line tool, and types for TypeScript and Python.

## The data model

An OCF package is a manifest plus the files it lists, and can be zipped into one `*.ocf.zip` file.
An API can carry the same objects.

```mermaid
flowchart TD
    M["Manifest.ocf.json<br/>the issuer, an as-of date and a list of files"]
    M --> records
    subgraph records[" "]
        direction LR
        T["Transactions: what happened<br/>issuances, transfers, exercises, ..."]
        O["Objects: what exists<br/>stakeholders, stock classes, plans, ..."]
        T -- "refer to by id" --> O
    end
```

For example, this transaction says that stakeholder `person-1` was issued 1,000 shares of the stock
class `common`:

```json
{
    "object_type": "TX_STOCK_ISSUANCE",
    "id": "issuance-1",
    "date": "2020-01-02",
    "security_id": "cs-1",
    "custom_id": "CS-1",
    "stakeholder_id": "person-1",
    "stock_class_id": "common",
    "share_price": { "amount": "0.0001", "currency": "USD" },
    "quantity": "1000",
    "stock_legend_ids": [],
    "security_law_exemptions": []
}
```

`security_id` names this holding from here on: a later transfer or cancellation refers to it.
Numbers are written as strings, so that no precision is lost.

## Quickstart

With Node.js 22 or later, build a one-holder cap table, export it and validate it. The CLI includes
the OCF 1.2.0 schemas and works offline.

```sh
npm install --global @open-captable/cli
mkdir ocf-demo && cd ocf-demo

# The company
echo '{"id":"issuer-1","legal_name":"Example Inc.","formation_date":"2020-01-01","country_of_formation":"US"}' \
  | ocf object ISSUER > issuer.json

# A stakeholder, a stock class, and 1,000 shares issued to that stakeholder
echo '{"id":"person-1","name":{"legal_name":"Alex Lee"},"stakeholder_type":"INDIVIDUAL"}' \
  | ocf object STAKEHOLDER >> records.jsonl
echo '{
  "id": "common", "name": "Common Stock", "class_type": "COMMON", "default_id_prefix": "CS-",
  "initial_shares_authorized": "10000000", "votes_per_share": "1", "seniority": "1"
}' | ocf object STOCK_CLASS >> records.jsonl
echo '{
  "id": "issuance-1", "date": "2020-01-02", "security_id": "cs-1", "custom_id": "CS-1",
  "stakeholder_id": "person-1", "stock_class_id": "common",
  "share_price": { "amount": "0.0001", "currency": "USD" }, "quantity": "1000",
  "stock_legend_ids": [], "security_law_exemptions": []
}' | ocf object TX_STOCK_ISSUANCE >> records.jsonl

ocf export records.jsonl --issuer issuer.json --as-of 2025-12-31 --out ./export
ocf validate ./export
```

`./export` now holds `Manifest.ocf.json` and one file each for stakeholders, stock classes and
transactions. `ocf describe TYPE` shows the fields of any type, for example
`ocf describe TX_STOCK_ISSUANCE`. See the
[CLI reference](https://github.com/Open-Cap-Table-Coalition/Open-Cap-Format-OCF/tree/main/packages/cli)
for other commands and schema versions.

**What validation checks:** each record against its schema, and each file against its checksum. It
does not check that an ID a record refers to exists, so an issuance to a stakeholder who is not in
the package still passes. [OCF-Tools](https://github.com/Open-Cap-Table-Coalition/OCF-Tools) checks
rules like that.

## Use OCF in your code

Both packages are generated from the schemas, and their version is the OCF release they describe.
They check shapes as you write code; validate the data itself against the schemas.

**TypeScript**
([`@open-captable/ocf-types`](https://www.npmjs.com/package/@open-captable/ocf-types))

```sh
npm install --save-dev @open-captable/ocf-types
```

```ts
import type { OCFStakeholder } from "@open-captable/ocf-types";

const legalName = (holder: OCFStakeholder): string => holder.name.legal_name;
```

**Python** 3.10 or later ([`ocf-types`](https://pypi.org/project/ocf-types/))

```sh
pip install ocf-types
```

```python
import ocf_types as ocf


def legal_name(holder: ocf.Stakeholder) -> str:
    return holder["name"]["legal_name"]
```

**Other languages:** use the JSON Schemas in
[`/schema`](https://github.com/Open-Cap-Table-Coalition/Open-Cap-Format-OCF/tree/main/schema).
Released schemas are also served by URL, for example
`https://schema.opencaptablecoalition.com/v/1.2.0/files/OCFManifestFile.schema.json`.

## Learn more

| I want to               | Read                                                                                                                                                                                                                                                                            |
| ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| understand the design   | [Architecture](explainers/Architecture.md)                                                                                                                                                                                                                                      |
| follow an example       | [Issue stock](tutorials/quickstart/Issuance.md), [grant options](tutorials/options/Options.md), [transfer shares](tutorials/transfers/Transfers.md)                                                                                                                             |
| look up a field         | [Manifest](schema_markdown/schema/files/OCFManifestFile.md), [Stakeholder](schema_markdown/schema/objects/Stakeholder.md), [Stock class](schema_markdown/schema/objects/StockClass.md), [Stock issuance](schema_markdown/schema/objects/transactions/issuance/StockIssuance.md) |
| model vesting           | [Vesting terms](explainers/VestingTerms.md)                                                                                                                                                                                                                                     |
| work out who holds what | [Traversing transactions](explainers/TraversingTransactions.md)                                                                                                                                                                                                                 |
| rely on a version       | [Schema versioning](development/versioning.md)                                                                                                                                                                                                                                  |
| change the schema       | [Contributing](CONTRIBUTING.md), [Design patterns](explainers/DesignPatterns.md), [Developer information](explainers/DeveloperInfo.md)                                                                                                                                          |

The documentation site opens on the latest release. The version selector in its header switches to
an earlier release or to `main`.

## Companion projects

From the Coalition:

-   [OCF-Tools](https://github.com/Open-Cap-Table-Coalition/OCF-Tools): checks a package against
    rules the schemas cannot express.
-   [OCX](https://github.com/Open-Cap-Table-Coalition/ocx): converts OCF files into a standardized
    Excel workbook.
-   [OCF Extensions](https://github.com/Open-Cap-Table-Coalition/OCF-Extensions-DRAFT) (draft): a
    proposed registry for optional data outside the core schema.

From the community:

-   [Transfer Agent Protocol](https://github.com/transfer-agent-protocol/tap-cap-table): an onchain
    and offchain cap table based on OCF.
-   [PyOCF](https://github.com/Shoobx/pyocf): a Python library to read and create OCF files.
-   [CE2OCF](https://github.com/gunderson-dettmer/CE2OCF): exports Contract Express data to OCF.

See [more projects](PROJECTS.md), or open a pull request to add yours.

## Get involved

-   **Report a problem or propose a change:**
    [open an issue](https://github.com/Open-Cap-Table-Coalition/Open-Cap-Format-OCF/issues/new/choose).
-   **Ask a question:**
    [GitHub Discussions](https://github.com/Open-Cap-Table-Coalition/Open-Cap-Format-OCF/discussions).
-   **Contribute:** start with the [contributing guide](CONTRIBUTING.md). Pull requests need a
    signed Contributor License Agreement.
-   **Join the Coalition:** email
    [join@opencaptablecoalition.com](mailto:join@opencaptablecoalition.com).
-   **Background:**
    [Launching the First Open Cap Table Format](https://medium.com/@opencaptable/launching-the-first-open-cap-table-format-c8d348c39796).

## License

The schemas and documentation are under the
[OCF Schema and Documentation License](https://github.com/Open-Cap-Table-Coalition/Open-Cap-Format-OCF/blob/main/LICENSE.md):
you may copy and implement them without fee, with the copyright notice the license requires, but you
may not publish a derivative work as a technical specification. Code, including sample files, is
under the [Apache License 2.0](https://www.apache.org/licenses/LICENSE-2.0).

Maintainers: see the [release guide](development/releases.md).
