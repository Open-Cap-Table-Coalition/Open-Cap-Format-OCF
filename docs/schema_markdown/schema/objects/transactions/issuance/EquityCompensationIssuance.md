### Object - Equity Compensation Issuance Transaction

`https://raw.githubusercontent.com/Open-Cap-Table-Coalition/Open-Cap-Format-OCF/main/schema/objects/transactions/issuance/EquityCompensationIssuance.schema.json`

**Description:** _Equity compensation issuance with v1 vesting terms or v2 applied vesting._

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
| stakeholder_id               | `STRING`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       | The `id` of the Stakeholder who holds legal title to this security.                                                                                                                                                                                                                                                                                                                                                                                                                                         | `REQUIRED` |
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
| vestings                     | [ [schema/types/Vesting](../../../types/Vesting.md) ]</br>_At least 1 item_                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    | List of exact vesting dates and amounts for this security. When `vestings` array is present then `vesting_terms_id` may be ignored.                                                                                                                                                                                                                                                                                                                                                                         | -          |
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

**Description:** _Equity compensation issuance with optional applied vesting. Restricted stock awards use stock issuance._

**Data Type:** `Includes Backwards Compatibility Alias(es)`</br>- `OCF Object - TX_PLAN_SECURITY_ISSUANCE`</br>- `OCF Object - TX_EQUITY_COMPENSATION_ISSUANCE`

**Properties:**

