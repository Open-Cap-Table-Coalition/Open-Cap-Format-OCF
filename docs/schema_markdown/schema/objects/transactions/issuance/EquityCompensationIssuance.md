### Object - Equity Compensation Issuance Transaction

`https://raw.githubusercontent.com/Open-Cap-Table-Coalition/Open-Cap-Format-OCF/main/schema/objects/transactions/issuance/EquityCompensationIssuance.schema.json`

**Description:** _Version dispatcher for the equity-compensation issuance transaction. The stable public `$id` accepts either the current shape (v1, which references vesting via `vesting_terms_id`) or the forward-looking shape (v2, which references a v2 vesting template via `vesting_template_id` and carries the per-grant `vesting_start_date`) during the transition window._

**Data Type:** `Versioned OCF Schema`

This schema is a **version dispatcher**: the stable public identifier above resolves (via `anyOf`) to one of the versioned shapes in the collapsible sections below (the stable shape is expanded first). Consumers that reference this `$id` accept any shape listed here during its transition window. Each shape is self-contained and flagged with its stability.

**Versions:**

<details open markdown="1">
<summary>v1 — ✅ STABLE</summary>

`https://raw.githubusercontent.com/Open-Cap-Table-Coalition/Open-Cap-Format-OCF/main/schema/objects/transactions/issuance/versions/EquityCompensationIssuance.v1.schema.json`

> **Stability:** `stable` — Supported — the current recommended shape.

**Description:** _Object describing securities issuance transaction by the issuer and held by a stakeholder as a form of compensation (as noted elsewhere, RSAs are not included here intentionally and should be modelled using Stock Issuances)._

**Data Type:** `Includes Backwards Compatibility Alias(es)`</br>- `OCF Object - TX_PLAN_SECURITY_ISSUANCE`</br>- `OCF Object - TX_EQUITY_COMPENSATION_ISSUANCE`

**Properties:**

