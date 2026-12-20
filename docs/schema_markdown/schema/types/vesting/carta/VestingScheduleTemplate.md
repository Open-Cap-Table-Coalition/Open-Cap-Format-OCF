### Type - Vesting Schedule Template

`https://raw.githubusercontent.com/Open-Cap-Table-Coalition/Open-Cap-Format-OCF/main/schema/types/vesting/carta/VestingScheduleTemplate.schema.json`

> ⚠️ ALPHA — Pre-release — this shape is **not final** and may change or be withdrawn. Do not treat it as stable.

_The reusable Carta schedule. Preserve identifiers, period order and the original percentage strings._

**Data Type:** `OCF TYPE`

**Properties:**

| Property            | Type                                                                                                                                                                                                               | Description                       | Required   |
| ------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------- | ---------- |
| id                  | `STRING`</br>_Maximum length: 50_                                                                                                                                                                                  | Template identifier.              | `REQUIRED` |
| issuerId            | `STRING`</br>_Maximum length: 50_                                                                                                                                                                                  | Issuer that owns this template.   | `REQUIRED` |
| name                | `STRING`</br>_Maximum length: 500_                                                                                                                                                                                 | Schedule name.                    | `REQUIRED` |
| description         | `STRING`</br>_Maximum length: 1000_                                                                                                                                                                                | Description of the vesting terms. | -          |
| vestingScheduleType | `Enum - Vesting Schedule Type`</br></br>_Description:_ A schedule can vest over time, on milestones or on a combination of the two.</br></br>**ONE OF:** </br>&bull; DATE </br>&bull; MILESTONE </br>&bull; HYBRID | How periods vest.                 | `REQUIRED` |
| uuid                | `STRING`</br>_Length: 36_                                                                                                                                                                                          | Template UUID when supplied.      | -          |
| periods             | [ [schema/types/vesting/carta/VestingSchedulePeriod](./VestingSchedulePeriod.md) ]                                                                                                                                 | Periods in the source schedule.   | `REQUIRED` |

**Source Code:** [schema/types/vesting/carta/VestingScheduleTemplate](../../../../../../schema/types/vesting/carta/VestingScheduleTemplate.schema.json)

Copyright © 2026 Open Cap Table Coalition.
