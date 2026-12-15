### Object - Stock Class Attribute Change Event

`https://raw.githubusercontent.com/Open-Cap-Table-Coalition/Open-Cap-Format-OCF/main/schema/objects/transactions/change_event/StockClassAttributeChangeEvent.schema.json`

**Description:** _Records the previous and new values for each attribute that changed on this date. The StockClass keeps the same `id` and shows the values as of the package’s `as_of` date._

**Data Type:** `OCF Object - CE_STOCK_CLASS_ATTRIBUTE`

**Composed From:**

- [schema/primitives/objects/Object](../../../primitives/objects/Object.md)
- [schema/primitives/objects/transactions/Transaction](../../../primitives/objects/transactions/Transaction.md)
- [schema/primitives/objects/transactions/StockClassTransaction](../../../primitives/objects/transactions/StockClassTransaction.md)

**Properties:**

| Property                 | Type                                                                                                              | Description                                                        | Required   |
| ------------------------ | ----------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------ | ---------- |
| id                       | `STRING`                                                                                                          | Identifier for the object. Not empty or only whitespace.           | `REQUIRED` |
| comments                 | [`STRING`]                                                                                                        | Unstructured text comments related to and stored for the object    | -          |
| object_type              | **Constant:** `CE_STOCK_CLASS_ATTRIBUTE`</br>_Defined in [schema/enums/ObjectType](../../../enums/ObjectType.md)_ | Object type field                                                  | `REQUIRED` |
| date                     | [schema/types/Date](../../../types/Date.md)                                                                       | Date on which the transaction occurred                             | `REQUIRED` |
| stock_class_id           | `STRING`                                                                                                          | Identifier of the StockClass object, a subject of this transaction | `REQUIRED` |
| previous_name            | `STRING`                                                                                                          | Name immediately before the change.                                | -          |
| new_name                 | `STRING`                                                                                                          | Name effective on the change date.                                 | -          |
| previous_votes_per_share | [schema/types/Numeric](../../../types/Numeric.md)                                                                 | Votes per share immediately before the change.                     | -          |
| new_votes_per_share      | [schema/types/Numeric](../../../types/Numeric.md)                                                                 | Votes per share effective on the change date.                      | -          |

**Rules:**

- At least one of:
    - `new_name` is present
    - `new_votes_per_share` is present
- `previous_name` requires `new_name`
- `new_name` requires `previous_name`
- `previous_votes_per_share` requires `new_votes_per_share`
- `new_votes_per_share` requires `previous_votes_per_share`

**Source Code:** [schema/objects/transactions/change_event/StockClassAttributeChangeEvent](../../../../../../schema/objects/transactions/change_event/StockClassAttributeChangeEvent.schema.json)

**Examples:**

```json
[
  {
    "object_type": "CE_STOCK_CLASS_ATTRIBUTE",
    "id": "rename-preferred",
    "stock_class_id": "cc775778-7d6e-4f8a-93cf-4df2242d7d6d",
    "date": "2022-01-28",
    "previous_name": "Preferred",
    "new_name": "Series Seed Preferred",
    "previous_votes_per_share": "2",
    "new_votes_per_share": "1"
  }
]
```

Copyright © 2026 Open Cap Table Coalition.
