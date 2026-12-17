### Object - Stock Cancellation Transaction

`https://raw.githubusercontent.com/Open-Cap-Table-Coalition/Open-Cap-Format-OCF/main/schema/objects/transactions/cancellation/StockCancellation.schema.json`

**Description:** _Records the cancellation of a stock security, including the quantity cancelled, effective date, reason for cancellation, and reference to the affected security. Used to reduce or nullify previously issued stock holdings._

**Data Type:** `OCF Object - TX_STOCK_CANCELLATION`

**Composed From:**

- [schema/primitives/objects/Object](../../../primitives/objects/Object.md)
- [schema/primitives/objects/transactions/Transaction](../../../primitives/objects/transactions/Transaction.md)
- [schema/primitives/objects/transactions/SecurityTransaction](../../../primitives/objects/transactions/SecurityTransaction.md)
- [schema/primitives/objects/transactions/cancellation/Cancellation](../../../primitives/objects/transactions/cancellation/Cancellation.md)

**Properties:**

| Property            | Type                                                                                                                                                                                                                                                                                                                                                                                                                | Description                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 | Required   |
| ------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------- |
| id                  | `STRING`                                                                                                                                                                                                                                                                                                                                                                                                            | Identifier for the object. Not empty or only whitespace.                                                                                                                                                                                                                                                                                                                                                                                                                                                    | `REQUIRED` |
| comments            | [`STRING`]                                                                                                                                                                                                                                                                                                                                                                                                          | Unstructured text comments related to and stored for the object                                                                                                                                                                                                                                                                                                                                                                                                                                             | -          |
| object_type         | **Constant:** `TX_STOCK_CANCELLATION`</br>_Defined in [schema/enums/ObjectType](../../../enums/ObjectType.md)_                                                                                                                                                                                                                                                                                                      | Object type field                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           | `REQUIRED` |
| date                | [schema/types/Date](../../../types/Date.md)                                                                                                                                                                                                                                                                                                                                                                         | Date on which the transaction occurred                                                                                                                                                                                                                                                                                                                                                                                                                                                                      | `REQUIRED` |
| security_id         | `STRING`                                                                                                                                                                                                                                                                                                                                                                                                            | Identifier for the security (stock, plan security, warrant, or convertible) by which it can be referenced by other transaction objects. Note that while this identifier is created with an issuance object, it should be different than the issuance object's `id` field which identifies the issuance transaction object itself. All future transactions on the security (e.g. acceptance, transfer, cancel, etc.) must reference this `security_id` to qualify which security the transaction applies to. | `REQUIRED` |
| balance_security_id | `STRING`                                                                                                                                                                                                                                                                                                                                                                                                            | Identifier for the security that holds the remainder balance (for partial cancellations). Omit when nothing remains; when supplied, it must not be empty or only whitespace.                                                                                                                                                                                                                                                                                                                                | -          |
| reason_text         | `STRING`                                                                                                                                                                                                                                                                                                                                                                                                            | Reason for the cancellation                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 | `REQUIRED` |
| quantity            | [schema/types/Numeric](../../../types/Numeric.md)                                                                                                                                                                                                                                                                                                                                                                   | Quantity of non-monetary security units cancelled                                                                                                                                                                                                                                                                                                                                                                                                                                                           | `REQUIRED` |
| cancellation_type   | `Enum - Cancellation Type`</br></br>_Description:_ Enumeration of cancellation types. `FORFEITURE` is the loss of unvested securities because their vesting conditions can no longer be met, such as when the holder's service ends. `OTHER` is any other cancellation, including the loss of vested options when the holder is terminated for cause.</br></br>**ONE OF:** </br>&bull; FORFEITURE </br>&bull; OTHER | Whether the cancellation is a forfeiture. Omit when the type is not known. This does not say whether shares return to a stock plan pool.                                                                                                                                                                                                                                                                                                                                                                    | -          |

**Source Code:** [schema/objects/transactions/cancellation/StockCancellation](../../../../../../schema/objects/transactions/cancellation/StockCancellation.schema.json)

**Examples:**

```json
[
  {
    "object_type": "TX_STOCK_CANCELLATION",
    "id": "test-stock-cancellation-minimal",
    "security_id": "test-security-id",
    "date": "2022-02-01",
    "reason_text": "Cancel the securities",
    "quantity": "37"
  },
  {
    "object_type": "TX_STOCK_CANCELLATION",
    "id": "test-stock-cancellation-full-fields",
    "cancellation_type": "FORFEITURE",
    "security_id": "test-security-id",
    "date": "2022-02-01",
    "reason_text": "Cancel the securities",
    "quantity": "37",
    "comments": [
      "Here is a comment",
      "Here is another comment"
    ],
    "balance_security_id": "test-balance-security-id"
  }
]
```

Copyright © 2026 Open Cap Table Coalition.
