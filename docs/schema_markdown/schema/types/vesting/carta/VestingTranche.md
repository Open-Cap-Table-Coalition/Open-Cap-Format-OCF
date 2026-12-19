### Type - Vesting Tranche

`https://raw.githubusercontent.com/Open-Cap-Table-Coalition/Open-Cap-Format-OCF/main/schema/types/vesting/carta/VestingTranche.schema.json`

> ⚠️ ALPHA — Pre-release — this shape is **not final** and may change or be withdrawn. Do not treat it as stable.

_A single scheduled, pending or realized vesting event. Options, restricted stock units and restricted stock awards share this shape._

**Data Type:** `OCF TYPE`

**Properties:**

| Property             | Type                                                             | Description                                                                           | Required |
| -------------------- | ---------------------------------------------------------------- | ------------------------------------------------------------------------------------- | -------- |
| id                   | `STRING`</br>_Maximum length: 50_                                | Event identifier.                                                                     | -        |
| vestDate             | [schema/types/vesting/carta/VestingDate](./VestingDate.md)       | Scheduled date or the date a milestone was met. A pending milestone may have no date. | -        |
| quantity             | [schema/types/vesting/carta/VestingDecimal](./VestingDecimal.md) | Quantity assigned to the event.                                                       | -        |
| performanceCondition | `BOOLEAN`                                                        | True when the event has a condition, even while it is pending.                        | -        |
| vested               | `BOOLEAN`                                                        | Whether this event has vested.                                                        | -        |
| maxQuantity          | [schema/types/vesting/carta/VestingDecimal](./VestingDecimal.md) | Maximum units available.                                                              | -        |
| targetQuantity       | [schema/types/vesting/carta/VestingDecimal](./VestingDecimal.md) | Units at target performance.                                                          | -        |
| vestedQuantity       | [schema/types/vesting/carta/VestingDecimal](./VestingDecimal.md) | Actual units vested. Preserve the reported rounding on a performance award.           | -        |

**Source Code:** [schema/types/vesting/carta/VestingTranche](../../../../../../schema/types/vesting/carta/VestingTranche.schema.json)

Copyright © 2026 Open Cap Table Coalition.
