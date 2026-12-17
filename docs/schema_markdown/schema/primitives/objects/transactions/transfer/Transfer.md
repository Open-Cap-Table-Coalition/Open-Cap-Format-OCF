### Primitive - Security Transfer Transaction

`https://raw.githubusercontent.com/Open-Cap-Table-Coalition/Open-Cap-Format-OCF/main/schema/primitives/objects/transactions/transfer/Transfer.schema.json`

**Description** _Abstract object describing a security transfer or secondary sale transaction_

**:warning: Primitives are Abstract and Should Not be Used for Data. They are used to enforce uniformity in OCF data types - specifically "types" and "objects". :warning:**

**Properties:**

| Property               | Type                                               | Description                                                                                                                                                              | Required   |
| ---------------------- | -------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------- |
| resulting_security_ids | [`STRING`]</br>_At least 1 item; items are unique_ | The `security_id` of each new issuance that results from this transaction.                                                                                               | `REQUIRED` |
| consideration_text     | `STRING`                                           | Unstructured text description of consideration provided in exchange for security transfer                                                                                | -          |
| balance_security_id    | `STRING`                                           | Identifier for the security that holds the remainder balance (for partial transfers). Omit when nothing remains; when supplied, it must not be empty or only whitespace. | -          |

**Source Code:** [schema/primitives/objects/transactions/transfer/Transfer](../../../../../../../schema/primitives/objects/transactions/transfer/Transfer.schema.json)

Copyright © 2026 Open Cap Table Coalition.