| Property                     | Type                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           | Description                                                                                                                                                                                                                          | Required   |
| ---------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------- |
| vesting                      | [schema/types/vesting/carta/AppliedVesting](../../../types/vesting/carta/AppliedVesting.md)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    | Vesting as recorded on the security, including the original template reference and any individual releases.                                                                                                                          | -          |
| vesting_start_event_id       | `STRING`</br>_Minimum length: 1_                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               | Start the schedule when this event occurs on the security. Any recorded start date must agree with the event.                                                                                                                        | -          |
| credit_at_issuance           | `BOOLEAN`</br>_Default: `false`_                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               | Move earlier releases to issuance. By default keep their original dates.                                                                                                                                                             | -          |
| vestings_as_of               | [schema/types/Date](../../../types/Date.md)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    | Inclusive reporting date for a partial history. The schedule still governs future obligations.                                                                                                                                       | -          |
| id                           | `STRING`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       | Identifier for this transaction.                                                                                                                                                                                                     | `REQUIRED` |
| comments                     | [`STRING`]                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     | Unstructured text comments related to and stored for the object.                                                                                                                                                                     | -          |
| object_type                  | **Constants (Backwards Compatibility):** `TX_PLAN_SECURITY_ISSUANCE, TX_EQUITY_COMPENSATION_ISSUANCE`</br>_Defined in [schema/enums/ObjectType](../../../enums/ObjectType.md)_                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 | Object type field                                                                                                                                                                                                                    | `REQUIRED` |
| date                         | [schema/types/Date](../../../types/Date.md)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    | Date of issuance. Vesting may begin earlier or later.                                                                                                                                                                                | `REQUIRED` |
| security_id                  | `STRING`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       | Identifier for the security created by this issuance. Other transactions (vesting event, exercise, cancellation, etc.) reference this id.                                                                                            | `REQUIRED` |
| custom_id                    | `STRING`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       | Human-readable identifier for the security (e.g. 'CN-1').                                                                                                                                                                            | `REQUIRED` |
| stakeholder_id               | `STRING`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       | The `id` of the Stakeholder who holds legal title to this security.                                                                                                                                                                  | `REQUIRED` |
| board_approval_date          | [schema/types/Date](../../../types/Date.md)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    | Date of board approval for the security, when applicable.                                                                                                                                                                            | -          |
| stockholder_approval_date    | [schema/types/Date](../../../types/Date.md)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    | Date of stockholder approval for the security, when applicable.                                                                                                                                                                      | -          |
| consideration_text           | `STRING`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       | Unstructured text description of consideration provided in exchange for the issuance.                                                                                                                                                | -          |
| security_law_exemptions      | [ [schema/types/SecurityExemption](../../../types/SecurityExemption.md) ]                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      | Security law exemptions (and applicable jurisdictions) for this security.                                                                                                                                                            | `REQUIRED` |
| stock_plan_id                | `STRING`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       | If the security was issued from a stock plan, the plan's id. Plan-less options are valid and omit this field. A balance or resulting security normally names the plan of the security it comes from, if that security came from one. | -          |
| stock_class_id               | `STRING`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       | The stock class the security exercises/settles into. Important for plan-less options and plans that support multiple share classes.                                                                                                  | -          |
| compensation_type            | `Enum - Compensation Type`</br></br>_Description:_ Enumeration of equity compensation types (there are some things around the margins like RSAs that don't currently fit under the EquityCompensation umbrella but might arguably fall under this. If you want to create an RSA, create a stock issuance with vesting - you can link it to a plan as well, if you want).</br></br>**The enums stand for:**</br>1. OPTION_ISO (qualified)</br>2. OPTION_NSO (non-qualified)</br>3. OPTION (not NSO or ISO)</br>4. RSU (restricted share units)</br>5. CSAR(cash-settled stock appreciation rights)</br>6. SSAR(stock-settled stock appreciation rights)</br></br>**ONE OF:** </br>&bull; OPTION_NSO </br>&bull; OPTION_ISO </br>&bull; OPTION </br>&bull; RSU </br>&bull; CSAR </br>&bull; SSAR | The kind of equity compensation. Determines which type-specific fields are required.                                                                                                                                                 | `REQUIRED` |
| option_grant_type            | `Enum - Option Type`</br></br>_Description:_ Enumeration of option types</br></br>**ONE OF:** </br>&bull; NSO </br>&bull; ISO </br>&bull; INTL                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 | If the security is an option, what kind. Retained from v1 for compatibility; in the new model this has been incorporated into CompensationType.                                                                                      | -          |
| quantity                     | [schema/types/Numeric](../../../types/Numeric.md)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              | Number of shares subject to this security.                                                                                                                                                                                           | `REQUIRED` |
| exercise_price               | [schema/types/Monetary](../../../types/Monetary.md)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            | Required for option compensation types. The price per share at which the option can be exercised.                                                                                                                                    | -          |
| base_price                   | [schema/types/Monetary](../../../types/Monetary.md)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            | Required for stock appreciation right compensation types (CSAR, SSAR). The base price used to calculate appreciation.                                                                                                                | -          |
| early_exercisable            | `BOOLEAN`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      | If true, the security is exercisable prior to completion of vesting; the schedule then governs a right-of-repurchase lapse rather than the right-to-exercise.                                                                        | -          |
| expiration_date              | **ONE OF the Following Types/Objs:**</br>&bull; `NULL`</br>&bull; [schema/types/Date](../../../types/Date.md)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  | Expiration date of the security, or null if it does not expire.                                                                                                                                                                      | `REQUIRED` |
| termination_exercise_windows | [ [schema/types/TerminationWindow](../../../types/TerminationWindow.md) ]                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      | Exercise periods applicable after a termination, by reason.                                                                                                                                                                          | `REQUIRED` |

**Rules:**

- At least one of:
    - `compensation_type` is `OPTION` and `exercise_price` is present
    - `compensation_type` is `OPTION_NSO` and `exercise_price` is present
    - `compensation_type` is `OPTION_ISO` and `exercise_price` is present
    - `compensation_type` is `RSU`
    - `compensation_type` is `CSAR` and `base_price` is present
    - `compensation_type` is `SSAR` and `base_price` is present
- `vesting_start_event_id` requires `vesting`
- `credit_at_issuance` requires `vesting`
- `vestings_as_of` requires `vesting`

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
  },
  {
    "object_type": "TX_EQUITY_COMPENSATION_ISSUANCE",
    "id": "issue-monthly",
    "security_id": "monthly-award",
    "custom_id": "RSU-101",
    "stakeholder_id": "stakeholder-sample-individual-all-fields",
    "compensation_type": "RSU",
    "quantity": "100000",
    "date": "2024-01-31",
    "expiration_date": null,
    "security_law_exemptions": [],
    "termination_exercise_windows": [],
    "vesting": {
      "vestingScheduleTemplateId": "2",
      "vestingStartDate": {
        "value": "2023-01-02"
      },
      "vestedQuantity": {
        "value": "25000.00000000000000000000"
      },
      "vestingSchedule": {
        "name": "Four years with a one-year cliff",
        "startDate": {
          "value": "2023-01-02"
        },
        "endDate": {
          "value": "2027-01-02"
        }
      }
    }
  },
  {
    "object_type": "TX_EQUITY_COMPENSATION_ISSUANCE",
    "id": "issue-earnings",
    "security_id": "earnings-grant",
    "custom_id": "RSU-102",
    "stakeholder_id": "stakeholder-sample-individual-all-fields",
    "compensation_type": "RSU",
    "quantity": "37500",
    "date": "2024-01-01",
    "expiration_date": null,
    "security_law_exemptions": [],
    "termination_exercise_windows": [],
    "vesting": {
      "vestingScheduleTemplateId": "24e412dd-401f-48ab-bc21-6e02b2720f17",
      "vestedQuantity": {
        "value": "30000"
      },
      "vestingEvents": [
        {
          "id": "fy24-result",
          "vestDate": {
            "value": "2025-02-15"
          },
          "performanceCondition": true,
          "vested": true,
          "maxQuantity": {
            "value": "37500"
          },
          "targetQuantity": {
            "value": "25000"
          },
          "vestedQuantity": {
            "value": "30000"
          }
        }
      ]
    }
  }
]
```

Copyright © 2026 Open Cap Table Coalition.
