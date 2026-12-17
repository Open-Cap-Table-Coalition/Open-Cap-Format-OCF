### Type - Automatic Conversion on Condition Trigger

`https://raw.githubusercontent.com/Open-Cap-Table-Coalition/Open-Cap-Format-OCF/main/schema/types/conversion_triggers/AutomaticConversionOnConditionTrigger.schema.json`

_Type representation of a convertible's automatic conversion trigger on fulfillment of a condition._

**Data Type:** `OCF TYPE`

**Properties:**

| Property            | Type                                                                                                            | Description                                                                                                                                                         | Required   |
| ------------------- | --------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------- |
| type                | **Constant:** `AUTOMATIC_ON_CONDITION`                                                                          | Scalar Constant                                                                                                                                                     | `REQUIRED` |
| trigger_id          | `STRING`                                                                                                        | Id for this conversion trigger, unique within the issuance's list of triggers: a convertible's `conversion_triggers` or a warrant's `exercise_triggers`.            | `REQUIRED` |
| nickname            | `STRING`                                                                                                        | Human-friendly nickname to describe the conversion right                                                                                                            | -          |
| trigger_description | `STRING`                                                                                                        | Long-form description of the trigger                                                                                                                                | -          |
| conversion_right    | [schema/types/conversion_rights/ConvertibleConversionRight](../conversion_rights/ConvertibleConversionRight.md) | What terms govern conversion when this trigger is met?                                                                                                              | `REQUIRED` |
| trigger_condition   | `STRING`                                                                                                        | Legal language describing what conditions must be satisfied for the conversion to take place (ideally, this should be excerpted from the instrument where possible) | `REQUIRED` |

**Source Code:** [schema/types/conversion_triggers/AutomaticConversionOnConditionTrigger](../../../../../schema/types/conversion_triggers/AutomaticConversionOnConditionTrigger.schema.json)

Copyright © 2026 Open Cap Table Coalition.
