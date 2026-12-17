# Issuing and Exercising Warrants

A warrant gives its holder the right to buy stock later. We'll extend the
[options tutorial](../options/Options.md) by issuing two warrants for Aperture Science, Inc.
Ridgeline Capital exercises W-1 for Common Stock. Harbor Street Partners holds W-2 until a future
financing sets the price of the preferred stock.

## How OCF describes what a warrant can become

Each entry in a warrant's `exercise_triggers` contains a `conversion_right`, which in turn contains
a `conversion_mechanism`. These [three parts](../../explainers/Architecture.md#conversions) answer
different questions.

| Part                                               | W-1                                 | W-2                                                    |
| -------------------------------------------------- | ----------------------------------- | ------------------------------------------------------ |
| [Trigger][trigger] — When can the holder exercise? | March 1, 2024 through March 1, 2034 | After a qualifying financing and before expiry         |
| [Right][right] — What does the holder receive?     | Common Stock                        | The round's preferred stock                            |
| Mechanism — How many shares?                       | [A fixed 50,000 shares][fixed]      | [$250,000 divided by the round's price per share][pps] |

[trigger]: ../../schema_markdown/schema/enums/ConversionTriggerType.md
[right]: ../../schema_markdown/schema/types/conversion_rights/WarrantConversionRight.md
[fixed]: ../../schema_markdown/schema/types/conversion_mechanisms/FixedAmountConversionMechanism.md
[pps]:
    ../../schema_markdown/schema/types/conversion_mechanisms/SharePriceBasedConversionMechanism.md

A warrant can have several triggers. Give each a distinct `trigger_id` so the exercise can identify
which terms applied.

## Prepare the package

Run the commands in one shell from the repository root with Node.js 22 or later, npm and `zip`. The
CLI build reads its bundled schemas from the `v1.2.0` Git tag. Use `--schema-dir ./schema` to select
the checkout's current OCF version, which matches the options
[manifest](../options/samples/Manifest.ocf.json).

```sh
(cd packages/cli && npm ci && npm run build)
ocf() { node packages/cli/cli.mjs --schema-dir ./schema "$@"; }
```

Start with a fresh copy of the options package. Set `as_of` to June 3, 2024, the date of the
exercise, because `ocf add` leaves the snapshot date unchanged. The `-j` flag puts
`Manifest.ocf.json` and the files it lists at the ZIP root.

```sh
options=docs/tutorials/options/samples
work=$(mktemp -d)
cp "$options"/*.ocf.json "$work/"
sed 's/"as_of": "[^"]*"/"as_of": "2024-06-03"/' "$options/Manifest.ocf.json" > "$work/Manifest.ocf.json"
zip -jX - "$work"/*.ocf.json > warrants.ocf.zip
ocf list warrants.ocf.zip
```

## Add the holders

Run each command once. `ocf add` reads a
[stakeholder](../../schema_markdown/schema/objects/Stakeholder.md) from standard input (`--in -`),
supplies `object_type` and validates the record. In this ZIP, it appends the record to
`Stakeholders.ocf.json` and updates the checksum in the manifest.

```sh
ocf add warrants.ocf.zip STAKEHOLDER --in - <<'EOF'
{
  "id": "ridgeline-capital",
  "name": { "legal_name": "Ridgeline Capital, LLC" },
  "stakeholder_type": "INSTITUTION"
}
EOF
```

```sh
ocf add warrants.ocf.zip STAKEHOLDER --in - <<'EOF'
{
  "id": "harbor-street",
  "name": { "legal_name": "Harbor Street Partners LP" },
  "stakeholder_type": "INSTITUTION"
}
EOF
```

## Issue W-1 for common stock

Ridgeline pays $500 for the warrant (`purchase_price`). It will pay another $0.10 per share
(`exercise_price`) if it exercises. Record both in a
[`TX_WARRANT_ISSUANCE`](../../schema_markdown/schema/objects/transactions/issuance/WarrantIssuance.md).

```sh
ocf add warrants.ocf.zip TX_WARRANT_ISSUANCE --in - <<'EOF'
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

[`ELECTIVE_IN_RANGE`](../../schema_markdown/schema/types/conversion_triggers/ElectiveExerciseInDateRangeTrigger.md)
lets Ridgeline choose any date in the range, including both endpoints. The right names the
[Common Stock class](./samples/StockClasses.ocf.json) by ID. The instrument fixes the share count,
so `quantity` and `converts_to_quantity` both say 50,000.

A warrant's triggers take only a warrant's right, so `"type": "WARRANT_CONVERSION_RIGHT"` is
optional. Writing it tells a reader which right this is without looking up the schema.

To enter W-1 interactively, use `ocf add warrants.ocf.zip TX_WARRANT_ISSUANCE` in place of the
command above. Choose `ELECTIVE_IN_RANGE` and `FIXED_AMOUNT_CONVERSION` when prompted for the
trigger and mechanism. `ocf add` fills in the right's `type`.

## Issue W-2 for preferred stock in a future round

Harbor Street pays $1,000 for the right to buy $250,000 of preferred stock at the next qualifying
financing's price. The financing must raise at least $5 million. At $2 per share, for example,
Harbor Street could buy 125,000 shares.

The round will determine both the exercise price and the share count. Omit the optional
`exercise_price` and `quantity` fields at issuance. Record the formula in the mechanism's
`description`.

```sh
ocf add warrants.ocf.zip TX_WARRANT_ISSUANCE --in - <<'EOF'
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
      "type": "ELECTIVE_ON_CONDITION",
      "trigger_condition": "The closing of the Company's next sale of its preferred stock with gross proceeds of at least $5,000,000 (a \"Qualified Financing\").",
      "conversion_right": {
        "type": "WARRANT_CONVERSION_RIGHT",
        "conversion_mechanism": {
          "type": "PPS_BASED_CONVERSION",
          "description": "Divide $250,000 by the price per preferred share paid by investors in the Qualified Financing.",
          "discount": false
        },
        "converts_to_future_round": true
      }
    }
  ]
}
EOF
```

[`ELECTIVE_ON_CONDITION`](../../schema_markdown/schema/types/conversion_triggers/ElectiveExerciseOnConditionTrigger.md)
lets Harbor Street decide whether to exercise once the condition is met. Set
`converts_to_future_round` to `true` and omit `converts_to_stock_class_id` because the new class has
no ID yet. With `discount` set to `false`, Harbor Street pays the investors' price.

## Exercise W-1 in full

On June 3, 2024, Ridgeline pays $5,000 for 50,000 shares at $0.10 each. Record the exercise in two
transactions. First,
[issue the stock](../../schema_markdown/schema/objects/transactions/issuance/StockIssuance.md) under
a new `security_id`. As in the options tutorial, this example uses the per-share price for
`cost_basis` and assumes no adjustments.

```sh
ocf add warrants.ocf.zip TX_STOCK_ISSUANCE --in - <<'EOF'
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
  "cost_basis": { "amount": "0.10", "currency": "USD" },
  "quantity": "50000",
  "stock_legend_ids": ["650a3a80-868a-411b-b3c0-03ea6a1773ea"]
}
EOF
```

Then record the
[`TX_WARRANT_EXERCISE`](../../schema_markdown/schema/objects/transactions/exercise/WarrantExercise.md).
Use W-1's `security_id` and `trigger_id`. In `resulting_security_ids`, list the new stock's
`security_id` (`common-c2`). The issuance transaction has its own `id`
(`issue-common-on-exercise-w1`).

```sh
ocf add warrants.ocf.zip TX_WARRANT_EXERCISE --in - <<'EOF'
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

This [terminal transaction](../../explainers/TraversingTransactions.md) ends W-1. A warrant exercise
has no `quantity` or `balance_security_id` field. W-2 remains outstanding.

## Check the result

```sh
ocf validate warrants.ocf.zip
ocf list warrants.ocf.zip --type TX_WARRANT_ISSUANCE
```

Validation checks the schemas and file checksums. For cross-record rules, see
[OCF-Tools](https://github.com/Open-Cap-Table-Coalition/OCF-Tools). The list shows both issuance
records, `issue-warrant-w1` and `issue-warrant-w2`, even though Ridgeline exercised W-1.

Compare your records with the [sample transactions](./samples/Transactions.ocf.json) or download the
[completed package](./warrants_aperture_science_inc.ocf.zip). Your `generated_at` timestamp will
differ, and differences in JSON formatting can change file checksums.
