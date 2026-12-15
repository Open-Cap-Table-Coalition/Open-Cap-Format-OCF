### Object - Stock Plan Attribute Change Event

`https://raw.githubusercontent.com/Open-Cap-Table-Coalition/Open-Cap-Format-OCF/main/schema/objects/transactions/change_event/StockPlanAttributeChangeEvent.schema.json`

**Description:** _Records new values for a stock plan after `CE_STOCK_PLAN_INITIALIZATION`. Omitted properties retain their previous values._

**Data Type:** `OCF Object - CE_STOCK_PLAN_ATTRIBUTE`

**Composed From:**

- [schema/primitives/objects/Object](../../../primitives/objects/Object.md)
- [schema/primitives/objects/transactions/Transaction](../../../primitives/objects/transactions/Transaction.md)
- [schema/primitives/objects/transactions/StockPlanTransaction](../../../primitives/objects/transactions/StockPlanTransaction.md)

**Properties:**

| Property      | Type                                                                                                             | Description                                                        | Required   |
| ------------- | ---------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------ | ---------- |
| id            | `STRING`                                                                                                         | Identifier for the object. Not empty or only whitespace.           | `REQUIRED` |
| comments      | [`STRING`]                                                                                                       | Unstructured text comments related to and stored for the object    | -          |
| object_type   | **Constant:** `CE_STOCK_PLAN_ATTRIBUTE`</br>_Defined in [schema/enums/ObjectType](../../../enums/ObjectType.md)_ | Object type field                                                  | `REQUIRED` |
| date          | [schema/types/Date](../../../types/Date.md)                                                                      | Date on which the transaction occurred                             | `REQUIRED` |
| stock_plan_id | `STRING`                                                                                                         | Identifier of the Stock Plan object, a subject of this transaction | `REQUIRED` |
| changes       | [schema/types/StockPlanValues](../../../types/StockPlanValues.md)                                                | Include only properties that changed on this date.                 | `REQUIRED` |

**Source Code:** [schema/objects/transactions/change_event/StockPlanAttributeChangeEvent](../../../../../../schema/objects/transactions/change_event/StockPlanAttributeChangeEvent.schema.json)

**Examples:**

```json
[
  {
    "object_type": "CE_STOCK_PLAN_ATTRIBUTE",
    "id": "rename-incentive-plan",
    "stock_plan_id": "257e5da9-5268-465c-84be-f6d4d4703a9b",
    "date": "2021-03-01",
    "changes": {
      "plan_name": "2021 Stock Incentive Plan"
    }
  }
]
```

Copyright © 2026 Open Cap Table Coalition.
