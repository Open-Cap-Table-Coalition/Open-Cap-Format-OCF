### Primitive - Stock Class Attributes

`https://raw.githubusercontent.com/Open-Cap-Table-Coalition/Open-Cap-Format-OCF/main/schema/primitives/objects/StockClassAttributes.schema.json`

**Description** _Properties shared by StockClass and its history._

**:warning: Primitives are Abstract and Should Not be Used for Data. They are used to enforce uniformity in OCF data types - specifically "types" and "objects". :warning:**

**Properties:**

| Property        | Type                                           | Description                                                         | Required |
| --------------- | ---------------------------------------------- | ------------------------------------------------------------------- | -------- |
| name            | `STRING`                                       | Name for the stock type (e.g. Series A Preferred or Class A Common) | -        |
| votes_per_share | [schema/types/Numeric](../../types/Numeric.md) | The number of votes each share of this stock class gets             | -        |

**Source Code:** [schema/primitives/objects/StockClassAttributes](../../../../../schema/primitives/objects/StockClassAttributes.schema.json)

Copyright © 2026 Open Cap Table Coalition.
