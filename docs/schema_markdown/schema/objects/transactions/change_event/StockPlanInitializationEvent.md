### Object - Stock Plan Initialization Event

`https://raw.githubusercontent.com/Open-Cap-Table-Coalition/Open-Cap-Format-OCF/main/schema/objects/transactions/change_event/StockPlanInitializationEvent.schema.json`

**Description:** _Records the original name of a stock plan. Start the history of this `stock_plan_id` with one such event._

**Data Type:** `OCF Object - CE_STOCK_PLAN_INITIALIZATION`

**Composed From:**

- [schema/primitives/objects/Object](../../../primitives/objects/Object.md)
- [schema/primitives/objects/transactions/Transaction](../../../primitives/objects/transactions/Transaction.md)
- [schema/primitives/objects/transactions/StockPlanTransaction](../../../primitives/objects/transactions/StockPlanTransaction.md)
- [schema/primitives/objects/StockPlanAttributes](../../../primitives/objects/StockPlanAttributes.md)

**Properties:**

| Property      | Type                                                                                                                  | Description                                                        | Required   |
| ------------- | --------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------ | ---------- |
| id            | `STRING`                                                                                                              | Identifier for the object. Not empty or only whitespace.           | `REQUIRED` |
| comments      | [`STRING`]                                                                                                            | Unstructured text comments related to and stored for the object    | -          |
| object_type   | **Constant:** `CE_STOCK_PLAN_INITIALIZATION`</br>_Defined in [schema/enums/ObjectType](../../../enums/ObjectType.md)_ | Object type field                                                  | `REQUIRED` |
| date          | [schema/types/Date](../../../types/Date.md)                                                                           | Date on which the transaction occurred                             | `REQUIRED` |
| stock_plan_id | `STRING`                                                                                                              | Identifier of the Stock Plan object, a subject of this transaction | `REQUIRED` |
| plan_name     | `STRING`                                                                                                              | Name for the stock plan                                            | `REQUIRED` |

**Source Code:** [schema/objects/transactions/change_event/StockPlanInitializationEvent](../../../../../../schema/objects/transactions/change_event/StockPlanInitializationEvent.schema.json)

**Examples:**

```json
[
  {
    "object_type": "CE_STOCK_PLAN_INITIALIZATION",
    "id": "initialize-incentive-plan",
    "stock_plan_id": "257e5da9-5268-465c-84be-f6d4d4703a9b",
    "date": "2021-02-01",
    "plan_name": "Stock Incentive Plan"
  }
]
```

Copyright © 2026 Open Cap Table Coalition.
