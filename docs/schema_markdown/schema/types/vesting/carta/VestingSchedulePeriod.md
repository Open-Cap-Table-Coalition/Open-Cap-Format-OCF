### Type - Vesting Schedule Period

`https://raw.githubusercontent.com/Open-Cap-Table-Coalition/Open-Cap-Format-OCF/main/schema/types/vesting/carta/VestingSchedulePeriod.schema.json`

> ⚠️ ALPHA — Pre-release — this shape is **not final** and may change or be withdrawn. Do not treat it as stable.

_One portion of a grant. Only time periods advance the schedule. A condition affects this period alone._

**Data Type:** `OCF TYPE`

**Properties:**

| Property             | Type                                                                                                                                                                                                                                                                                                                                      | Description                                                                              | Required |
| -------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------- | -------- |
| order                | `INTEGER`                                                                                                                                                                                                                                                                                                                                 | Position in the schedule.                                                                | -        |
| percentage           | [schema/types/vesting/carta/VestingDecimal](./VestingDecimal.md)                                                                                                                                                                                                                                                                          | Share of the grant remaining for this period after its immediate and cliff amounts.      | -        |
| vestingMethod        | `Enum - Vesting Method`</br></br>_Description:_ Frequency of installments within a single time period.</br></br>**ONE OF:** </br>&bull; DAILY </br>&bull; WEEKLY </br>&bull; MONTHLY </br>&bull; BI_MONTHLY </br>&bull; QUARTERLY </br>&bull; SEMI_ANNUALLY </br>&bull; ANNUALLY                                                          | Frequency for a single time period. For separate tranches use the length of each period. | -        |
| vestingOccurs        | `Enum - Vesting Occurs`</br></br>_Description:_ Which day to use for an installment. Clamp the original start day to the end of a short month before subtracting a day.</br></br>**ONE OF:** </br>&bull; SAME_DAY_AS_START_DATE </br>&bull; FIRST_DAY_OF_MONTH </br>&bull; LAST_DAY_OF_MONTH </br>&bull; SAME_DAY_AS_START_DATE_MINUS_ONE | Day of each installment, anchored to the grant start.                                    | -        |
| length               | `INTEGER`                                                                                                                                                                                                                                                                                                                                 | Original period length. Keep any remainder shorter than the cadence.                     | -        |
| lengthUnit           | `Enum - Period Unit`</br></br>_Description:_ Time unit for the length of a period or its cliff.</br></br>**ONE OF:** </br>&bull; DAY </br>&bull; MONTH </br>&bull; YEAR                                                                                                                                                                   | Unit of the period length. A period with a vesting method must set it to MONTH.          | -        |
| immediatePercentage  | [schema/types/vesting/carta/VestingDecimal](./VestingDecimal.md)                                                                                                                                                                                                                                                                          | Share of the grant due at vesting commencement.                                          | -        |
| cliffPercentage      | [schema/types/vesting/carta/VestingDecimal](./VestingDecimal.md)                                                                                                                                                                                                                                                                          | Share of the grant due at the cliff, independent of elapsed time.                        | -        |
| cliffLength          | `INTEGER`                                                                                                                                                                                                                                                                                                                                 | Time until the cliff.                                                                    | -        |
| cliffLengthUnit      | `Enum - Period Unit`</br></br>_Description:_ Time unit for the length of a period or its cliff.</br></br>**ONE OF:** </br>&bull; DAY </br>&bull; MONTH </br>&bull; YEAR                                                                                                                                                                   | Unit of the cliff length.                                                                | -        |
| milestoneName        | `STRING`</br>_Maximum length: 500_                                                                                                                                                                                                                                                                                                        | Label of a milestone, which may still be pending.                                        | -        |
| performanceCondition | [schema/types/vesting/carta/PerformanceCondition](./PerformanceCondition.md)                                                                                                                                                                                                                                                              | A condition on this period, with or without a time schedule.                             | -        |

**Rules:**

- At least one of:
    - `vestingMethod` is absent
    - `lengthUnit` is `MONTH` and `lengthUnit` is present

**Source Code:** [schema/types/vesting/carta/VestingSchedulePeriod](../../../../../../schema/types/vesting/carta/VestingSchedulePeriod.schema.json)

Copyright © 2026 Open Cap Table Coalition.
