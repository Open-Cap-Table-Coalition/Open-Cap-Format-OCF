### Type - Stock Class Conversion Rights

`https://raw.githubusercontent.com/Open-Cap-Table-Coalition/Open-Cap-Format-OCF/main/schema/types/conversion_rights/StockClassConversionRight.schema.json`

_Type representation of a conversion right from one Stock Class into another Stock Class_

**Data Type:** `OCF TYPE`

**Properties:**

| Property                   | Type                                                                                                                                                                | Description                                                                                                                                          | Required   |
| -------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- | ---------- |
| type                       | **Constant:** `STOCK_CLASS_CONVERSION_RIGHT`                                                                                                                        | Scalar Constant                                                                                                                                      | -          |
| conversion_mechanism       | **ONE OF the Following Types/Objs:**</br>&bull; [schema/types/conversion_mechanisms/RatioConversionMechanism](../conversion_mechanisms/RatioConversionMechanism.md) |                                                                                                                                                      | `REQUIRED` |
| converts_to_future_round   | `BOOLEAN`                                                                                                                                                           | Is the security or stock class that holds this right potentially convertible into a future, as-yet undetermined stock class (e.g. Founder Preferred) | -          |
| converts_to_stock_class_id | `STRING`                                                                                                                                                            | The identifier of the existing, known stock class that the security or stock class holding this right can convert into                               | -          |

**Source Code:** [schema/types/conversion_rights/StockClassConversionRight](../../../../../schema/types/conversion_rights/StockClassConversionRight.schema.json)

Copyright © 2026 Open Cap Table Coalition.
