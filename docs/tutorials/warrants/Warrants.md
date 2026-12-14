# Issuing and Exercising Warrants

A warrant is the right to buy stock later, on terms fixed when the warrant is issued. In this
walkthrough, Aperture Science, Inc., the company from the earlier tutorials, issues two warrants:
one for a fixed number of shares of its Common Stock, and one for preferred stock in a financing
that has not happened yet. Then the holder of the first one exercises it.

We'll build on the cap table from the [options tutorial](../options/Options.md), adding each record
with the OCF command line tool, which checks it against its schema as it goes.

## Before you start

From the root of this repository, build the command line tool and point `ocf` at it and at this
checkout's schemas, then copy the options tutorial's package to work on:

```sh
(cd packages/cli && npm ci && npm run build)
alias ocf="node \"$PWD/packages/cli/cli.mjs\" --schema-dir \"$PWD/schema\""
cp -r docs/tutorials/options/samples ./aperture
ocf list ./aperture
```

`ocf list` prints the issuer and each record in the package: its object type, its `id` and the file
that holds it.

## How OCF describes what a warrant can become

OCF describes what a warrant, a convertible or a class of stock can turn into with three nested
parts (see [Conversions](../../explainers/Architecture.md#conversions)):

1. A **trigger** says _when_. A warrant lists its triggers in `exercise_triggers`. Each one has a
   `trigger_id` and a [`type`](../../schema_markdown/schema/enums/ConversionTriggerType.md): the
   warrant is exercised automatically or at the holder's election, on a date, within a range of
   dates, at will or when a condition is met.
2. Each trigger holds a **conversion right**, which says _what_ the warrant becomes. A warrant uses
   a
   [`WARRANT_CONVERSION_RIGHT`](../../schema_markdown/schema/types/conversion_rights/WarrantConversionRight.md).
   It names an existing stock class in `converts_to_stock_class_id`, or sets
   `converts_to_future_round` to `true` for stock of a round that has not happened yet.
3. Each right holds a **conversion mechanism**, which says _how many_ shares. A warrant's right can
   use a fixed number of shares (`FIXED_AMOUNT_CONVERSION`), a percentage of the company's
   capitalization (`FIXED_PERCENT_OF_CAPITALIZATION_CONVERSION`), a valuation
   (`VALUATION_BASED_CONVERSION`), the price per share of a future round (`PPS_BASED_CONVERSION`),
   or terms written out in words (`CUSTOM_CONVERSION`).

A warrant can have several triggers, each with its own right and mechanism, for example a right to
exercise at will and an automatic exercise just before an acquisition.

## Add the holders

Each warrant goes to a [Stakeholder](../../schema_markdown/schema/objects/Stakeholder.md). `ocf add`
reads the record from `--in`, here stdin, adds the `object_type`, checks the record and puts it in
`Stakeholders.ocf.json`:

```sh
ocf add ./aperture STAKEHOLDER --in - <<'EOF'
{
  "id": "ridgeline-capital",
  "name": { "legal_name": "Ridgeline Capital, LLC" },
  "stakeholder_type": "INSTITUTION"
}
EOF
```

Add Harbor Street Partners LP, with the `id` `harbor-street`, the same way.

## Issue a warrant for common stock

Ridgeline Capital pays $500 for a warrant to buy 50,000 shares of Common Stock at $0.10 a share, at
any time in the next ten years. That is a
[`TX_WARRANT_ISSUANCE`](../../schema_markdown/schema/objects/transactions/issuance/WarrantIssuance.md):

```sh
ocf add ./aperture TX_WARRANT_ISSUANCE --in - <<'EOF'
{
  "id": "issue-warrant-w1",
  "security_id": "warrant-w1",
  "date": "2024-03-01",
  "custom_id": "W-1",
  "stakeholder_id": "ridgeline-capital",
  "board_approval_date": "2024-02-26",
  "security_law_exemptions": [
    { "description": "Section 4(a)(2)", "jurisdiction": "US" }
  ],
  "quantity": "50000",
  "quantity_source": "INSTRUMENT_FIXED",
  "exercise_price": { "amount": "0.10", "currency": "USD" },
  "purchase_price": { "amount": "500.00", "currency": "USD" },
  "warrant_expiration_date": "2034-03-01",
  "exercise_triggers": [
    {
      "trigger_id": "w1-exercise-period",
      "nickname": "Exercisable for ten years",
      "trigger_description": "The holder may exercise this warrant at any time from its issue date until March 1, 2034.",
      "type": "ELECTIVE_IN_RANGE",
      "start_date": "2024-03-01",
      "end_date": "2034-03-01",
      "conversion_right": {
        "type": "WARRANT_CONVERSION_RIGHT",
        "conversion_mechanism": {
          "type": "FIXED_AMOUNT_CONVERSION",
          "converts_to_quantity": "50000"
        },
        "converts_to_stock_class_id": "e1d930f7-592d-4414-a3ab-a78fe4b932d1"
      }
    }
  ]
}
EOF
```

Reading the trigger from the outside in:

-   **When:** an
    [`ELECTIVE_IN_RANGE`](../../schema_markdown/schema/types/conversion_triggers/ElectiveConversionInDateRangeTrigger.md)
    trigger lets the holder choose to exercise between `start_date` and `end_date`, both included.
    The exercise will name this trigger by its `trigger_id`.
-   **What:** the right converts into the stock class `e1d930f7-…`, Common Stock.
-   **How many:** a
    [`FIXED_AMOUNT_CONVERSION`](../../schema_markdown/schema/types/conversion_mechanisms/FixedAmountConversionMechanism.md)
    of 50,000 shares.

Give the right its `type`, even though the schema does not require it. A right with a fixed amount
mechanism and no `type` matches the schema of both the warrant right and the convertible right, and
fails validation with `must match exactly one schema in oneOf`.

The rest of the issuance describes the warrant itself. `purchase_price` is what Ridgeline paid for
the warrant; `exercise_price` is what it will pay for each share. `quantity` is the number of shares
the warrant can be exercised for, and `quantity_source` says it is fixed by the instrument.

### Or answer questions

Without `--in`, `ocf add` asks for each field the schema requires, then offers the optional ones.
Where a field can take one of several shapes, it lists them, so you build the trigger, the right and
the mechanism by choosing from what the schema allows. Here is part of that session for the same
warrant:

```text
/exercise_triggers how many items? 1
/exercise_triggers/0:
  1) AUTOMATIC_ON_CONDITION
  2) AUTOMATIC_ON_DATE
  3) ELECTIVE_AT_WILL
  4) ELECTIVE_IN_RANGE
  5) ELECTIVE_ON_CONDITION
  6) UNSPECIFIED
Choose 1-6: 4
/exercise_triggers/0/trigger_id: w1-exercise-period
/exercise_triggers/0/conversion_right:
  1) CONVERTIBLE_CONVERSION_RIGHT
  2) WARRANT_CONVERSION_RIGHT
  3) STOCK_CLASS_CONVERSION_RIGHT
Choose 1-3: 2
/exercise_triggers/0/conversion_right/conversion_mechanism:
  1) CUSTOM_CONVERSION
  2) FIXED_PERCENT_OF_CAPITALIZATION_CONVERSION
  3) FIXED_AMOUNT_CONVERSION
  4) VALUATION_BASED_CONVERSION
  5) PPS_BASED_CONVERSION
Choose 1-5: 3
/exercise_triggers/0/conversion_right/conversion_mechanism/converts_to_quantity: 50000
/exercise_triggers/0/conversion_right add an optional field (converts_to_future_round, converts_to_stock_class_id), or Enter to finish: converts_to_stock_class_id
/exercise_triggers/0/conversion_right/converts_to_stock_class_id: e1d930f7-592d-4414-a3ab-a78fe4b932d1
```

## Issue a warrant for preferred stock in a future round

Harbor Street Partners pays $1,000 for a warrant to buy $250,000 of the preferred stock Aperture
sells in its next financing of at least $5,000,000, at the price the investors in that financing
pay. Neither the stock class nor the number of shares exists yet:

```sh
ocf add ./aperture TX_WARRANT_ISSUANCE --in - <<'EOF'
{
  "id": "issue-warrant-w2",
  "security_id": "warrant-w2",
  "date": "2024-04-15",
  "custom_id": "W-2",
  "stakeholder_id": "harbor-street",
  "board_approval_date": "2024-04-10",
  "security_law_exemptions": [
    { "description": "Section 4(a)(2)", "jurisdiction": "US" }
  ],
  "purchase_price": { "amount": "1000.00", "currency": "USD" },
  "warrant_expiration_date": "2029-04-15",
  "exercise_triggers": [
    {
      "trigger_id": "w2-next-financing",
      "nickname": "Exercisable at the next preferred financing",
      "trigger_description": "Once the Company closes a Qualified Financing, the holder may buy $250,000 of the preferred stock sold in it, at the price the investors pay.",
      "type": "ELECTIVE_ON_CONDITION",
      "trigger_condition": "The closing of the Company's next sale of its preferred stock with gross proceeds of at least $5,000,000 (a \"Qualified Financing\").",
      "conversion_right": {
        "type": "WARRANT_CONVERSION_RIGHT",
        "conversion_mechanism": {
          "type": "PPS_BASED_CONVERSION",
          "description": "The holder may purchase the number of shares of the preferred stock sold in the Qualified Financing equal to $250,000 divided by the price per share paid by investors in the Qualified Financing.",
          "discount": false
        },
        "converts_to_future_round": true
      }
    }
  ]
}
EOF
```

This time:

-   **When:** an
    [`ELECTIVE_ON_CONDITION`](../../schema_markdown/schema/types/conversion_triggers/ElectiveConversionOnConditionTrigger.md)
    trigger. `trigger_condition` holds the condition, ideally in the instrument's own words.
-   **What:** `converts_to_future_round` is `true`, and there is no `converts_to_stock_class_id`,
    because the stock class will be created in the financing.
-   **How many:** a
    [`PPS_BASED_CONVERSION`](../../schema_markdown/schema/types/conversion_mechanisms/SharePriceBasedConversionMechanism.md):
    the number of shares depends on the price per share of that financing. `discount` is `false`
    because the holder pays the same price as the investors. A warrant priced at a discount would
    set `discount` to `true` and give either `discount_percentage` or `discount_amount`.

The issuance has no `quantity` and no `exercise_price`: both are optional, so a warrant whose number
of shares and price are set by a later financing leaves them out.

A warrant for a fixed number of shares of the existing Preferred Shares class would look like the
first warrant, with that class's `id` in `converts_to_stock_class_id`.

## Exercise the common warrant

On June 3, 2024, Ridgeline Capital pays the $5,000 exercise price and exercises all of W-1. As with
the option exercise in the options tutorial, this takes two records. First, the 50,000 shares of
Common Stock that Ridgeline receives, under a new `security_id`:

```sh
ocf add ./aperture TX_STOCK_ISSUANCE --in - <<'EOF'
{
  "id": "issue-common-on-exercise-w1",
  "security_id": "common-c2",
  "date": "2024-06-03",
  "custom_id": "C-2",
  "stakeholder_id": "ridgeline-capital",
  "security_law_exemptions": [
    { "description": "Section 4(a)(2)", "jurisdiction": "US" }
  ],
  "stock_class_id": "e1d930f7-592d-4414-a3ab-a78fe4b932d1",
  "share_price": { "amount": "0.10", "currency": "USD" },
  "quantity": "50000",
  "stock_legend_ids": ["650a3a80-868a-411b-b3c0-03ea6a1773ea"]
}
EOF
```

Then the
[`TX_WARRANT_EXERCISE`](../../schema_markdown/schema/objects/transactions/exercise/WarrantExercise.md),
which links the warrant to that stock:

```sh
ocf add ./aperture TX_WARRANT_EXERCISE --in - <<'EOF'
{
  "id": "exercise-w1",
  "security_id": "warrant-w1",
  "date": "2024-06-03",
  "trigger_id": "w1-exercise-period",
  "resulting_security_ids": ["common-c2"],
  "consideration_text": "5,000.00 USD exercise price, paid by wire"
}
EOF
```

-   `security_id` is the warrant's: the security being exercised.
-   `trigger_id` is the trigger the holder exercised under, from the warrant's `exercise_triggers`.
-   `resulting_security_ids` lists the `security_id` of the stock issued for it.

An exercise is a [terminal transaction](../../explainers/TraversingTransactions.md): after it,
`warrant-w1` is no longer outstanding. A warrant exercise has no `quantity` and no
`balance_security_id`, so this tutorial exercises the whole warrant.

## Validate and bundle

`ocf add` leaves the manifest's `as_of` date alone. Set it to the date of the last transaction,
`"as_of": "2024-06-03"`, in `./aperture/Manifest.ocf.json`, then check the package:

```sh
ocf validate ./aperture
ocf list ./aperture --type TX_WARRANT_ISSUANCE
```

`ocf validate` checks each record against its schema and each file against the checksum the manifest
lists for it, which `ocf add` kept up to date. It does not check that the IDs a record names exist,
or that the transactions are possible:
[OCF-Tools](https://github.com/Open-Cap-Table-Coalition/OCF-Tools) checks rules like that.

The finished package is in this tutorial's
[samples folder](https://github.com/Open-Cap-Table-Coalition/Open-Cap-Format-OCF/tree/main/docs/tutorials/warrants/samples),
and zipped in [warrants_aperture_science_inc.ocf.zip](./warrants_aperture_science_inc.ocf.zip).
`ocf validate` and `ocf list` read the zip as they read the folder.
