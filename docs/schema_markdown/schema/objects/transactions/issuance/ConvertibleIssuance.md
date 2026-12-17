### Object - Convertible Issuance Transaction

`https://raw.githubusercontent.com/Open-Cap-Table-Coalition/Open-Cap-Format-OCF/main/schema/objects/transactions/issuance/ConvertibleIssuance.schema.json`

**Description:** _Object describing convertible instrument issuance transaction by the issuer and held by a stakeholder_

**Data Type:** `OCF Object - TX_CONVERTIBLE_ISSUANCE`

**Composed From:**

- [schema/primitives/objects/Object](../../../primitives/objects/Object.md)
- [schema/primitives/objects/transactions/Transaction](../../../primitives/objects/transactions/Transaction.md)
- [schema/primitives/objects/transactions/SecurityTransaction](../../../primitives/objects/transactions/SecurityTransaction.md)
- [schema/primitives/objects/transactions/issuance/Issuance](../../../primitives/objects/transactions/issuance/Issuance.md)

**Properties:**

| Property                  | Type                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      | Description                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 | Required   |
| ------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------- |
| id                        | `STRING`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  | Identifier for the object. Not empty or only whitespace.                                                                                                                                                                                                                                                                                                                                                                                                                                                    | `REQUIRED` |
| comments                  | [`STRING`]                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                | Unstructured text comments related to and stored for the object                                                                                                                                                                                                                                                                                                                                                                                                                                             | -          |
| object_type               | **Constant:** `TX_CONVERTIBLE_ISSUANCE`</br>_Defined in [schema/enums/ObjectType](../../../enums/ObjectType.md)_                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          | Object type field                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           | `REQUIRED` |
| date                      | [schema/types/Date](../../../types/Date.md)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               | Date on which the transaction occurred                                                                                                                                                                                                                                                                                                                                                                                                                                                                      | `REQUIRED` |
| security_id               | `STRING`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  | Identifier for the security (stock, plan security, warrant, or convertible) by which it can be referenced by other transaction objects. Note that while this identifier is created with an issuance object, it should be different than the issuance object's `id` field which identifies the issuance transaction object itself. All future transactions on the security (e.g. acceptance, transfer, cancel, etc.) must reference this `security_id` to qualify which security the transaction applies to. | `REQUIRED` |
| custom_id                 | `STRING`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  | A custom ID for this security (e.g. CN-1.)                                                                                                                                                                                                                                                                                                                                                                                                                                                                  | `REQUIRED` |
| stakeholder_id            | `STRING`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  | The `id` of the Stakeholder who holds legal title to this security.                                                                                                                                                                                                                                                                                                                                                                                                                                         | `REQUIRED` |
| board_approval_date       | [schema/types/Date](../../../types/Date.md)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               | Date of board approval for the security                                                                                                                                                                                                                                                                                                                                                                                                                                                                     | -          |
| stockholder_approval_date | [schema/types/Date](../../../types/Date.md)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               | Date on which the stockholders approved the security                                                                                                                                                                                                                                                                                                                                                                                                                                                        | -          |
| consideration_text        | `STRING`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  | Unstructured text description of consideration provided in exchange for security issuance                                                                                                                                                                                                                                                                                                                                                                                                                   | -          |
| security_law_exemptions   | [ [schema/types/SecurityExemption](../../../types/SecurityExemption.md) ]                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 | List of security law exemptions (and applicable jurisdictions) for this security                                                                                                                                                                                                                                                                                                                                                                                                                            | `REQUIRED` |
| investment_amount         | [schema/types/Monetary](../../../types/Monetary.md)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       | Contractual monetary amount outstanding on the issuance date, including any amount credited for services or other noncash consideration. Describe the consideration in `consideration_text`. Use zero when the instrument specifies no monetary amount, as for a right solely to a fixed number of shares or a percentage of capitalization.                                                                                                                                                                | `REQUIRED` |
| convertible_type          | `Enum - Convertible Type`</br></br>_Description:_ Enumeration of convertible instrument types</br></br>**ONE OF:** </br>&bull; NOTE </br>&bull; SAFE </br>&bull; CONVERTIBLE_SECURITY                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     | What kind of convertible instrument is this (of the supported, enumerated types)                                                                                                                                                                                                                                                                                                                                                                                                                            | `REQUIRED` |
| conversion_triggers       | **Array of Any Of Following Types/Objs:**</br>&bull; [schema/types/conversion_triggers/AutomaticConversionOnConditionTrigger](../../../types/conversion_triggers/AutomaticConversionOnConditionTrigger.md)</br>&bull; [schema/types/conversion_triggers/AutomaticConversionOnDateTrigger](../../../types/conversion_triggers/AutomaticConversionOnDateTrigger.md)</br>&bull; [schema/types/conversion_triggers/ElectiveConversionAtWillTrigger](../../../types/conversion_triggers/ElectiveConversionAtWillTrigger.md)</br>&bull; [schema/types/conversion_triggers/ElectiveConversionInDateRangeTrigger](../../../types/conversion_triggers/ElectiveConversionInDateRangeTrigger.md)</br>&bull; [schema/types/conversion_triggers/ElectiveConversionOnConditionTrigger](../../../types/conversion_triggers/ElectiveConversionOnConditionTrigger.md)</br>&bull; [schema/types/conversion_triggers/UnspecifiedConversionTrigger](../../../types/conversion_triggers/UnspecifiedConversionTrigger.md)</br>_At least 1 item_ | In event the convertible can convert due to trigger events (e.g. Maturity, Next Qualified Financing, Change of Control, at Election of Holder), what are the terms?                                                                                                                                                                                                                                                                                                                                         | `REQUIRED` |
| pro_rata                  | [schema/types/Numeric](../../../types/Numeric.md)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         | What pro-rata (if any) is the holder entitled to buy at the next round?                                                                                                                                                                                                                                                                                                                                                                                                                                     | -          |
| seniority                 | `INTEGER`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 | If different convertible instruments have seniorty over one another, use this value to build a seniority stack, with 1 being highest seniority and equal seniority values assumed to be equal priority                                                                                                                                                                                                                                                                                                      | `REQUIRED` |
| vesting_terms_id          | `STRING`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  | Identifier of the VestingTerms for this convertible. A `portion` vests a fraction of the conversion entitlement. A fixed `quantity` is in the currency of `investment_amount`. If the investment amount is zero, use only proportional vesting conditions. If neither `vesting_terms_id` nor `vestings` is present, the convertible is fully vested on issuance.                                                                                                                                            | -          |
| vestings                  | [ [schema/types/Vesting](../../../types/Vesting.md) ]</br>_At least 1 item_                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               | Exact vesting dates and amounts. Each `amount` is the part of the investment amount that vests on that date, in the same currency. If the investment amount is zero, omit `vestings` and use `vesting_terms_id` for any vesting schedule. If both fields are present, they must describe the same schedule.                                                                                                                                                                                                 | -          |
| has_side_letters          | `BOOLEAN`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 | If true, one or more side letters apply to this convertible: agreements made apart from the instrument that add to or change its terms. If false, none apply. Omit this field when it is not known. A side letter can be recorded as a Document whose `related_objects` names this issuance.                                                                                                                                                                                                                | -          |

