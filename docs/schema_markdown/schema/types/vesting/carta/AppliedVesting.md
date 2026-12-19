### Type - Applied Vesting

`https://raw.githubusercontent.com/Open-Cap-Table-Coalition/Open-Cap-Format-OCF/main/schema/types/vesting/carta/AppliedVesting.schema.json`

> ⚠️ ALPHA — Pre-release — this shape is **not final** and may change or be withdrawn. Do not treat it as stable.

_Vesting fields on a grant. Preserve omitted fields, empty arrays, pending events and the header separately._

**Data Type:** `OCF TYPE`

**Properties:**

| Property                  | Type                                                                 | Description                                                           | Required |
| ------------------------- | -------------------------------------------------------------------- | --------------------------------------------------------------------- | -------- |
| vestingScheduleTemplateId | `STRING`</br>_Maximum length: 50_                                    | Source template reference. Preserve the supplied identifier or UUID.  | -        |
| vestingStartDate          | [schema/types/vesting/carta/VestingDate](./VestingDate.md)           | Grant commencement. Keep any vesting dates before issuance.           | -        |
| vestedQuantity            | [schema/types/vesting/carta/VestingDecimal](./VestingDecimal.md)     | Reported total vested on the security.                                | -        |
| vestingEvents             | [ [schema/types/vesting/carta/VestingTranche](./VestingTranche.md) ] | Individual events, including future and pending events when supplied. | -        |
| vestingSchedule           | [schema/types/vesting/carta/VestingSchedule](./VestingSchedule.md)   | Applied schedule header.                                              | -        |

**Source Code:** [schema/types/vesting/carta/AppliedVesting](../../../../../../schema/types/vesting/carta/AppliedVesting.schema.json)

Copyright © 2026 Open Cap Table Coalition.
