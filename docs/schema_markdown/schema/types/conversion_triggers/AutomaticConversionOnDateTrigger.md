### Type - Automatic Conversion on Date Trigger

`https://raw.githubusercontent.com/Open-Cap-Table-Coalition/Open-Cap-Format-OCF/main/schema/types/conversion_triggers/AutomaticConversionOnDateTrigger.schema.json`

_Type representation of a convertible's automatic conversion trigger on a date._

**Data Type:** `OCF TYPE`

**Properties:**

| Property            | Type                                                                                                            | Description                                                                                                                                              | Required   |
| ------------------- | --------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------- |
| type                | **Constant:** `AUTOMATIC_ON_DATE`                                                                               | Scalar Constant                                                                                                                                          | `REQUIRED` |
| trigger_id          | `STRING`                                                                                                        | Id for this conversion trigger, unique within the issuance's list of triggers: a convertible's `conversion_triggers` or a warrant's `exercise_triggers`. | `REQUIRED` |
| nickname            | `STRING`                                                                                                        | Human-friendly nickname to describe the conversion right                                                                                                 | -          |
| trigger_description | `STRING`                                                                                                        | Long-form description of the trigger                                                                                                                     | -          |
| conversion_right    | [schema/types/conversion_rights/ConvertibleConversionRight](../conversion_rights/ConvertibleConversionRight.md) | What terms govern conversion when this trigger is met?                                                                                                   | `REQUIRED` |
| trigger_date        | [schema/types/Date](../Date.md)                                                                                 | Date on which trigger occurs automatically (if it hasn't already occurred)                                                                               | `REQUIRED` |

**Source Code:** [schema/types/conversion_triggers/AutomaticConversionOnDateTrigger](../../../../../schema/types/conversion_triggers/AutomaticConversionOnDateTrigger.schema.json)

Copyright © 2026 Open Cap Table Coalition.
