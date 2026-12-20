### Type - Vesting Period Terms

`https://raw.githubusercontent.com/Open-Cap-Table-Coalition/Open-Cap-Format-OCF/main/schema/types/vesting/VestingPeriodTerms.schema.json`

> ⚠️ ALPHA — Pre-release — this shape is **not final** and may change or be withdrawn. Do not treat it as stable.

_Optional OCF terms for one uniquely numbered period. Supply an amount here only when the corresponding percentage is absent from the template._

**Data Type:** `OCF TYPE`

**Properties:**

| Property             | Type                                  | Description                                                                                  | Required   |
| -------------------- | ------------------------------------- | -------------------------------------------------------------------------------------------- | ---------- |
| order                | `INTEGER`</br>_Minimum: 1_            | The order on the matching template period.                                                   | `REQUIRED` |
| id                   | `STRING`</br>_Minimum length: 1_      | Stable identifier within the template, independent of order.                                 | -          |
| portion              | [schema/types/Ratio](../Ratio.md)     | Exact fraction of the original grant for the remainder, in place of percentage.              | -          |
| quantity             | [schema/types/Numeric](../Numeric.md) | Fixed units for the remainder, in place of percentage.                                       | -          |
| cliff_portion        | [schema/types/Ratio](../Ratio.md)     | Exact fraction of the grant released at the cliff, in place of cliffPercentage.              | -          |
| accrue_to_cliff      | `BOOLEAN`</br>_Default: `false`_      | Accumulate installments through the cliff date when there is no explicit cliff amount.       | -          |
| event_id             | `STRING`</br>_Minimum length: 1_      | Named event on the security that releases this period. The event never moves a later period. | -          |
| expires_on           | [schema/types/Date](../Date.md)       | First date the event no longer qualifies. The earlier deadline wins.                         | -          |
| expires_after_months | `INTEGER`</br>_Minimum: 1_            | Months from commencement to the first date the event no longer qualifies.                    | -          |

**Rules:**

- Exactly one of:
    - `cliff_portion` is absent
    - `accrue_to_cliff` is `false` and `cliff_portion` is present
- At least one of:
    - `portion` and `quantity` are not both present
- `expires_on` requires `event_id`
- `expires_after_months` requires `event_id`

**Source Code:** [schema/types/vesting/VestingPeriodTerms](../../../../../schema/types/vesting/VestingPeriodTerms.schema.json)

Copyright © 2026 Open Cap Table Coalition.
