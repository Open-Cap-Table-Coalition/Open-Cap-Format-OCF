### Object - Stock Class Initialization Event

`https://raw.githubusercontent.com/Open-Cap-Table-Coalition/Open-Cap-Format-OCF/main/schema/objects/transactions/change_event/StockClassInitializationEvent.schema.json`

**Description:** _Records the original name and votes per share of a stock class. Start the history of this `stock_class_id` with one such event._

**Data Type:** `OCF Object - CE_STOCK_CLASS_INITIALIZATION`

**Composed From:**

- [schema/primitives/objects/Object](../../../primitives/objects/Object.md)
- [schema/primitives/objects/transactions/Transaction](../../../primitives/objects/transactions/Transaction.md)
- [schema/primitives/objects/transactions/StockClassTransaction](../../../primitives/objects/transactions/StockClassTransaction.md)
- [schema/primitives/objects/StockClassAttributes](../../../primitives/objects/StockClassAttributes.md)

**Properties:**

| Property        | Type                                                                                                                   | Description                                                         | Required   |
| --------------- | ---------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------- | ---------- |
| id              | `STRING`                                                                                                               | Identifier for the object. Not empty or only whitespace.            | `REQUIRED` |
| comments        | [`STRING`]                                                                                                             | Unstructured text comments related to and stored for the object     | -          |
| object_type     | **Constant:** `CE_STOCK_CLASS_INITIALIZATION`</br>_Defined in [schema/enums/ObjectType](../../../enums/ObjectType.md)_ | Object type field                                                   | `REQUIRED` |
| date            | [schema/types/Date](../../../types/Date.md)                                                                            | Date on which the transaction occurred                              | `REQUIRED` |
| stock_class_id  | `STRING`                                                                                                               | Identifier of the StockClass object, a subject of this transaction  | `REQUIRED` |
| name            | `STRING`                                                                                                               | Name for the stock type (e.g. Series A Preferred or Class A Common) | `REQUIRED` |
| votes_per_share | [schema/types/Numeric](../../../types/Numeric.md)                                                                      | The number of votes each share of this stock class gets             | `REQUIRED` |

**Source Code:** [schema/objects/transactions/change_event/StockClassInitializationEvent](../../../../../../schema/objects/transactions/change_event/StockClassInitializationEvent.schema.json)

**Examples:**

```json
[
  {
    "object_type": "CE_STOCK_CLASS_INITIALIZATION",
    "id": "initialize-preferred",
    "stock_class_id": "cc775778-7d6e-4f8a-93cf-4df2242d7d6d",
    "date": "2021-01-28",
    "name": "Preferred",
    "votes_per_share": "2"
  }
]
```

Copyright © 2026 Open Cap Table Coalition.
