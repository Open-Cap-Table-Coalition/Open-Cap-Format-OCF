### Primitive - Distinct Resulting Securities

`https://raw.githubusercontent.com/Open-Cap-Table-Coalition/Open-Cap-Format-OCF/main/schema/primitives/objects/transactions/DistinctResultingSecurities.schema.json`

**Description** _A nonempty list of distinct security IDs produced by a transaction._

**:warning: Primitives are Abstract and Should Not be Used for Data. They are used to enforce uniformity in OCF data types - specifically "types" and "objects". :warning:**

**Properties:**

| Property               | Type                                               | Description                                                                | Required   |
| ---------------------- | -------------------------------------------------- | -------------------------------------------------------------------------- | ---------- |
| resulting_security_ids | [`STRING`]</br>_At least 1 item; items are unique_ | The `security_id` of each new issuance that results from this transaction. | `REQUIRED` |

**Source Code:** [schema/primitives/objects/transactions/DistinctResultingSecurities](../../../../../../schema/primitives/objects/transactions/DistinctResultingSecurities.schema.json)

Copyright © 2026 Open Cap Table Coalition.