**Source Code:** [schema/objects/transactions/issuance/ConvertibleIssuance](../../../../../../schema/objects/transactions/issuance/ConvertibleIssuance.schema.json)

**Examples:**

```json
[
  {
    "object_type": "TX_CONVERTIBLE_ISSUANCE",
    "id": "test-convertible-issuance-minimal",
    "security_id": "con_123456",
    "date": "1978-05-27",
    "security_law_exemptions": [],
    "stakeholder_id": "stk_567890",
    "custom_id": "CN-1",
    "convertible_type": "NOTE",
    "investment_amount": {
      "amount": "1000",
      "currency": "GBP"
    },
    "conversion_triggers": [
      {
        "trigger_id": "CN-1.TRIG.1",
        "nickname": "Converts on Maturity",
        "trigger_description": "The note shall convert on the date of maturity",
        "type": "AUTOMATIC_ON_DATE",
        "trigger_date": "2022-01-01",
        "conversion_right": {
          "type": "CONVERTIBLE_CONVERSION_RIGHT",
          "conversion_mechanism": {
            "type": "CONVERTIBLE_NOTE_CONVERSION",
            "interest_rates": [
              {
                "rate": "0.0899",
                "accrual_start_date": "2021-01-01"
              }
            ],
            "day_count_convention": "ACTUAL_365",
            "interest_payout": "DEFERRED",
            "interest_accrual_period": "MONTHLY",
            "compounding_type": "COMPOUNDING"
          },
          "converts_to_future_round": true
        }
      }
    ],
    "seniority": 1
  },
  {
    "id": "test-convertible-custom-conversion-issuance-minimal",
    "object_type": "TX_CONVERTIBLE_ISSUANCE",
    "investment_amount": {
      "amount": "1000",
      "currency": "GBP"
    },
    "convertible_type": "NOTE",
    "conversion_triggers": [
      {
        "trigger_id": "CN-1.TRIG.1",
        "nickname": "Converts on Maturity",
        "trigger_description": "The note shall convert on the date of maturity",
        "type": "AUTOMATIC_ON_DATE",
        "trigger_date": "2022-01-01",
        "conversion_right": {
          "type": "CONVERTIBLE_CONVERSION_RIGHT",
          "conversion_mechanism": {
            "type": "CONVERTIBLE_NOTE_CONVERSION",
            "interest_rates": [
              {
                "rate": "0.08",
                "accrual_start_date": "2021-01-01",
                "accrual_end_date": "2023-12-31"
              }
            ],
            "day_count_convention": "ACTUAL_365",
            "interest_payout": "DEFERRED",
            "interest_accrual_period": "MONTHLY",
            "compounding_type": "COMPOUNDING"
          },
          "converts_to_future_round": true
        }
      }
    ],
    "security_id": "con_123456",
    "date": "1978-05-27",
    "security_law_exemptions": [],
    "board_approval_date": "2022-01-01",
    "stakeholder_id": "stk_567890",
    "custom_id": "CN-1",
    "seniority": 1
  },
  {
    "object_type": "TX_CONVERTIBLE_ISSUANCE",
    "id": "test-convertible-issuance-all-fields",
    "security_id": "con_123456",
    "date": "1978-05-27",
    "security_law_exemptions": [
      {
        "description": "Exemption",
        "jurisdiction": "US"
      }
    ],
    "board_approval_date": "2022-01-01",
    "stakeholder_id": "stk_567890",
    "consideration_text": "3.50 USD",
    "custom_id": "CN-1",
    "convertible_type": "SAFE",
    "investment_amount": {
      "amount": "1000",
      "currency": "GBP"
    },
    "conversion_triggers": [
      {
        "trigger_id": "CN-1.TRIG.1",
        "nickname": "Converts on Maturity",
        "trigger_description": "The note shall convert on the date of maturity",
        "type": "AUTOMATIC_ON_DATE",
        "trigger_date": "2022-01-01",
        "conversion_right": {
          "type": "CONVERTIBLE_CONVERSION_RIGHT",
          "conversion_mechanism": {
            "type": "CONVERTIBLE_NOTE_CONVERSION",
            "interest_rates": [
              {
                "rate": "0.0115",
                "accrual_start_date": "2021-01-01"
              },
              {
                "rate": "0.0135",
                "accrual_start_date": "2022-01-01"
              },
              {
                "rate": "0.0155",
                "accrual_start_date": "2023-01-01",
                "accrual_end_date": "2023-12-31"
              }
            ],
            "day_count_convention": "ACTUAL_365",
            "interest_payout": "DEFERRED",
            "interest_accrual_period": "MONTHLY",
            "compounding_type": "COMPOUNDING"
          },
          "converts_to_future_round": true
        }
      }
    ],
    "seniority": 1,
    "pro_rata": "2500",
    "has_side_letters": true,
    "comments": [
      "comment-one",
      "comment-two",
      "..."
    ]
  },
  {
    "object_type": "TX_CONVERTIBLE_ISSUANCE",
    "id": "test-safe-issuance-all-fields",
    "security_id": "safe_123456",
    "date": "1978-05-27",
    "security_law_exemptions": [
      {
        "description": "Exemption",
        "jurisdiction": "US"
      }
    ],
    "board_approval_date": "2022-01-01",
    "stakeholder_id": "stk_567890",
    "consideration_text": "1000.0 USD",
    "custom_id": "SAFE-1",
    "convertible_type": "SAFE",
    "investment_amount": {
      "amount": "1000",
      "currency": "USD"
    },
    "conversion_triggers": [
      {
        "trigger_id": "CN-1.TRIG.1",
        "nickname": "Next Financing",
        "trigger_description": "Conversion at Next Equity Financing",
        "type": "AUTOMATIC_ON_CONDITION",
        "trigger_condition": "SAFE shall convert upon completion of next equity financing (as defined in the instrument)",
        "conversion_right": {
          "type": "CONVERTIBLE_CONVERSION_RIGHT",
          "conversion_mechanism": {
            "type": "SAFE_CONVERSION",
            "conversion_timing": "PRE_MONEY",
            "conversion_mfn": false
          },
          "converts_to_future_round": true
        }
      }
    ],
    "seniority": 1,
    "pro_rata": "2500",
    "has_side_letters": false,
    "comments": [
      "comment-one",
      "comment-two",
      "..."
    ]
  },
  {
    "object_type": "TX_CONVERTIBLE_ISSUANCE",
    "id": "test-safe-issuance-with-vesting-terms",
    "security_id": "safe_vesting_terms_1",
    "date": "2021-03-01",
    "security_law_exemptions": [],
    "board_approval_date": "2021-02-15",
    "stakeholder_id": "d6c49a5a-257d-4b41-9f1d-073a77dfe719",
    "consideration_text": "Advisory services",
    "custom_id": "SAFE-ADV-1",
    "convertible_type": "SAFE",
    "investment_amount": {
      "amount": "48000",
      "currency": "USD"
    },
    "conversion_triggers": [
      {
        "trigger_id": "SAFE-ADV-1.TRIG.1",
        "nickname": "Next Financing",
        "trigger_description": "Conversion at Next Equity Financing",
        "type": "AUTOMATIC_ON_CONDITION",
        "trigger_condition": "SAFE shall convert upon completion of next equity financing (as defined in the instrument)",
        "conversion_right": {
          "type": "CONVERTIBLE_CONVERSION_RIGHT",
          "conversion_mechanism": {
            "type": "SAFE_CONVERSION",
            "conversion_timing": "PRE_MONEY",
            "conversion_mfn": false
          },
          "converts_to_future_round": true
        }
      }
    ],
    "seniority": 1,
    "vesting_terms_id": "4yr-1yr-cliff-schedule",
    "comments": [
      "At the one-year cliff, 12/48 of USD 48,000 vests. That is USD 12,000."
    ]
  },
  {
    "object_type": "TX_CONVERTIBLE_ISSUANCE",
    "id": "test-safe-issuance-with-vestings",
    "security_id": "safe_vestings_1",
    "date": "2021-03-01",
    "security_law_exemptions": [],
    "board_approval_date": "2021-02-15",
    "stakeholder_id": "d6c49a5a-257d-4b41-9f1d-073a77dfe719",
    "consideration_text": "Advisory services",
    "custom_id": "SAFE-ADV-2",
    "convertible_type": "SAFE",
    "investment_amount": {
      "amount": "48000",
      "currency": "USD"
    },
    "conversion_triggers": [
      {
        "trigger_id": "SAFE-ADV-2.TRIG.1",
        "nickname": "Next Financing",
        "trigger_description": "Conversion at Next Equity Financing",
        "type": "AUTOMATIC_ON_CONDITION",
        "trigger_condition": "SAFE shall convert upon completion of next equity financing (as defined in the instrument)",
        "conversion_right": {
          "type": "CONVERTIBLE_CONVERSION_RIGHT",
          "conversion_mechanism": {
            "type": "SAFE_CONVERSION",
            "conversion_timing": "PRE_MONEY",
            "conversion_mfn": false
          },
          "converts_to_future_round": true
        }
      }
    ],
    "seniority": 1,
    "vestings": [
      {
        "date": "2021-06-01",
        "amount": "12000"
      },
      {
        "date": "2021-09-01",
        "amount": "12000"
      },
      {
        "date": "2021-12-01",
        "amount": "12000"
      },
      {
        "date": "2022-03-01",
        "amount": "12000"
      }
    ],
    "comments": [
      "USD 12,000 vests each quarter for four quarters."
    ]
  },
  {
    "object_type": "TX_CONVERTIBLE_ISSUANCE",
    "id": "test-advisor-safe-issuance",
    "security_id": "advisor-safe",
    "date": "2021-03-01",
    "security_law_exemptions": [],
    "stakeholder_id": "d6c49a5a-257d-4b41-9f1d-073a77dfe719",
    "consideration_text": "Advisory services",
    "custom_id": "SAFE-ADV-3",
    "convertible_type": "SAFE",
    "investment_amount": {
      "amount": "0",
      "currency": "USD"
    },
    "conversion_triggers": [
      {
        "trigger_id": "SAFE-ADV-3.TRIG.1",
        "type": "AUTOMATIC_ON_CONDITION",
        "trigger_condition": "Closing of the next equity financing",
        "conversion_right": {
          "type": "CONVERTIBLE_CONVERSION_RIGHT",
          "conversion_mechanism": {
            "type": "FIXED_PERCENT_OF_CAPITALIZATION_CONVERSION",
            "converts_to_percent": "0.01",
            "capitalization_definition": "Fully diluted capitalization immediately before the financing"
          },
          "converts_to_future_round": true
        }
      }
    ],
    "seniority": 1,
    "vesting_terms_id": "advisor-safe-schedule"
  },
  {
    "object_type": "TX_CONVERTIBLE_ISSUANCE",
    "id": "test-advisor-safe-balance",
    "security_id": "advisor-safe-balance",
    "date": "2022-03-15",
    "security_law_exemptions": [],
    "stakeholder_id": "d6c49a5a-257d-4b41-9f1d-073a77dfe719",
    "consideration_text": "Advisory services",
    "custom_id": "SAFE-ADV-3-B",
    "convertible_type": "SAFE",
    "investment_amount": {
      "amount": "0",
      "currency": "USD"
    },
    "conversion_triggers": [
      {
        "trigger_id": "SAFE-ADV-3-B.TRIG.1",
        "type": "AUTOMATIC_ON_CONDITION",
        "trigger_condition": "Closing of the next equity financing",
        "conversion_right": {
          "type": "CONVERTIBLE_CONVERSION_RIGHT",
          "conversion_mechanism": {
            "type": "FIXED_PERCENT_OF_CAPITALIZATION_CONVERSION",
            "converts_to_percent": "0.00625",
            "capitalization_definition": "Fully diluted capitalization immediately before the financing"
          },
          "converts_to_future_round": true
        }
      }
    ],
    "seniority": 1
  },
  {
    "object_type": "TX_CONVERTIBLE_ISSUANCE",
    "id": "test-fixed-share-right-issuance",
    "security_id": "fixed-share-right",
    "date": "2021-03-01",
    "security_law_exemptions": [],
    "stakeholder_id": "stakeholder-sample-individual-all-fields",
    "consideration_text": "Consulting services",
    "custom_id": "CS-R-1",
    "convertible_type": "CONVERTIBLE_SECURITY",
    "investment_amount": {
      "amount": "0",
      "currency": "USD"
    },
    "conversion_triggers": [
      {
        "trigger_id": "CS-R-1.TRIG.1",
        "type": "AUTOMATIC_ON_DATE",
        "trigger_date": "2023-03-01",
        "conversion_right": {
          "type": "CONVERTIBLE_CONVERSION_RIGHT",
          "conversion_mechanism": {
            "type": "FIXED_AMOUNT_CONVERSION",
            "converts_to_quantity": "10000"
          },
          "converts_to_stock_class_id": "8d8371e8-d41d-4a49-9f42-b91758fd155d"
        }
      }
    ],
    "seniority": 1
  },
  {
    "object_type": "TX_CONVERTIBLE_ISSUANCE",
    "id": "test-fixed-share-transferred-issuance",
    "security_id": "fixed-share-transferred",
    "date": "2022-03-18",
    "security_law_exemptions": [],
    "stakeholder_id": "stakeholder-sample-institution-all-fields",
    "custom_id": "CS-R-2",
    "convertible_type": "CONVERTIBLE_SECURITY",
    "investment_amount": {
      "amount": "0",
      "currency": "USD"
    },
    "conversion_triggers": [
      {
        "trigger_id": "CS-R-2.TRIG.1",
        "type": "AUTOMATIC_ON_DATE",
        "trigger_date": "2023-03-01",
        "conversion_right": {
          "type": "CONVERTIBLE_CONVERSION_RIGHT",
          "conversion_mechanism": {
            "type": "FIXED_AMOUNT_CONVERSION",
            "converts_to_quantity": "2500"
          },
          "converts_to_stock_class_id": "8d8371e8-d41d-4a49-9f42-b91758fd155d"
        }
      }
    ],
    "seniority": 1
  },
  {
    "object_type": "TX_CONVERTIBLE_ISSUANCE",
    "id": "test-fixed-share-balance-issuance",
    "security_id": "fixed-share-balance",
    "date": "2022-03-18",
    "security_law_exemptions": [],
    "stakeholder_id": "stakeholder-sample-individual-all-fields",
    "custom_id": "CS-R-3",
    "convertible_type": "CONVERTIBLE_SECURITY",
    "investment_amount": {
      "amount": "0",
      "currency": "USD"
    },
    "conversion_triggers": [
      {
        "trigger_id": "CS-R-3.TRIG.1",
        "type": "AUTOMATIC_ON_DATE",
        "trigger_date": "2023-03-01",
        "conversion_right": {
          "type": "CONVERTIBLE_CONVERSION_RIGHT",
          "conversion_mechanism": {
            "type": "FIXED_AMOUNT_CONVERSION",
            "converts_to_quantity": "7500"
          },
          "converts_to_stock_class_id": "8d8371e8-d41d-4a49-9f42-b91758fd155d"
        }
      }
    ],
    "seniority": 1
  }
]
```

Copyright © 2026 Open Cap Table Coalition.
