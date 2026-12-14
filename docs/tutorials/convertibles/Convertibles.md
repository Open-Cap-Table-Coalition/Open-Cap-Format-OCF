# Issuing and converting a SAFE

On July 1, 2024, Lakeshore Ventures invests $250,000 in Aperture Science, Inc. In return, it
receives a simple agreement for future equity (SAFE). We'll add the investor and the SAFE to the
[warrants tutorial](../warrants/Warrants.md) package, then convert the SAFE into Series A Preferred
Stock when the financing closes.

## What can the SAFE become?

Each entry in `conversion_triggers` describes one way the SAFE can convert. The
[trigger](../../schema_markdown/schema/types/conversion_triggers/AutomaticConversionOnConditionTrigger.md)
says when conversion happens. Its
[conversion right](../../schema_markdown/schema/types/conversion_rights/ConvertibleConversionRight.md)
identifies the stock. The right's
[mechanism](../../schema_markdown/schema/types/conversion_mechanisms/SAFEConversionMechanism.md)
gives the terms for calculating how many shares Lakeshore receives.

-   **Equity financing first.** The SAFE automatically converts into the preferred stock sold in the
    round. Set `converts_to_future_round` to `true` because the class doesn't have an ID yet.
-   **Change of control or IPO first.** Lakeshore receives the greater of $250,000 in cash and the
    value of the Common Stock it would receive by converting at the valuation cap. This SAFE pays
    cash on a tie. Only a higher stock value triggers conversion. The right names the
    [existing Common Stock class](./samples/StockClasses.ocf.json) in `converts_to_stock_class_id`.

If those shares are worth $300,000, Lakeshore receives the shares. If they're worth $200,000,
Lakeshore receives $250,000 in cash. A cash payout does not trigger a stock conversion.

## Prepare the package

Run the commands in one shell from the repository root with Node.js 22 or later, npm and `zip`. The
CLI build reads the `v1.2.0` Git tag for its bundled schemas. Use `--schema-dir ./schema` to match
the current OCF version in the [warrants manifest](../warrants/samples/Manifest.ocf.json).

```sh
(cd packages/cli && npm ci && npm run build)
ocf() { node packages/cli/cli.mjs --schema-dir ./schema "$@"; }
```

Copy the warrants package and set `as_of` to February 3, 2025, the conversion date. The `-j` flag
puts `Manifest.ocf.json` and its listed files at the ZIP root. Each `ocf add` below updates the ZIP
and its checksums while leaving `as_of` unchanged.

```sh
warrants=docs/tutorials/warrants/samples
work=$(mktemp -d)
cp "$warrants"/*.ocf.json "$work/"
sed 's/"as_of": "[^"]*"/"as_of": "2025-02-03"/' "$warrants/Manifest.ocf.json" > "$work/Manifest.ocf.json"
zip -jX - "$work"/*.ocf.json > convertibles.ocf.zip
```

## Add the investor

Use the investor's `id` as the SAFE's `stakeholder_id`. The CLI reads one record from standard input
(`--in -`) and supplies its `object_type`.

```sh
ocf add convertibles.ocf.zip STAKEHOLDER --in - <<'EOF'
{
  "id": "lakeshore-ventures",
  "name": { "legal_name": "Lakeshore Ventures Fund I, LP" },
  "stakeholder_type": "INSTITUTION"
}
EOF
```

## Issue the SAFE

Record a
[`TX_CONVERTIBLE_ISSUANCE`](../../schema_markdown/schema/objects/transactions/issuance/ConvertibleIssuance.md).
For convertibles, `seniority` of 1 means highest priority. Both triggers use a post-money valuation
cap of $10 million, with no discount or most favored nation clause (`conversion_mfn` is required).

