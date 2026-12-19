### Type - Vesting Schedule

`https://raw.githubusercontent.com/Open-Cap-Table-Coalition/Open-Cap-Format-OCF/main/schema/types/vesting/carta/VestingSchedule.schema.json`

> ⚠️ ALPHA — Pre-release — this shape is **not final** and may change or be withdrawn. Do not treat it as stable.

_The applied schedule header on one security. Its dates describe the schedule as a whole._

**Data Type:** `OCF TYPE`

**Properties:**

| Property         | Type                                                       | Description                          | Required |
| ---------------- | ---------------------------------------------------------- | ------------------------------------ | -------- |
| name             | `STRING`</br>_Maximum length: 500_                         | Name on this grant.                  | -        |
| startDate        | [schema/types/vesting/carta/VestingDate](./VestingDate.md) | Start of the applied schedule.       | -        |
| lastModifiedDate | [schema/types/vesting/carta/VestingDate](./VestingDate.md) | Last change to the applied schedule. | -        |
| endDate          | [schema/types/vesting/carta/VestingDate](./VestingDate.md) | End of the applied schedule.         | -        |

**Source Code:** [schema/types/vesting/carta/VestingSchedule](../../../../../../schema/types/vesting/carta/VestingSchedule.schema.json)

Copyright © 2026 Open Cap Table Coalition.
