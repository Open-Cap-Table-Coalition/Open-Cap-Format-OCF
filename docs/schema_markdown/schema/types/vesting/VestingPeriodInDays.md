### Type - Vesting Period in Days

`https://raw.githubusercontent.com/Open-Cap-Table-Coalition/Open-Cap-Format-OCF/main/schema/types/vesting/VestingPeriodInDays.schema.json`

> 🗓️ PLANNED DEPRECATION — Planned for deprecation — **not deprecated yet**: still fully supported in the current/stable surface, but slated for removal and therefore omitted from the forward-looking `unstable` preview.

_Describes a period of time expressed in days (e.g. 365 days) for use in Vesting Terms_

**Data Type:** `OCF TYPE`

**Properties:**

| Property          | Type                       | Description                                                                                                                                                                 | Required   |
| ----------------- | -------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------- |
| length            | `INTEGER`</br>_Minimum: 0_ | The quantity of `type` units of time; e.g. for 3 months, this would be `3`; for 30 days, this would be `30`                                                                 | `REQUIRED` |
| type              | **Constant:** `DAYS`       | Scalar Constant                                                                                                                                                             | `REQUIRED` |
| occurrences       | `INTEGER`</br>_Minimum: 1_ | The number of times this vesting period triggers. If vesting occurs monthly for 36 months, for example, this would be `36`                                                  | `REQUIRED` |
| cliff_installment | `INTEGER`</br>_Minimum: 0_ | If specified, the 1-indexed vesting installment at which the cliff condition occurs. If this field is not provided or less than 2, it is treated as as if no cliff applies. | -          |

**Source Code:** [schema/types/vesting/VestingPeriodInDays](../../../../../schema/types/vesting/VestingPeriodInDays.schema.json)

Copyright © 2026 Open Cap Table Coalition.
