### Primitive - Security Release Transaction

`https://raw.githubusercontent.com/Open-Cap-Table-Coalition/Open-Cap-Format-OCF/main/schema/primitives/objects/transactions/release/Release.schema.json`

**Description** _Abstract object describing fields common to all release transaction objects_

**:warning: Primitives are Abstract and Should Not be Used for Data. They are used to enforce uniformity in OCF data types - specifically "types" and "objects". :warning:**

**Properties:**

| Property               | Type                                                   | Description                                                                                                                                             | Required   |
| ---------------------- | ------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------- |
| settlement_date        | [schema/types/Date](../../../../types/Date.md)         | Date the released shares are delivered to the holder. This is often the same day as `date`, when the release was triggered, but can be later.           | `REQUIRED` |
| release_price          | [schema/types/Monetary](../../../../types/Monetary.md) | The release price used to determine the value of the security at the time of release                                                                    | `REQUIRED` |
| quantity               | [schema/types/Numeric](../../../../types/Numeric.md)   | Number of units of the grant settled by this release, before any shares are withheld. This is the amount removed from the grant.                        | `REQUIRED` |
| consideration_text     | `STRING`                                               | Unstructured text description of consideration provided in exchange for security release                                                                | -          |
| resulting_security_ids | [`STRING`]                                             | Identifiers of the stock issued to the holder on settlement. The stock can total fewer shares than `quantity`, and an empty list means none was issued. | `REQUIRED` |

**Source Code:** [schema/primitives/objects/transactions/release/Release](../../../../../../../schema/primitives/objects/transactions/release/Release.schema.json)

Copyright © 2026 Open Cap Table Coalition.
