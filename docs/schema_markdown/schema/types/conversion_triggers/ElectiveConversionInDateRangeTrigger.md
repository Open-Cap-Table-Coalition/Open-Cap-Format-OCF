### Type - Elective Conversion In Date Range Trigger

`https://raw.githubusercontent.com/Open-Cap-Table-Coalition/Open-Cap-Format-OCF/main/schema/types/conversion_triggers/ElectiveConversionInDateRangeTrigger.schema.json`

_Type representation of a convertible's elective conversion trigger valid on or after start_date and until or before end_date._

**Data Type:** `OCF TYPE`

**Properties:**

| Property            | Type                                                                                                            | Description                                                                                                                                              | Required   |
| ------------------- | --------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------- |
| type                | **Constant:** `ELECTIVE_IN_RANGE`                                                                               | Scalar Constant                                                                                                                                          | `REQUIRED` |
| trigger_id          | `STRING`                                                                                                        | Id for this conversion trigger, unique within the issuance's list of triggers: a convertible's `conversion_triggers` or a warrant's `exercise_triggers`. | `REQUIRED` |
| nickname            | `STRING`                                                                                                        | Human-friendly nickname to describe the conversion right                                                                                                 | -          |
| trigger_description | `STRING`                                                                                                        | Long-form description of the trigger                                                                                                                     | -          |
| conversion_right    | [schema/types/conversion_rights/ConvertibleConversionRight](../conversion_rights/ConvertibleConversionRight.md) | What terms govern conversion when this trigger is met?                                                                                                   | `REQUIRED` |
| start_date          | [schema/types/Date](../Date.md)                                                                                 | Start date of range (inclusive)                                                                                                                          | `REQUIRED` |
| end_date            | [schema/types/Date](../Date.md)                                                                                 | End date of range (inclusive)                                                                                                                            | `REQUIRED` |

**Source Code:** [schema/types/conversion_triggers/ElectiveConversionInDateRangeTrigger](../../../../../schema/types/conversion_triggers/ElectiveConversionInDateRangeTrigger.schema.json)

Copyright © 2026 Open Cap Table Coalition.
