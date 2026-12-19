### Type - Vesting Decimal

`https://raw.githubusercontent.com/Open-Cap-Table-Coalition/Open-Cap-Format-OCF/main/schema/types/vesting/carta/VestingDecimal.schema.json`

> ⚠️ ALPHA — Pre-release — this shape is **not final** and may change or be withdrawn. Do not treat it as stable.

_A Carta decimal. Preserve the original string, including its scale and exponent._

**Data Type:** `OCF TYPE`

**Properties:**

| Property | Type                                                                                                                                   | Description                                                         | Required |
| -------- | -------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------- | -------- |
| value    | `STRING`</br>_Pattern: `^[\+\-]?((0\|[1-9][0-9]*)(\.[0-9]*)?\|\.[0-9]+)([eE][\+\-]?[0-9]+)?$`; minimum length: 1; maximum length: 100_ | Decimal text. Percentages use percentage points, so "25" means 25%. | -        |

**Source Code:** [schema/types/vesting/carta/VestingDecimal](../../../../../../schema/types/vesting/carta/VestingDecimal.schema.json)

Copyright © 2026 Open Cap Table Coalition.
