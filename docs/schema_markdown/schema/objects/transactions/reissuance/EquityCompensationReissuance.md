### Object - Equity Compensation Reissuance Transaction

`https://raw.githubusercontent.com/Open-Cap-Table-Coalition/Open-Cap-Format-OCF/main/schema/objects/transactions/reissuance/EquityCompensationReissuance.schema.json`

**Description:** _Replaces the entire grant identified by `security_id`. Record the new terms on the resulting equity compensation issuances. For a price change that keeps the existing grant, use TX_EQUITY_COMPENSATION_REPRICING._

**Data Type:** `OCF Object - TX_EQUITY_COMPENSATION_REISSUANCE`

**Composed From:**

- [schema/primitives/objects/Object](../../../primitives/objects/Object.md)
- [schema/primitives/objects/transactions/Transaction](../../../primitives/objects/transactions/Transaction.md)
- [schema/primitives/objects/transactions/SecurityTransaction](../../../primitives/objects/transactions/SecurityTransaction.md)
- [schema/primitives/objects/transactions/reissuance/Reissuance](../../../primitives/objects/transactions/reissuance/Reissuance.md)
- [schema/primitives/objects/transactions/DistinctResultingSecurities](../../../primitives/objects/transactions/DistinctResultingSecurities.md)

**Properties:**

| Property               | Type                                                                                                                       | Description                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 | Required   |
| ---------------------- | -------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------- |
| id                     | `STRING`                                                                                                                   | Identifier for the object. Not empty or only whitespace.                                                                                                                                                                                                                                                                                                                                                                                                                                                    | `REQUIRED` |
| comments               | [`STRING`]                                                                                                                 | Unstructured text comments related to and stored for the object                                                                                                                                                                                                                                                                                                                                                                                                                                             | -          |
| object_type            | **Constant:** `TX_EQUITY_COMPENSATION_REISSUANCE`</br>_Defined in [schema/enums/ObjectType](../../../enums/ObjectType.md)_ | Object type field                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           | `REQUIRED` |
| date                   | [schema/types/Date](../../../types/Date.md)                                                                                | Date on which the transaction occurred                                                                                                                                                                                                                                                                                                                                                                                                                                                                      | `REQUIRED` |
| security_id            | `STRING`                                                                                                                   | Identifier for the security (stock, plan security, warrant, or convertible) by which it can be referenced by other transaction objects. Note that while this identifier is created with an issuance object, it should be different than the issuance object's `id` field which identifies the issuance transaction object itself. All future transactions on the security (e.g. acceptance, transfer, cancel, etc.) must reference this `security_id` to qualify which security the transaction applies to. | `REQUIRED` |
| reason_text            | `STRING`                                                                                                                   | Reason the security was replaced.                                                                                                                                                                                                                                                                                                                                                                                                                                                                           | -          |
| resulting_security_ids | [`STRING`]</br>_At least 1 item; items are unique_                                                                         | The `security_id` of each new issuance that results from this transaction.                                                                                                                                                                                                                                                                                                                                                                                                                                  | `REQUIRED` |

**Source Code:** [schema/objects/transactions/reissuance/EquityCompensationReissuance](../../../../../../schema/objects/transactions/reissuance/EquityCompensationReissuance.schema.json)

**Examples:**

```json
[
  {
    "object_type": "TX_EQUITY_COMPENSATION_REISSUANCE",
    "id": "replace-option-1",
    "security_id": "option-1",
    "date": "2022-02-01",
    "resulting_security_ids": [
      "option-2"
    ],
    "reason_text": "Lower exercise price and extend the expiration date."
  }
]
```

Copyright © 2026 Open Cap Table Coalition.
