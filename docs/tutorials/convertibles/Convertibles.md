# Issuing a SAFE with two conversion triggers

On July 1, 2024, Lakeshore Ventures invests $250,000 in Aperture Science, Inc. In return, it
receives a simple agreement for future equity (SAFE). We'll add the investor and the SAFE to the
[warrants tutorial](../warrants/Warrants.md) package. This snapshot records the issuance. The SAFE
remains outstanding until a later event determines what Lakeshore receives.

## What can the SAFE become?

Each entry in `conversion_triggers` describes one way the SAFE can convert. The
[trigger](../../schema_markdown/schema/types/conversion_triggers/AutomaticConversionOnConditionTrigger.md)
says when conversion happens. Its
[conversion right](../../schema_markdown/schema/types/conversion_rights/ConvertibleConversionRight.md)
identifies the stock. The right's
[mechanism](../../schema_markdown/schema/types/conversion_mechanisms/SAFEConversionMechanism.md)
gives the terms for calculating how many shares Lakeshore receives. For example, at a conversion
price of $1 per share, $250,000 converts into 250,000 shares.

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

Copy the warrants package and set `as_of` to the issuance date. The `-j` flag puts
`Manifest.ocf.json` and its listed files at the ZIP root. Each `ocf add` below updates the ZIP and
its checksums while leaving `as_of` unchanged.

```sh
warrants=docs/tutorials/warrants/samples
work=$(mktemp -d)
cp "$warrants"/*.ocf.json "$work/"
sed 's/"as_of": "[^"]*"/"as_of": "2024-07-01"/' "$warrants/Manifest.ocf.json" > "$work/Manifest.ocf.json"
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

A later
[conversion](../../schema_markdown/schema/objects/transactions/conversion/ConvertibleConversion.md)
identifies the SAFE by its `security_id` (`safe-1`) and selects the applicable terms by
`trigger_id`.

## Check the result

```sh
ocf validate convertibles.ocf.zip
ocf list convertibles.ocf.zip --type TX_CONVERTIBLE_ISSUANCE
```

Validation checks the schemas and file checksums. The list should show `issue-safe-1` in
`Transactions.ocf.json`. For cross-record rules, see
[OCF-Tools](https://github.com/Open-Cap-Table-Coalition/OCF-Tools).

Compare your records with the [sample transactions](./samples/Transactions.ocf.json) or download the
[completed package](./convertibles_aperture_science_inc.ocf.zip).
