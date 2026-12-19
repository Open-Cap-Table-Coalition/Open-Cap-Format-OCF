### Primitive - Grant Vesting

`https://raw.githubusercontent.com/Open-Cap-Table-Coalition/Open-Cap-Format-OCF/main/schema/primitives/objects/transactions/issuance/GrantVesting.schema.json`

> ⚠️ ALPHA — Pre-release — this shape is **not final** and may change or be withdrawn. Do not treat it as stable.

**Description** _Vesting fields shared by v2 issuances. Without vesting the security is fully vested at issuance._

**:warning: Primitives are Abstract and Should Not be Used for Data. They are used to enforce uniformity in OCF data types - specifically "types" and "objects". :warning:**

**Properties:**

| Property               | Type                                                                                           | Description                                                                                                   | Required |
| ---------------------- | ---------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------- | -------- |
| vesting                | [schema/types/vesting/carta/AppliedVesting](../../../../types/vesting/carta/AppliedVesting.md) | Vesting as recorded on the security, including the original template reference and any individual releases.   | -        |
| vesting_start_event_id | `STRING`</br>_Minimum length: 1_                                                               | Start the schedule when this event occurs on the security. Any recorded start date must agree with the event. | -        |
| credit_at_issuance     | `BOOLEAN`</br>_Default: `false`_                                                               | Move earlier releases to issuance. By default keep their original dates.                                      | -        |
| vestings_as_of         | [schema/types/Date](../../../../types/Date.md)                                                 | Inclusive reporting date for a partial history. The schedule still governs future obligations.                | -        |

**Source Code:** [schema/primitives/objects/transactions/issuance/GrantVesting](../../../../../../../schema/primitives/objects/transactions/issuance/GrantVesting.schema.json)

Copyright © 2026 Open Cap Table Coalition.
