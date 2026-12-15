### Object - Stock Class Attribute Change Event

`https://raw.githubusercontent.com/Open-Cap-Table-Coalition/Open-Cap-Format-OCF/main/schema/objects/transactions/change_event/StockClassAttributeChangeEvent.schema.json`

**Description:** _Records the initial StockClass attributes or just the values that changed on this date._

**Data Type:** `OCF Object - CE_STOCK_CLASS_ATTRIBUTE`

**Composed From:**

- [schema/primitives/objects/Object](../../../primitives/objects/Object.md)
- [schema/primitives/objects/transactions/Transaction](../../../primitives/objects/transactions/Transaction.md)
- [schema/primitives/objects/transactions/StockClassTransaction](../../../primitives/objects/transactions/StockClassTransaction.md)

**Properties:**

| Property        | Type                                                                                                              | Description                                                         | Required   |
| --------------- | ----------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------- | ---------- |
| id              | `STRING`                                                                                                          | Identifier for the object. Not empty or only whitespace.            | `REQUIRED` |
| comments        | [`STRING`]                                                                                                        | Unstructured text comments related to and stored for the object     | -          |
| object_type     | **Constant:** `CE_STOCK_CLASS_ATTRIBUTE`</br>_Defined in [schema/enums/ObjectType](../../../enums/ObjectType.md)_ | Object type field                                                   | `REQUIRED` |
| date            | [schema/types/Date](../../../types/Date.md)                                                                       | Date on which the transaction occurred                              | `REQUIRED` |
| stock_class_id  | `STRING`                                                                                                          | Identifier of the StockClass object, a subject of this transaction  | `REQUIRED` |
| is_initial      | `BOOLEAN`</br>_Default: `false`_                                                                                  | Set to true on the first event to supply all original values.       | -          |
| name            | `STRING`                                                                                                          | Name for the stock type (e.g. Series A Preferred or Class A Common) | -          |
| votes_per_share | [schema/types/Numeric](../../../types/Numeric.md)                                                                 | The number of votes each share of this stock class gets             | -          |

**Rules:**

- At least one of:
    - `name` and `votes_per_share` are present
    - `is_initial` is `false` and at least one of: `name` is present; `votes_per_share` is present

**Source Code:** [schema/objects/transactions/change_event/StockClassAttributeChangeEvent](../../../../../../schema/objects/transactions/change_event/StockClassAttributeChangeEvent.schema.json)

**Examples:**

```json
[
  {
    "object_type": "CE_STOCK_CLASS_ATTRIBUTE",
    "id": "initialize-preferred",
    "stock_class_id": "cc775778-7d6e-4f8a-93cf-4df2242d7d6d",
    "date": "2021-01-28",
    "is_initial": true,
    "name": "Preferred",
    "votes_per_share": "2"
  },
  {
    "object_type": "CE_STOCK_CLASS_ATTRIBUTE",
    "id": "rename-preferred",
    "stock_class_id": "cc775778-7d6e-4f8a-93cf-4df2242d7d6d",
    "date": "2022-01-28",
    "name": "Series Seed Preferred"
  },
  {
    "object_type": "CE_STOCK_CLASS_ATTRIBUTE",
    "id": "change-preferred-votes",
    "stock_class_id": "cc775778-7d6e-4f8a-93cf-4df2242d7d6d",
    "date": "2022-02-15",
    "votes_per_share": "1"
  }
]
```

Copyright © 2026 Open Cap Table Coalition.
