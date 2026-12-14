# Issuing and Converting Convertibles

A convertible, such as a SAFE or a convertible note, is an investment made now that becomes stock
later, usually in the company's next priced financing. In this walkthrough Aperture Science, Inc.
sells a SAFE that can convert into preferred stock or into Common Stock, depending on what happens
first. Then a Series A financing closes, and the SAFE converts into Series A Preferred Stock.

We'll build on the cap table from the [warrants tutorial](../warrants/Warrants.md), adding each
record with the OCF command line tool.

## Before you start

From the root of this repository, build the command line tool and point `ocf` at it and at this
checkout's schemas, then copy the warrants tutorial's package to work on:

```sh
(cd packages/cli && npm ci && npm run build)
alias ocf="node \"$PWD/packages/cli/cli.mjs\" --schema-dir \"$PWD/schema\""
cp -r docs/tutorials/warrants/samples ./aperture
```

## How OCF describes a conversion

A convertible says what it can become in the same three nested parts as a warrant (see
[the warrants tutorial](../warrants/Warrants.md#how-ocf-describes-what-a-warrant-can-become)):

1. A **trigger** says _when_ it converts. A convertible lists at least one in `conversion_triggers`,
   each with a `trigger_id` and a
   [`type`](../../schema_markdown/schema/enums/ConversionTriggerType.md).
2. Each trigger holds a **conversion right**, which says _what_ it converts into. A convertible uses
   a
   [`CONVERTIBLE_CONVERSION_RIGHT`](../../schema_markdown/schema/types/conversion_rights/ConvertibleConversionRight.md),
   which names an existing stock class in `converts_to_stock_class_id` or sets
   `converts_to_future_round` to `true`.
3. Each right holds a **conversion mechanism**, which says _how much_ stock. A convertible's right
   can use the terms of a SAFE (`SAFE_CONVERSION`) or of a convertible note
   (`CONVERTIBLE_NOTE_CONVERSION`), a percentage of the company's capitalization
   (`FIXED_PERCENT_OF_CAPITALIZATION_CONVERSION`), a fixed number of shares
   (`FIXED_AMOUNT_CONVERSION`), or terms written out in words (`CUSTOM_CONVERSION`).

As with a warrant, give each right its `type`: without it, a right with a fixed amount, fixed
percentage or custom mechanism matches more than one right schema and fails validation.

## Add the investor

```sh
ocf add ./aperture STAKEHOLDER --in - <<'EOF'
{
  "id": "lakeshore-ventures",
  "name": { "legal_name": "Lakeshore Ventures Fund I, LP" },
  "stakeholder_type": "INSTITUTION"
}
EOF
```

## Issue a SAFE

Lakeshore Ventures invests $250,000 in a post-money SAFE with a $10,000,000 valuation cap and no
discount. That is a
[`TX_CONVERTIBLE_ISSUANCE`](../../schema_markdown/schema/objects/transactions/issuance/ConvertibleIssuance.md)
with two triggers:

```sh
ocf add ./aperture TX_CONVERTIBLE_ISSUANCE --in - <<'EOF'
{
  "id": "issue-safe-1",
  "security_id": "safe-1",
  "date": "2024-07-01",
  "custom_id": "SAFE-1",
  "stakeholder_id": "lakeshore-ventures",
  "board_approval_date": "2024-06-28",
  "security_law_exemptions": [
    { "description": "Rule 506(b)", "jurisdiction": "US" }
  ],
  "convertible_type": "SAFE",
  "investment_amount": { "amount": "250000.00", "currency": "USD" },
  "seniority": 1,
  "conversion_triggers": [
    {
      "trigger_id": "safe-1-equity-financing",
      "nickname": "Equity Financing",
      "trigger_description": "The SAFE converts into the preferred stock sold in the Company's next Equity Financing.",
      "type": "AUTOMATIC_ON_CONDITION",
      "trigger_condition": "The Company sells its preferred stock at a fixed valuation in a transaction whose main purpose is raising capital (an \"Equity Financing\").",
      "conversion_right": {
        "type": "CONVERTIBLE_CONVERSION_RIGHT",
        "conversion_mechanism": {
          "type": "SAFE_CONVERSION",
          "conversion_mfn": false,
          "conversion_timing": "POST_MONEY",
          "conversion_valuation_cap": { "amount": "10000000.00", "currency": "USD" }
        },
        "converts_to_future_round": true
      }
    },
    {
      "trigger_id": "safe-1-liquidity-event",
      "nickname": "Liquidity Event",
      "trigger_description": "If the Company is acquired or goes public before an Equity Financing, the holder receives the greater of its purchase amount and the value of the Common Stock its purchase amount buys at the valuation cap.",
      "type": "AUTOMATIC_ON_CONDITION",
      "trigger_condition": "A change of control of the Company, or its initial public offering, before an Equity Financing (a \"Liquidity Event\").",
      "conversion_right": {
        "type": "CONVERTIBLE_CONVERSION_RIGHT",
        "conversion_mechanism": {
          "type": "SAFE_CONVERSION",
          "conversion_mfn": false,
          "conversion_timing": "POST_MONEY",
          "conversion_valuation_cap": { "amount": "10000000.00", "currency": "USD" },
          "exit_multiple": { "numerator": "1", "denominator": "1" }
        },
        "converts_to_stock_class_id": "e1d930f7-592d-4414-a3ab-a78fe4b932d1"
      }
    }
  ]
}
EOF
```

The issuance itself says what kind of convertible this is (`convertible_type`), how much was
invested (`investment_amount`) and where it ranks against Aperture's other convertibles
(`seniority`, where 1 is the most senior). The SAFE's terms are in its two triggers, which convert
it into different stock:

-   **Into preferred stock, in a financing.** The first trigger is
    [`AUTOMATIC_ON_CONDITION`](../../schema_markdown/schema/types/conversion_triggers/AutomaticConversionOnConditionTrigger.md):
    when the condition in `trigger_condition` is met, the SAFE converts without the holder doing
    anything. Its right sets `converts_to_future_round`, because the preferred stock will be created
    in the financing. Its
    [`SAFE_CONVERSION`](../../schema_markdown/schema/types/conversion_mechanisms/SAFEConversionMechanism.md)
    mechanism holds the terms that set the number of shares: the valuation cap, that the SAFE is
    post-money (`conversion_timing`), and that it has no most favored nation clause
    (`conversion_mfn`, which is required). A SAFE with a discount would add `conversion_discount`,
    such as `"0.20"` for 20%.
-   **Into Common Stock, in a liquidity event.** The second trigger is also automatic, on a
    different condition. Its right names the Common Stock class in `converts_to_stock_class_id`. Its
    mechanism has the same cap, and `exit_multiple`, which the schema describes as being for
    calculating cash proceeds in a liquidity event; here it is 1×, the purchase amount.

Whichever condition is met first decides which right applies, and the conversion will name that
trigger by its `trigger_id`.

## Close a Series A

On February 3, 2025, Granite Peak Partners leads Aperture's Series A, buying 2,500,000 shares of a
new class, Series A Preferred Stock, at $2.00 a share. First the investor and the class:

```sh
ocf add ./aperture STAKEHOLDER --in - <<'EOF'
{
  "id": "granite-peak",
  "name": { "legal_name": "Granite Peak Partners II, LP" },
  "stakeholder_type": "INSTITUTION"
}
EOF
ocf add ./aperture STOCK_CLASS --in - <<'EOF'
{
  "id": "series-a-preferred",
  "name": "Series A Preferred Stock",
  "class_type": "PREFERRED",
  "default_id_prefix": "PA-",
  "initial_shares_authorized": "5000000",
  "board_approval_date": "2025-01-27",
  "votes_per_share": "1",
  "seniority": "3",
  "price_per_share": { "amount": "2.00", "currency": "USD" },
  "conversion_rights": [
    {
      "type": "STOCK_CLASS_CONVERSION_RIGHT",
      "conversion_mechanism": {
        "type": "RATIO_CONVERSION",
        "ratio": { "numerator": "1", "denominator": "1" },
        "conversion_price": { "amount": "2.00", "currency": "USD" },
        "rounding_type": "NORMAL"
      },
      "converts_to_stock_class_id": "e1d930f7-592d-4414-a3ab-a78fe4b932d1"
    }
  ]
}
EOF
```

The class's `conversion_rights` use the same parts as the SAFE's: a
[`STOCK_CLASS_CONVERSION_RIGHT`](../../schema_markdown/schema/types/conversion_rights/StockClassConversionRight.md)
into Common Stock, with a
[`RATIO_CONVERSION`](../../schema_markdown/schema/types/conversion_mechanisms/RatioConversionMechanism.md)
of one share of common for each share of preferred. A stock class's right has no trigger. A stock
class's `seniority` counts the other way from a convertible's: a class with a higher number is
repaid first, so Series A, at 3, ranks above the Preferred Shares (2) and Common Stock (1).

Then the shares Granite Peak buys:

```sh
ocf add ./aperture TX_STOCK_ISSUANCE --in - <<'EOF'
{
  "id": "issue-series-a-pa1",
  "security_id": "series-a-pa1",
  "date": "2025-02-03",
  "custom_id": "PA-1",
  "stakeholder_id": "granite-peak",
  "security_law_exemptions": [
    { "description": "Rule 506(b)", "jurisdiction": "US" }
  ],
  "stock_class_id": "series-a-preferred",
  "share_price": { "amount": "2.00", "currency": "USD" },
  "quantity": "2500000",
  "stock_legend_ids": ["650a3a80-868a-411b-b3c0-03ea6a1773ea"]
}
EOF
```

## Convert the SAFE

The Series A is an Equity Financing, so the SAFE's first trigger is met and it converts
automatically. Under a post-money SAFE, the conversion price is the valuation cap divided by the
company's capitalization as the SAFE defines it. Say that comes to $1.00 a share. That is below the
Series A price, so Lakeshore Ventures receives $250,000 ÷ $1.00 = 250,000 shares of Series A
Preferred Stock.

Converting takes two records, as exercising a warrant does. First the stock, under a new
`security_id`. It names no `stock_plan_id`: stock from converting a convertible does not come from a
plan.

```sh
ocf add ./aperture TX_STOCK_ISSUANCE --in - <<'EOF'
{
  "id": "issue-series-a-pa2",
  "security_id": "series-a-pa2",
  "date": "2025-02-03",
  "custom_id": "PA-2",
  "stakeholder_id": "lakeshore-ventures",
  "security_law_exemptions": [
    { "description": "Rule 506(b)", "jurisdiction": "US" }
  ],
  "stock_class_id": "series-a-preferred",
  "share_price": { "amount": "1.00", "currency": "USD" },
  "quantity": "250000",
  "stock_legend_ids": ["650a3a80-868a-411b-b3c0-03ea6a1773ea"]
}
EOF
```

Then the
[`TX_CONVERTIBLE_CONVERSION`](../../schema_markdown/schema/objects/transactions/conversion/ConvertibleConversion.md),
which links the SAFE to that stock:

```sh
ocf add ./aperture TX_CONVERTIBLE_CONVERSION --in - <<'EOF'
{
  "id": "convert-safe-1",
  "security_id": "safe-1",
  "date": "2025-02-03",
  "trigger_id": "safe-1-equity-financing",
  "reason_text": "Converted in the Series A Preferred financing",
  "resulting_security_ids": ["series-a-pa2"]
}
EOF
```

-   `security_id` is the SAFE's: the security being converted.
-   `trigger_id` is the trigger that was met, so a reader knows which right and mechanism applied.
-   `reason_text`, which is required, says why it converted.
-   `resulting_security_ids` lists the `security_id` of the stock issued for it.

A conversion is a [terminal transaction](../../explainers/TraversingTransactions.md): after it,
`safe-1` is no longer outstanding.

The Series A is also the Qualified Financing that Harbor Street's warrant W-2, from the warrants
tutorial, was waiting for. W-2 lets Harbor Street buy $250,000 of Series A Preferred Stock at the
investors' price, $2.00: 125,000 shares. If Harbor Street exercises it, record it as the warrants
tutorial records W-1's exercise, with new IDs: a `TX_STOCK_ISSUANCE` of 125,000 shares of
`series-a-preferred` to `harbor-street` at $2.00 a share, and a `TX_WARRANT_EXERCISE` of
`warrant-w2` under its `w2-next-financing` trigger, whose `resulting_security_ids` names that stock.
This tutorial leaves W-2 unexercised.

## Validate and bundle

`ocf add` leaves the manifest's `as_of` date alone. Set it to the date of the last transaction,
`"as_of": "2025-02-03"`, in `./aperture/Manifest.ocf.json`, then check the package:

```sh
ocf validate ./aperture
ocf list ./aperture --type STOCK_CLASS
```

`ocf validate` checks each record against its schema and each file against the checksum the manifest
lists for it. It does not check that the IDs a record names exist, or that the transactions are
possible: [OCF-Tools](https://github.com/Open-Cap-Table-Coalition/OCF-Tools) checks rules like that.

The finished package is in this tutorial's
[samples folder](https://github.com/Open-Cap-Table-Coalition/Open-Cap-Format-OCF/tree/main/docs/tutorials/convertibles/samples),
and zipped in
[convertibles_aperture_science_inc.ocf.zip](./convertibles_aperture_science_inc.ocf.zip).
