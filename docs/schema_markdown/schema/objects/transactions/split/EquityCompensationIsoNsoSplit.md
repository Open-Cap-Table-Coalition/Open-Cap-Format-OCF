### Object - Equity Compensation ISO/NSO Split Transaction

`https://raw.githubusercontent.com/Open-Cap-Table-Coalition/Open-Cap-Format-OCF/main/schema/objects/transactions/split/EquityCompensationIsoNsoSplit.schema.json`

**Description:** _Records the calculated split of an option grant as of `date`. For the same `security_id` and `first_exercisable_year`, a later split replaces the earlier quantities. The grant remains outstanding._

**Data Type:** `OCF Object - TX_EQUITY_COMPENSATION_ISO_NSO_SPLIT`

**Composed From:**

- [schema/primitives/objects/Object](../../../primitives/objects/Object.md)
- [schema/primitives/objects/transactions/Transaction](../../../primitives/objects/transactions/Transaction.md)
- [schema/primitives/objects/transactions/SecurityTransaction](../../../primitives/objects/transactions/SecurityTransaction.md)

**Properties:**

| Property               | Type                                                                                                                          | Description                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 | Required   |
| ---------------------- | ----------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------- |
| id                     | `STRING`                                                                                                                      | Identifier for the object. Not empty or only whitespace.                                                                                                                                                                                                                                                                                                                                                                                                                                                    | `REQUIRED` |
| comments               | [`STRING`]                                                                                                                    | Unstructured text comments related to and stored for the object                                                                                                                                                                                                                                                                                                                                                                                                                                             | -          |
| object_type            | **Constant:** `TX_EQUITY_COMPENSATION_ISO_NSO_SPLIT`</br>_Defined in [schema/enums/ObjectType](../../../enums/ObjectType.md)_ | Object type field                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           | `REQUIRED` |
| date                   | [schema/types/Date](../../../types/Date.md)                                                                                   | Date on which the transaction occurred                                                                                                                                                                                                                                                                                                                                                                                                                                                                      | `REQUIRED` |
| security_id            | `STRING`                                                                                                                      | Identifier for the security (stock, plan security, warrant, or convertible) by which it can be referenced by other transaction objects. Note that while this identifier is created with an issuance object, it should be different than the issuance object's `id` field which identifies the issuance transaction object itself. All future transactions on the security (e.g. acceptance, transfer, cancel, etc.) must reference this `security_id` to qualify which security the transaction applies to. | `REQUIRED` |
| first_exercisable_year | `INTEGER`</br>_Minimum: 1_                                                                                                    | Calendar year in which these shares first become exercisable, including shares exercisable before vesting.                                                                                                                                                                                                                                                                                                                                                                                                  | `REQUIRED` |
| iso_quantity           | [schema/types/Numeric](../../../types/Numeric.md)                                                                             | Number of shares treated as incentive stock options (ISOs) for this year.                                                                                                                                                                                                                                                                                                                                                                                                                                   | `REQUIRED` |
| nso_quantity           | [schema/types/Numeric](../../../types/Numeric.md)                                                                             | Number of shares treated as nonqualified stock options (NSOs) for this year.                                                                                                                                                                                                                                                                                                                                                                                                                                | `REQUIRED` |

**Source Code:** [schema/objects/transactions/split/EquityCompensationIsoNsoSplit](../../../../../../schema/objects/transactions/split/EquityCompensationIsoNsoSplit.schema.json)

**Examples:**

```json
[
  {
    "object_type": "TX_EQUITY_COMPENSATION_ISO_NSO_SPLIT",
    "id": "option-2-at-grant",
    "security_id": "option-2",
    "date": "2022-02-01",
    "first_exercisable_year": 2022,
    "iso_quantity": "4000",
    "nso_quantity": "2000"
  },
  {
    "object_type": "TX_EQUITY_COMPENSATION_ISO_NSO_SPLIT",
    "id": "option-2-after-repricing",
    "security_id": "option-2",
    "date": "2022-03-01",
    "first_exercisable_year": 2022,
    "iso_quantity": "5000",
    "nso_quantity": "1000"
  }
]
```

Copyright © 2026 Open Cap Table Coalition.