| Property                     | Type                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           | Description                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 | Required   |
| ---------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------- |
| id                           | `STRING`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       | Identifier for the object. Not empty or only whitespace.                                                                                                                                                                                                                                                                                                                                                                                                                                                    | `REQUIRED` |
| comments                     | [`STRING`]                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     | Unstructured text comments related to and stored for the object                                                                                                                                                                                                                                                                                                                                                                                                                                             | -          |
| object_type                  | **Constants (Backwards Compatibility):** `TX_PLAN_SECURITY_ISSUANCE, TX_EQUITY_COMPENSATION_ISSUANCE`</br>_Defined in [schema/enums/ObjectType](../../../enums/ObjectType.md)_                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 | Object type field                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           | `REQUIRED` |
| date                         | [schema/types/Date](../../../types/Date.md)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    | Date on which the transaction occurred                                                                                                                                                                                                                                                                                                                                                                                                                                                                      | `REQUIRED` |
| security_id                  | `STRING`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       | Identifier for the security (stock, plan security, warrant, or convertible) by which it can be referenced by other transaction objects. Note that while this identifier is created with an issuance object, it should be different than the issuance object's `id` field which identifies the issuance transaction object itself. All future transactions on the security (e.g. acceptance, transfer, cancel, etc.) must reference this `security_id` to qualify which security the transaction applies to. | `REQUIRED` |
| custom_id                    | `STRING`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       | A custom ID for this security (e.g. CN-1.)                                                                                                                                                                                                                                                                                                                                                                                                                                                                  | `REQUIRED` |
| stakeholder_id               | `STRING`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       | Identifier for the stakeholder that holds legal title to this security                                                                                                                                                                                                                                                                                                                                                                                                                                      | `REQUIRED` |
| board_approval_date          | [schema/types/Date](../../../types/Date.md)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    | Date of board approval for the security                                                                                                                                                                                                                                                                                                                                                                                                                                                                     | -          |
| stockholder_approval_date    | [schema/types/Date](../../../types/Date.md)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    | Date on which the stockholders approved the security                                                                                                                                                                                                                                                                                                                                                                                                                                                        | -          |
| consideration_text           | `STRING`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       | Unstructured text description of consideration provided in exchange for security issuance                                                                                                                                                                                                                                                                                                                                                                                                                   | -          |
| security_law_exemptions      | [ [schema/types/SecurityExemption](../../../types/SecurityExemption.md) ]                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      | List of security law exemptions (and applicable jurisdictions) for this security                                                                                                                                                                                                                                                                                                                                                                                                                            | `REQUIRED` |
| stock_plan_id                | `STRING`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       | If the equity compensation was issued from a plan (don't forget, plan-less options are a thing), what is the plan id. A balance or resulting security normally names the plan of the security it comes from, if that security came from one.                                                                                                                                                                                                                                                                | -          |
| stock_class_id               | `STRING`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       | The stock class options will exercise into. Especially important for plan-less options and any issuances from a plan that supports multiple share classes.                                                                                                                                                                                                                                                                                                                                                  | -          |
| compensation_type            | `Enum - Compensation Type`</br></br>_Description:_ Enumeration of equity compensation types (there are some things around the margins like RSAs that don't currently fit under the EquityCompensation umbrella but might arguably fall under this. If you want to create an RSA, create a stock issuance with vesting - you can link it to a plan as well, if you want).</br></br>**The enums stand for:**</br>1. OPTION_ISO (qualified)</br>2. OPTION_NSO (non-qualified)</br>3. OPTION (not NSO or ISO)</br>4. RSU (restricted share units)</br>5. CSAR(cash-settled stock appreciation rights)</br>6. SSAR(stock-settled stock appreciation rights)</br></br>**ONE OF:** </br>&bull; OPTION_NSO </br>&bull; OPTION_ISO </br>&bull; OPTION </br>&bull; RSU </br>&bull; CSAR </br>&bull; SSAR | If the plan security is compensation, what kind?                                                                                                                                                                                                                                                                                                                                                                                                                                                            | `REQUIRED` |
| option_grant_type            | `Enum - Option Type`</br></br>_Description:_ Enumeration of option types</br></br>**ONE OF:** </br>&bull; NSO </br>&bull; ISO </br>&bull; INTL                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 | If the plan security is an option, what kind?                                                                                                                                                                                                                                                                                                                                                                                                                                                               | -          |
| quantity                     | [schema/types/Numeric](../../../types/Numeric.md)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              | How many shares are subject to this plan security?                                                                                                                                                                                                                                                                                                                                                                                                                                                          | `REQUIRED` |
| exercise_price               | [schema/types/Monetary](../../../types/Monetary.md)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            | If this is an option, what is the exercise price of the option?                                                                                                                                                                                                                                                                                                                                                                                                                                             | -          |
| base_price                   | [schema/types/Monetary](../../../types/Monetary.md)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            | If this is a stock appreciation right, what is the base price used to calculate the appreciation of the SAR?                                                                                                                                                                                                                                                                                                                                                                                                | -          |
| early_exercisable            | `BOOLEAN`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      | Is this Equity Compensation exercisable prior to completion of vesting? If so, it's assumed the vesting schedule will remain in effect but, instead of vesting a right to exercise, it becomes the schedule determining when a right to repurchase the resulting stock lapses.                                                                                                                                                                                                                              | -          |
| vesting_terms_id             | `STRING`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       | Identifier of the VestingTerms to which this security is subject. If neither `vesting_terms_id` or `vestings` are present then the security is fully vested on issuance.                                                                                                                                                                                                                                                                                                                                    | -          |
| vestings                     | **Array of ONE OF the Following Types/Objs:**</br>&bull; [schema/types/Vesting](../../../types/Vesting.md)</br>&bull;[schema/types/vesting/OptionVesting](../../../types/vesting/OptionVesting.md)</br>_At least 1 item_                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       | List of exact vesting dates and amounts for this security. When `vestings` array is present then `vesting_terms_id` may be ignored. For options, each installment may include the producer's calculated ISO and NSO quantities.                                                                                                                                                                                                                                                                             | -          |
| expiration_date              | **ONE OF the Following Types/Objs:**</br>&bull; `NULL`</br>&bull; [schema/types/Date](../../../types/Date.md)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  | Expiration date of the plan security                                                                                                                                                                                                                                                                                                                                                                                                                                                                        | `REQUIRED` |
| termination_exercise_windows | [ [schema/types/TerminationWindow](../../../types/TerminationWindow.md) ]                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      | Exercise periods applicable to plan security after a termination for a given, enumerated reason                                                                                                                                                                                                                                                                                                                                                                                                             | `REQUIRED` |

**Rules:**

- At least one of:
    - `compensation_type` is `OPTION` and `exercise_price` is present
    - `compensation_type` is `OPTION_NSO` and `exercise_price` is present
    - `compensation_type` is `OPTION_ISO` and `exercise_price` is present
    - `compensation_type` is `RSU`
    - `compensation_type` is `CSAR` and `base_price` is present
    - `compensation_type` is `SSAR` and `base_price` is present

**Source Code:** [schema/objects/transactions/issuance/versions/EquityCompensationIssuance.v1](../../../../../../schema/objects/transactions/issuance/versions/EquityCompensationIssuance.v1.schema.json)

</details>

<details markdown="1">
<summary>v2 — ⚠️ ALPHA</summary>

`https://raw.githubusercontent.com/Open-Cap-Table-Coalition/Open-Cap-Format-OCF/main/schema/objects/transactions/issuance/versions/EquityCompensationIssuance.v2.schema.json`

> **Stability:** `alpha` — Pre-release — this shape is **not final** and may change or be withdrawn. Do not treat it as stable.

**Description:** _Forward-looking equity-compensation issuance. Field-for-field equivalent to v1 except that the DAG-based `vesting_terms_id` is replaced with `vesting_template_id` (refs a v2 vesting template) and the per-grant vesting commencement date is carried here as `vesting_start_date` (absorbing the role of the now-planned-for-deprecation vesting-start transaction). Self-contained (no `allOf` inheritance) per the version-shape convention._

**Data Type:** `Includes Backwards Compatibility Alias(es)`</br>- `OCF Object - TX_PLAN_SECURITY_ISSUANCE`</br>- `OCF Object - TX_EQUITY_COMPENSATION_ISSUANCE`

**Properties:**

| Property                     | Type                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           | Description                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      | Required   |
| ---------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------- |
| id                           | `STRING`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       | Identifier for this transaction.                                                                                                                                                                                                                                                                                                                                                                                                                                                                 | `REQUIRED` |
| comments                     | [`STRING`]                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     | Unstructured text comments related to and stored for the object.                                                                                                                                                                                                                                                                                                                                                                                                                                 | -          |
| object_type                  | **Constants (Backwards Compatibility):** `TX_PLAN_SECURITY_ISSUANCE, TX_EQUITY_COMPENSATION_ISSUANCE`</br>_Defined in [schema/enums/ObjectType](../../../enums/ObjectType.md)_                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 | Object type field                                                                                                                                                                                                                                                                                                                                                                                                                                                                                | `REQUIRED` |
| date                         | [schema/types/Date](../../../types/Date.md)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    | Date on which the issuance transaction occurred. Distinct from the vesting commencement date, which is carried separately as `vesting_start_date`.                                                                                                                                                                                                                                                                                                                                               | `REQUIRED` |
| security_id                  | `STRING`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       | Identifier for the security created by this issuance. Other transactions (vesting event, exercise, cancellation, etc.) reference this id.                                                                                                                                                                                                                                                                                                                                                        | `REQUIRED` |
| custom_id                    | `STRING`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       | Human-readable identifier for the security (e.g. 'CN-1').                                                                                                                                                                                                                                                                                                                                                                                                                                        | `REQUIRED` |
| stakeholder_id               | `STRING`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       | Identifier of the stakeholder holding legal title to the security.                                                                                                                                                                                                                                                                                                                                                                                                                               | `REQUIRED` |
| board_approval_date          | [schema/types/Date](../../../types/Date.md)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    | Date of board approval for the security, when applicable.                                                                                                                                                                                                                                                                                                                                                                                                                                        | -          |
| stockholder_approval_date    | [schema/types/Date](../../../types/Date.md)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    | Date of stockholder approval for the security, when applicable.                                                                                                                                                                                                                                                                                                                                                                                                                                  | -          |
| consideration_text           | `STRING`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       | Unstructured text description of consideration provided in exchange for the issuance.                                                                                                                                                                                                                                                                                                                                                                                                            | -          |
| security_law_exemptions      | [ [schema/types/SecurityExemption](../../../types/SecurityExemption.md) ]                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      | Security law exemptions (and applicable jurisdictions) for this security.                                                                                                                                                                                                                                                                                                                                                                                                                        | `REQUIRED` |
| stock_plan_id                | `STRING`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       | If the security was issued from a stock plan, the plan's id. Plan-less options are valid and omit this field. A balance or resulting security normally names the plan of the security it comes from, if that security came from one.                                                                                                                                                                                                                                                             | -          |
| stock_class_id               | `STRING`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       | The stock class the security exercises/settles into. Important for plan-less options and plans that support multiple share classes.                                                                                                                                                                                                                                                                                                                                                              | -          |
| compensation_type            | `Enum - Compensation Type`</br></br>_Description:_ Enumeration of equity compensation types (there are some things around the margins like RSAs that don't currently fit under the EquityCompensation umbrella but might arguably fall under this. If you want to create an RSA, create a stock issuance with vesting - you can link it to a plan as well, if you want).</br></br>**The enums stand for:**</br>1. OPTION_ISO (qualified)</br>2. OPTION_NSO (non-qualified)</br>3. OPTION (not NSO or ISO)</br>4. RSU (restricted share units)</br>5. CSAR(cash-settled stock appreciation rights)</br>6. SSAR(stock-settled stock appreciation rights)</br></br>**ONE OF:** </br>&bull; OPTION_NSO </br>&bull; OPTION_ISO </br>&bull; OPTION </br>&bull; RSU </br>&bull; CSAR </br>&bull; SSAR | The kind of equity compensation. Determines which type-specific fields are required.                                                                                                                                                                                                                                                                                                                                                                                                             | `REQUIRED` |
| option_grant_type            | `Enum - Option Type`</br></br>_Description:_ Enumeration of option types</br></br>**ONE OF:** </br>&bull; NSO </br>&bull; ISO </br>&bull; INTL                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 | If the security is an option, what kind. Retained from v1 for compatibility; in the new model this has been incorporated into CompensationType.                                                                                                                                                                                                                                                                                                                                                  | -          |
| quantity                     | [schema/types/Numeric](../../../types/Numeric.md)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              | Number of shares subject to this security.                                                                                                                                                                                                                                                                                                                                                                                                                                                       | `REQUIRED` |
| exercise_price               | [schema/types/Monetary](../../../types/Monetary.md)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            | Required for option compensation types. The price per share at which the option can be exercised.                                                                                                                                                                                                                                                                                                                                                                                                | -          |
| base_price                   | [schema/types/Monetary](../../../types/Monetary.md)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            | Required for stock appreciation right compensation types (CSAR, SSAR). The base price used to calculate appreciation.                                                                                                                                                                                                                                                                                                                                                                            | -          |
| early_exercisable            | `BOOLEAN`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      | If true, the security is exercisable prior to completion of vesting; the schedule then governs a right-of-repurchase lapse rather than the right-to-exercise.                                                                                                                                                                                                                                                                                                                                    | -          |
| vesting_start_date           | [schema/types/Date](../../../types/Date.md)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    | The per-grant vesting commencement date — the anchor every statement of the referenced template grids from. Required whenever `vesting_template_id` is present and always supplied with the grant: when the real commencement date is not yet known (a contingent start), a far-future placeholder date (e.g. 9999-12-31) is supplied rather than omitting the field or modeling the start as an event. Lives on the issuance, not the template, because the template is reusable across grants. | -          |
| vesting_template_id          | `STRING`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       | Identifier of the v2 vesting template the security is subject to. If neither `vesting_template_id` nor `vestings` is present, the security is fully vested at issuance. The template's statements anchor to `vesting_start_date` (carried on this same transaction); a statement may additionally carry an `event_condition` whose firing is recorded by a v2 vesting-event transaction.                                                                                                         | -          |
| vestings                     | **Array of ONE OF the Following Types/Objs:**</br>&bull; [schema/types/Vesting](../../../types/Vesting.md)</br>&bull;[schema/types/vesting/OptionVesting](../../../types/vesting/OptionVesting.md)</br>_At least 1 item_                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       | Optional materialized projection of exact vesting dates and amounts. A grant may be described by the declarative template (`vesting_template_id`), by this imperative event list, or by both; when both are present an external tool confirms they agree. For options, each installment may include the producer's calculated ISO and NSO quantities.                                                                                                                                            | -          |
| expiration_date              | **ONE OF the Following Types/Objs:**</br>&bull; `NULL`</br>&bull; [schema/types/Date](../../../types/Date.md)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  | Expiration date of the security, or null if it does not expire.                                                                                                                                                                                                                                                                                                                                                                                                                                  | `REQUIRED` |
| termination_exercise_windows | [ [schema/types/TerminationWindow](../../../types/TerminationWindow.md) ]                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      | Exercise periods applicable after a termination, by reason.                                                                                                                                                                                                                                                                                                                                                                                                                                      | `REQUIRED` |

**Rules:**

- At least one of:
    - `compensation_type` is `OPTION` and `exercise_price` is present
    - `compensation_type` is `OPTION_NSO` and `exercise_price` is present
    - `compensation_type` is `OPTION_ISO` and `exercise_price` is present
    - `compensation_type` is `RSU`
    - `compensation_type` is `CSAR` and `base_price` is present
    - `compensation_type` is `SSAR` and `base_price` is present
- `vesting_template_id` requires `vesting_start_date`

**Source Code:** [schema/objects/transactions/issuance/versions/EquityCompensationIssuance.v2](../../../../../../schema/objects/transactions/issuance/versions/EquityCompensationIssuance.v2.schema.json)

</details>

**Source Code:** [schema/objects/transactions/issuance/EquityCompensationIssuance](../../../../../../schema/objects/transactions/issuance/EquityCompensationIssuance.schema.json)

**Examples:**

```json
[
  {
    "object_type": "TX_EQUITY_COMPENSATION_ISSUANCE",
    "id": "grant-1",
    "security_id": "option-1",
    "date": "2021-06-01",
    "stakeholder_id": "stakeholder-sample-individual-all-fields",
    "custom_id": "OPT-1",
    "stock_plan_id": "257e5da9-5268-465c-84be-f6d4d4703a9b",
    "compensation_type": "OPTION_ISO",
    "quantity": "6000",
    "exercise_price": {
      "amount": "10.00",
      "currency": "USD"
    },
    "expiration_date": "2031-05-31",
    "security_law_exemptions": [],
    "termination_exercise_windows": []
  },
  {
    "object_type": "TX_EQUITY_COMPENSATION_ISSUANCE",
    "id": "grant-2",
    "security_id": "option-2",
    "date": "2022-02-01",
    "stakeholder_id": "stakeholder-sample-individual-all-fields",
    "custom_id": "OPT-2",
    "stock_plan_id": "257e5da9-5268-465c-84be-f6d4d4703a9b",
    "compensation_type": "OPTION_ISO",
    "quantity": "6000",
    "exercise_price": {
      "amount": "7.00",
      "currency": "USD"
    },
    "expiration_date": "2032-01-31",
    "security_law_exemptions": [],
    "termination_exercise_windows": []
  },
  {
    "object_type": "TX_EQUITY_COMPENSATION_ISSUANCE",
    "id": "grant-3",
    "security_id": "option-3",
    "date": "2021-03-01",
    "stakeholder_id": "stakeholder-sample-individual-all-fields",
    "custom_id": "OPT-3",
    "stock_plan_id": "257e5da9-5268-465c-84be-f6d4d4703a9b",
    "compensation_type": "OPTION_ISO",
    "quantity": "6000",
    "exercise_price": {
      "amount": "25.00",
      "currency": "USD"
    },
    "early_exercisable": true,
    "vestings": [
      {
        "date": "2022-03-01",
        "amount": "3000",
        "iso_quantity": "3000",
        "nso_quantity": "0",
        "first_exercisable_year": 2021
      },
      {
        "date": "2023-03-01",
        "amount": "3000",
        "iso_quantity": "1000",
        "nso_quantity": "2000",
        "first_exercisable_year": 2021
      }
    ],
    "expiration_date": "2031-02-28",
    "security_law_exemptions": [],
    "termination_exercise_windows": []
  },
  {
    "object_type": "TX_EQUITY_COMPENSATION_ISSUANCE",
    "id": "test-plan-security-issuance-minimal",
    "security_id": "test-plan-security-id",
    "date": "2019-12-12",
    "security_law_exemptions": [
      {
        "description": "Exemption",
        "jurisdiction": "CA"
      }
    ],
    "stakeholder_id": "test-stakeholder-id",
    "custom_id": "CA-1",
    "stock_plan_id": "test-stock-plan-id",
    "compensation_type": "RSU",
    "quantity": "50",
    "exercise_price": {
      "amount": "50.00",
      "currency": "USD"
    },
    "vesting_terms_id": "4yr-1yr-cliff-schedule",
    "expiration_date": "2031-01-20",
    "termination_exercise_windows": [
      {
        "reason": "INVOLUNTARY_WITH_CAUSE",
        "period": 1,
        "period_type": "DAYS"
      }
    ]
  },
  {
    "object_type": "TX_EQUITY_COMPENSATION_ISSUANCE",
    "id": "test-plan-security-issuance-minimal-with-vestings-array",
    "security_id": "test-plan-security-id",
    "date": "2023-06-07",
    "security_law_exemptions": [],
    "stakeholder_id": "test-stakeholder-id",
    "custom_id": "CA-2",
    "stock_plan_id": "test-stock-plan-id",
    "compensation_type": "RSU",
    "quantity": "10000",
    "exercise_price": {
      "amount": "50.00",
      "currency": "USD"
    },
    "vestings": [
      {
        "date": "2024-06-07",
        "amount": "3333"
      },
      {
        "date": "2025-06-07",
        "amount": "3334"
      },
      {
        "date": "2026-06-07",
        "amount": "3333"
      }
    ],
    "expiration_date": "2031-06-07",
    "termination_exercise_windows": []
  },
  {
    "object_type": "TX_EQUITY_COMPENSATION_ISSUANCE",
    "id": "test-plan-security-issuance-any-of-block-for-compensation-type-option",
    "security_id": "test-security-id",
    "date": "2019-12-12",
    "security_law_exemptions": [
      {
        "description": "Exemption",
        "jurisdiction": "CA"
      }
    ],
    "board_approval_date": "2021-01-21",
    "stakeholder_id": "test-stakeholder-id",
    "consideration_text": "1.00 USD",
    "custom_id": "CA-1",
    "stock_plan_id": "test-stock-plan-id",
    "compensation_type": "OPTION",
    "option_grant_type": "ISO",
    "quantity": "50",
    "exercise_price": {
      "amount": "50.00",
      "currency": "USD"
    },
    "expiration_date": "2031-01-20",
    "termination_exercise_windows": [
      {
        "reason": "INVOLUNTARY_WITH_CAUSE",
        "period": 1,
        "period_type": "DAYS"
      }
    ]
  },
  {
    "object_type": "TX_EQUITY_COMPENSATION_ISSUANCE",
    "id": "test-plan-security-issuance-full-fields",
    "security_id": "test-plan-security-issuance-full-fields",
    "date": "2019-12-12",
    "security_law_exemptions": [
      {
        "description": "Exemption",
        "jurisdiction": "CA"
      },
      {
        "description": "Extra special exemption",
        "jurisdiction": "CA"
      }
    ],
    "board_approval_date": "2021-01-21",
    "stakeholder_id": "test-stakeholder-id",
    "consideration_text": "1.00 CAD",
    "custom_id": "CA-1",
    "stock_plan_id": "test-stock-plan-id",
    "compensation_type": "RSU",
    "quantity": "100",
    "exercise_price": {
      "amount": "50.00",
      "currency": "CAD"
    },
    "vesting_terms_id": "custom-vesting-100pct-upfront",
    "vestings": [
      {
        "date": "2019-12-12",
        "amount": "100"
      }
    ],
    "expiration_date": "2031-01-20",
    "termination_exercise_windows": [
      {
        "reason": "INVOLUNTARY_WITH_CAUSE",
        "period": 0,
        "period_type": "DAYS"
      },
      {
        "reason": "VOLUNTARY_GOOD_CAUSE",
        "period": 3,
        "period_type": "MONTHS"
      },
      {
        "reason": "INVOLUNTARY_OTHER",
        "period": 14,
        "period_type": "DAYS"
      },
      {
        "reason": "INVOLUNTARY_DEATH",
        "period": 3,
        "period_type": "YEARS"
      },
      {
        "reason": "INVOLUNTARY_DISABILITY",
        "period": 3,
        "period_type": "YEARS"
      },
      {
        "reason": "VOLUNTARY_RETIREMENT",
        "period": 1,
        "period_type": "MONTHS"
      },
      {
        "reason": "VOLUNTARY_OTHER",
        "period": 3,
        "period_type": "MONTHS"
      }
    ],
    "comments": [
      "comment 1",
      "comment 2",
      "a third comment"
    ]
  },
  {
    "object_type": "TX_EQUITY_COMPENSATION_ISSUANCE",
    "id": "test-equity-compensation-issuance-no-plan",
    "security_id": "planless-equity-compensation-issuance",
    "stock_class_id": "common-stock",
    "date": "2019-12-12",
    "security_law_exemptions": [
      {
        "description": "Exemption",
        "jurisdiction": "CA"
      }
    ],
    "board_approval_date": "2021-01-21",
    "stakeholder_id": "test-stakeholder-id",
    "consideration_text": "1.00 CAD",
    "custom_id": "CA-1",
    "compensation_type": "RSU",
    "quantity": "100",
    "exercise_price": {
      "amount": "50.00",
      "currency": "CAD"
    },
    "vesting_terms_id": "custom-vesting-100pct-upfront",
    "expiration_date": "2031-01-20",
    "termination_exercise_windows": [
      {
        "reason": "INVOLUNTARY_WITH_CAUSE",
        "period": 0,
        "period_type": "DAYS"
      },
      {
        "reason": "VOLUNTARY_GOOD_CAUSE",
        "period": 3,
        "period_type": "MONTHS"
      },
      {
        "reason": "INVOLUNTARY_OTHER",
        "period": 14,
        "period_type": "DAYS"
      },
      {
        "reason": "INVOLUNTARY_DEATH",
        "period": 3,
        "period_type": "YEARS"
      },
      {
        "reason": "INVOLUNTARY_DISABILITY",
        "period": 3,
        "period_type": "YEARS"
      },
      {
        "reason": "VOLUNTARY_RETIREMENT",
        "period": 1,
        "period_type": "MONTHS"
      },
      {
        "reason": "VOLUNTARY_OTHER",
        "period": 3,
        "period_type": "MONTHS"
      }
    ],
    "comments": [
      "comment 1",
      "comment 2",
      "a third comment"
    ]
  }
]
```

Copyright © 2026 Open Cap Table Coalition.
