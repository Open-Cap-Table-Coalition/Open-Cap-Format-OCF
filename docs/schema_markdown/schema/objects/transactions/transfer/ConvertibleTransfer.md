### Object - Convertible Transfer Transaction

`https://raw.githubusercontent.com/Open-Cap-Table-Coalition/Open-Cap-Format-OCF/main/schema/objects/transactions/transfer/ConvertibleTransfer.schema.json`

**Description:** _Transfers all or part of a convertible security. Specify exactly one of `amount` or `portion_transferred`. For a partial transfer, identify the retained security in `balance_security_id`._

**Data Type:** `OCF Object - TX_CONVERTIBLE_TRANSFER`

**Composed From:**

- [schema/primitives/objects/Object](../../../primitives/objects/Object.md)
- [schema/primitives/objects/transactions/Transaction](../../../primitives/objects/transactions/Transaction.md)
- [schema/primitives/objects/transactions/SecurityTransaction](../../../primitives/objects/transactions/SecurityTransaction.md)
- [schema/primitives/objects/transactions/transfer/Transfer](../../../primitives/objects/transactions/transfer/Transfer.md)

**Properties:**

| Property               | Type                                                                                                             | Description                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 | Required   |
| ---------------------- | ---------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------- |
| id                     | `STRING`                                                                                                         | Identifier for the object. Not empty or only whitespace.                                                                                                                                                                                                                                                                                                                                                                                                                                                    | `REQUIRED` |
| comments               | [`STRING`]                                                                                                       | Unstructured text comments related to and stored for the object                                                                                                                                                                                                                                                                                                                                                                                                                                             | -          |
| object_type            | **Constant:** `TX_CONVERTIBLE_TRANSFER`</br>_Defined in [schema/enums/ObjectType](../../../enums/ObjectType.md)_ | Object type field                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           | `REQUIRED` |
| date                   | [schema/types/Date](../../../types/Date.md)                                                                      | Date on which the transaction occurred                                                                                                                                                                                                                                                                                                                                                                                                                                                                      | `REQUIRED` |
| security_id            | `STRING`                                                                                                         | Identifier for the security (stock, plan security, warrant, or convertible) by which it can be referenced by other transaction objects. Note that while this identifier is created with an issuance object, it should be different than the issuance object's `id` field which identifies the issuance transaction object itself. All future transactions on the security (e.g. acceptance, transfer, cancel, etc.) must reference this `security_id` to qualify which security the transaction applies to. | `REQUIRED` |
| resulting_security_ids | [`STRING`]</br>_At least 1 item; items are unique_                                                               | The `security_id` of each new issuance that results from this transaction.                                                                                                                                                                                                                                                                                                                                                                                                                                  | `REQUIRED` |
| consideration_text     | `STRING`                                                                                                         | Unstructured text description of consideration provided in exchange for security transfer                                                                                                                                                                                                                                                                                                                                                                                                                   | -          |
| balance_security_id    | `STRING`                                                                                                         | Identifier for the security that holds the remainder balance (for partial transfers). Omit when nothing remains; when supplied, it must not be empty or only whitespace.                                                                                                                                                                                                                                                                                                                                    | -          |
| amount                 | [schema/types/Monetary](../../../types/Monetary.md)                                                              | Contractual monetary amount transferred, expressed in the currency of the convertible's investment amount. Record any price paid by the transferee in `consideration_text`.                                                                                                                                                                                                                                                                                                                                 | -          |
| portion_transferred    | [schema/types/Ratio](../../../types/Ratio.md)                                                                    | Total fraction of the conversion entitlement under `security_id` immediately before transfer that passes to all recipients combined. Use this field for an entitlement with no monetary amount. Both terms must be positive and the numerator must not exceed the denominator. Use 1/1 for full transfer.                                                                                                                                                                                                   | -          |

**Rules:**

- Exactly one of:
    - `amount` is present
    - `portion_transferred` is present

**Source Code:** [schema/objects/transactions/transfer/ConvertibleTransfer](../../../../../../schema/objects/transactions/transfer/ConvertibleTransfer.schema.json)

**Examples:**

```json
[
  {
    "object_type": "TX_CONVERTIBLE_TRANSFER",
    "id": "test-fixed-share-transfer",
    "security_id": "fixed-share-right",
    "date": "2022-03-18",
    "portion_transferred": {
      "numerator": "1",
      "denominator": "4"
    },
    "resulting_security_ids": [
      "fixed-share-transferred"
    ],
    "balance_security_id": "fixed-share-balance"
  },
  {
    "object_type": "TX_CONVERTIBLE_TRANSFER",
    "id": "test-convertible-transfer-minimal",
    "security_id": "test-security-id",
    "date": "2018-06-07",
    "resulting_security_ids": [
      "new-security-1",
      "..."
    ],
    "amount": {
      "amount": "-867.53",
      "currency": "USD"
    }
  },
  {
    "object_type": "TX_CONVERTIBLE_TRANSFER",
    "id": "test-convertible-transfer-all-fields",
    "security_id": "test-security-id",
    "date": "2018-06-07",
    "resulting_security_ids": [
      "new-security-1",
      "..."
    ],
    "amount": {
      "amount": "-867.53",
      "currency": "USD"
    },
    "consideration_text": "3.50 USD",
    "balance_security_id": "test-security-id-2",
    "comments": [
      "comment-one",
      "comment-two",
      "..."
    ]
  }
]
```

Copyright © 2026 Open Cap Table Coalition.