```sh
ocf add convertibles.ocf.zip TX_CONVERTIBLE_ISSUANCE --in - <<'EOF'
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
      "type": "AUTOMATIC_ON_CONDITION",
      "trigger_condition": "The next sale of preferred stock at a fixed valuation to raise capital occurs before a change of control or initial public offering.",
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
      "type": "AUTOMATIC_ON_CONDITION",
      "trigger_condition": "A change of control or initial public offering occurs before the next equity financing and the Common Stock issuable at the valuation cap is worth more than the purchase amount.",
      "trigger_description": "The holder receives Common Stock if it is worth more than the purchase amount. Otherwise the holder receives the purchase amount in cash.",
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

For `AUTOMATIC_ON_CONDITION`, put the full condition for receiving shares in `trigger_condition`.
The liquidity trigger's `trigger_description` explains the cash alternative. This example uses an
`exit_multiple` of 1/1 for a cash payment equal to the purchase amount.

## Close a Series A

On February 3, 2025, Granite Peak Partners buys 2,500,000 shares of Series A Preferred Stock at
$2.00 a share, raising $5 million for Aperture. Add the investor and the new stock class.

```sh
ocf add convertibles.ocf.zip STAKEHOLDER --in - <<'EOF'
{
  "id": "granite-peak",
  "name": { "legal_name": "Granite Peak Partners II, LP" },
  "stakeholder_type": "INSTITUTION"
}
EOF
ocf add convertibles.ocf.zip STOCK_CLASS --in - <<'EOF'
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

The class stores its
[`STOCK_CLASS_CONVERSION_RIGHT`](../../schema_markdown/schema/types/conversion_rights/StockClassConversionRight.md)
directly in `conversion_rights`, without a trigger. Its
[`RATIO_CONVERSION`](../../schema_markdown/schema/types/conversion_mechanisms/RatioConversionMechanism.md)
lets each Series A share convert into one share of Common Stock. For stock classes, higher
`seniority` means higher repayment priority. Series A (3) ranks ahead of Preferred Shares (2) and
Common Stock (1).

Issue the shares to Granite Peak.

```sh
ocf add convertibles.ocf.zip TX_STOCK_ISSUANCE --in - <<'EOF'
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

The Series A meets `safe-1-equity-financing`, so the SAFE converts automatically. For this example,
assume the $10 million cap divided by the capitalization defined in the SAFE gives a price of $1.00
per share. That's lower than the round's $2.00 price, so Lakeshore receives $250,000 ÷ $1.00 =
250,000 shares.

Record the conversion in two transactions. First, issue Lakeshore shares in the same Series A class
as Granite Peak, using the SAFE's price and a new `security_id`. Omit `stock_plan_id` because the
shares come from a SAFE conversion.

```sh
ocf add convertibles.ocf.zip TX_STOCK_ISSUANCE --in - <<'EOF'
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

Then link the SAFE to the new shares with a
[`TX_CONVERTIBLE_CONVERSION`](../../schema_markdown/schema/objects/transactions/conversion/ConvertibleConversion.md).
Use the SAFE's `security_id` and the `trigger_id` that selects the financing terms. Explain why it
converted in the required `reason_text`. In `resulting_security_ids`, use the new stock's
`security_id` (`series-a-pa2`). The issuance transaction has its own `id` (`issue-series-a-pa2`).

```sh
ocf add convertibles.ocf.zip TX_CONVERTIBLE_CONVERSION --in - <<'EOF'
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

This [terminal transaction](../../explainers/TraversingTransactions.md#terminal-transactions) ends
`safe-1`. The entire SAFE converts, so omit `balance_security_id`. We record the 250,000 shares in
the stock issuance's `quantity` and leave out the conversion's optional `quantity_converted`.

## What happens to W-2?

Granite Peak's $5 million meets
[W-2's financing threshold](../warrants/Warrants.md#issue-w-2-for-preferred-stock-in-a-future-round).
Harbor Street can choose whether to exercise. We leave W-2 outstanding.

To model an exercise at closing, date both transactions February 3, 2025 and give each a new `id`.
In a `TX_STOCK_ISSUANCE`, issue 125,000 shares of `series-a-preferred` to `harbor-street` at $2.00
each ($250,000 total) under a new `security_id`. List that ID in `resulting_security_ids` on the
`TX_WARRANT_EXERCISE` for `warrant-w2` with `trigger_id` set to `w2-next-financing`.

## Check the result

```sh
ocf validate convertibles.ocf.zip
ocf list convertibles.ocf.zip --type TX_CONVERTIBLE_ISSUANCE
ocf list convertibles.ocf.zip --type TX_CONVERTIBLE_CONVERSION
```

Validation checks the schemas and file checksums. The lists should show `issue-safe-1` and
`convert-safe-1` in `Transactions.ocf.json`. For cross-record rules, see
[OCF-Tools](https://github.com/Open-Cap-Table-Coalition/OCF-Tools).

Compare your records with the [sample transactions](./samples/Transactions.ocf.json) or download the
[completed package](./convertibles_aperture_science_inc.ocf.zip). Your `generated_at` timestamp will
differ, and JSON formatting can change file checksums.
