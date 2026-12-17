### Type - Vesting Condition

`https://raw.githubusercontent.com/Open-Cap-Table-Coalition/Open-Cap-Format-OCF/main/schema/types/vesting/VestingCondition.schema.json`

> 🗓️ PLANNED DEPRECATION — Planned for deprecation — **not deprecated yet**: still fully supported in the current/stable surface, but slated for removal and therefore omitted from the forward-looking `unstable` preview.

_Describes condition / triggers to be satisfied for vesting to occur_

**Data Type:** `OCF TYPE`

**Properties:**

| Property           | Type                                                                                                                                                                                                                                                                                                                                                                                                             | Description                                                                                                                                                                                                        | Required   |
| ------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------- |
| id                 | `STRING`</br>_Minimum length: 1_                                                                                                                                                                                                                                                                                                                                                                                 | Reference identifier for this condition                                                                                                                                                                            | `REQUIRED` |
| description        | `STRING`                                                                                                                                                                                                                                                                                                                                                                                                         | Detailed description of the condition                                                                                                                                                                              | -          |
| portion            | [schema/types/vesting/VestingConditionPortion](./VestingConditionPortion.md)                                                                                                                                                                                                                                                                                                                                     | If specified, the fractional part of the whole security that is vested, e.g. 25:100 for 25%. Use `quantity` for a fixed vesting amount.                                                                            | -          |
| quantity           | [schema/types/Numeric](../Numeric.md)                                                                                                                                                                                                                                                                                                                                                                            | If specified, the fixed amount of the whole security to vest, e.g. 10000 shares. Use `portion` for a proportional vesting amount.                                                                                  | -          |
| trigger            | **ONE OF the Following Types/Objs:**</br>&bull; [schema/types/vesting/VestingStartTrigger](./VestingStartTrigger.md)</br>&bull; [schema/types/vesting/VestingScheduleAbsoluteTrigger](./VestingScheduleAbsoluteTrigger.md)</br>&bull; [schema/types/vesting/VestingScheduleRelativeTrigger](./VestingScheduleRelativeTrigger.md)</br>&bull; [schema/types/vesting/VestingEventTrigger](./VestingEventTrigger.md) | Describes how this vesting condition is met, resulting in vesting the specified tranche of shares                                                                                                                  | `REQUIRED` |
| next_condition_ids | [`STRING`]</br>_Items are unique_                                                                                                                                                                                                                                                                                                                                                                                | List of ALL VestingCondition IDs that can trigger after this one. If there are none, use an empty array.</br>Conditions should be in priority order in the array, ordered from the highest priority to the lowest. | `REQUIRED` |

**Rules:**

- Exactly one of:
    - `portion` is present
    - `quantity` is present

**Source Code:** [schema/types/vesting/VestingCondition](../../../../../schema/types/vesting/VestingCondition.schema.json)

Copyright © 2026 Open Cap Table Coalition.
