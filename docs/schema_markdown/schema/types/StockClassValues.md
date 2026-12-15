### Type - Stock Class Values

`https://raw.githubusercontent.com/Open-Cap-Table-Coalition/Open-Cap-Format-OCF/main/schema/types/StockClassValues.schema.json`

_New values for the StockClass properties that changed on the event date._

**Data Type:** `OCF TYPE`

**Properties:**

| Property        | Type                                 | Description                                                         | Required |
| --------------- | ------------------------------------ | ------------------------------------------------------------------- | -------- |
| name            | `STRING`                             | Name for the stock type (e.g. Series A Preferred or Class A Common) | -        |
| votes_per_share | [schema/types/Numeric](./Numeric.md) | The number of votes each share of this stock class gets             | -        |

**Rules:**

- At least one of:
    - `name` is present
    - `votes_per_share` is present

**Source Code:** [schema/types/StockClassValues](../../../../schema/types/StockClassValues.schema.json)

Copyright © 2026 Open Cap Table Coalition.
