### Type - Option Vesting with ISO/NSO Allocation

`https://raw.githubusercontent.com/Open-Cap-Table-Coalition/Open-Cap-Format-OCF/main/schema/types/vesting/OptionVesting.schema.json`

_An option installment with a calculated ISO/NSO allocation. Both quantities must be nonnegative and sum to `amount`. Use `0` for an empty portion. Use a plain Vesting when no allocation is supplied._

**Data Type:** `OCF TYPE`

**Properties:**

| Property               | Type                                  | Description                                                                                                                                              | Required   |
| ---------------------- | ------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------- |
| date                   | [schema/types/Date](../Date.md)       | Date the shares vest, even when the option can be exercised earlier.                                                                                     | `REQUIRED` |
| amount                 | [schema/types/Numeric](../Numeric.md) | Total shares vesting in this installment.                                                                                                                | `REQUIRED` |
| iso_quantity           | [schema/types/Numeric](../Numeric.md) | Shares in this installment treated as incentive stock options (ISOs).                                                                                    | `REQUIRED` |
| nso_quantity           | [schema/types/Numeric](../Numeric.md) | Shares in this installment treated as nonqualified stock options (NSOs).                                                                                 | `REQUIRED` |
| first_exercisable_year | `INTEGER`</br>_Minimum: 1_            | Calendar year in which these shares first become exercisable. Supply this when it differs from the year of `date`. If omitted, the vesting year applies. | -          |

**Source Code:** [schema/types/vesting/OptionVesting](../../../../../schema/types/vesting/OptionVesting.schema.json)

Copyright © 2026 Open Cap Table Coalition.
