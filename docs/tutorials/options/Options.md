# Issuing Options

This walkthrough continues the [issuance quickstart](../quickstart/Issuance.md). We'll create a
stock plan for Aperture Science, Inc., grant an option to Jim Jangles and record a partial exercise.

## Create a Stock Plan

The quickstart defined only preferred shares. Our [stock classes](./samples/StockClasses.ocf.json)
now include Common Stock with 100,000,000 authorized shares. Add its ID to the
[stock plan](../../schema_markdown/schema/objects/StockPlan.md)'s `stock_class_ids` and reserve 10%
of those shares for the option pool.

```json
{
    "object_type": "STOCK_PLAN",
    "id": "257e5da9-5268-465c-84be-f6d4d4703a9b",
    "plan_name": "2023 Stock Incentive Plan",
    "board_approval_date": "2022-12-31",
    "initial_shares_reserved": "10000000.00",
    "default_cancellation_behavior": "RETURN_TO_POOL",
    "stock_class_ids": ["e1d930f7-592d-4414-a3ab-a78fe4b932d1"],
    "comments": ["Using new form of SOP released by Firm Y's benefits & comp team on 10/10/2021."]
}
```

The optional `default_cancellation_behavior` describes what happens to reserved shares when a grant
is cancelled. The plan can specify one of four defaults.

1. `RETURN_TO_POOL` - Shares return to the pool.
2. `HOLD_AS_CAPITAL_STOCK` - Shares are held by company as capital stock.
3. `RETIRE` - Shares are retired entirely.
4. `DEFINED_PER_PLAN_SECURITY` - Each grant specifies its own behavior.

## Create a Vesting Schedule

In order to issue an option, we're going to want to have some kind of vesting schedule. Let's create
a (re-usable) vesting object for a standard, four year, one-year cliff vesting schedule. Don't
worry, once you've created this once, you can re-use it on multiple options just by referencing its
object id.

You can refer to our detailed vesting guide for more thorough guidance on constructing vesting
schedules, but, for the purposes of this tutorial, here's what our vesting object should look like:

```json
{
    "id": "f58fa866-be71-4d79-b52a-ea5379a71551",
    "object_type": "VESTING_TERMS",
    "name": "Four Year / One Year Cliff",
    "description": "25% of the total number of shares shall vest on the one-year anniversary of this Agreement, and an additional 1/48th of the total number of Shares shall then vest on the corresponding day of each month thereafter, until all of the Shares have been released on the fourth anniversary of this Agreement.",
    "allocation_type": "CUMULATIVE_ROUNDING",
    "vesting_conditions": [
        {
            "id": "3010a0b6-b79f-45c8-9abe-68d827d4dfc9",
            "quantity": "0",
            "trigger": {
                "type": "VESTING_START_DATE"
            },
            "next_condition_ids": ["057d08c6-d7a8-4e0c-917c-bdf610651c25"]
        },
        {
            "id": "057d08c6-d7a8-4e0c-917c-bdf610651c25",
            "description": "25% payout at 1 year",
            "portion": {
                "numerator": "12",
                "denominator": "48"
            },
            "trigger": {
                "type": "VESTING_SCHEDULE_RELATIVE",
                "period": {
                    "length": 12,
                    "type": "MONTHS",
                    "occurrences": 1,
                    "day_of_month": "VESTING_START_DAY_OR_LAST_DAY_OF_MONTH"
                },
                "relative_to_condition_id": "3010a0b6-b79f-45c8-9abe-68d827d4dfc9"
            },
            "next_condition_ids": ["f8a04380-114a-467a-8d08-e58cf31a9cb4"]
        },
        {
            "id": "f8a04380-114a-467a-8d08-e58cf31a9cb4",
            "description": "1/48th payout each month thereafter",
            "portion": {
                "numerator": "1",
                "denominator": "48"
            },
            "trigger": {
                "type": "VESTING_SCHEDULE_RELATIVE",
                "period": {
                    "length": 1,
                    "type": "MONTHS",
                    "occurrences": 36,
                    "day_of_month": "VESTING_START_DAY_OR_LAST_DAY_OF_MONTH"
                },
                "relative_to_condition_id": "057d08c6-d7a8-4e0c-917c-bdf610651c25"
            },
            "next_condition_ids": []
        }
    ]
}
```

## Issue an Option

Use an
[`EquityCompensationIssuance`](../../schema_markdown/schema/objects/transactions/issuance/EquityCompensationIssuance.md)
to grant Jim an incentive stock option (`OPTION_ISO`) for 100,000 shares under the 2023 Stock
Incentive Plan.

```json
{
    "object_type": "TX_EQUITY_COMPENSATION_ISSUANCE",
    "id": "43786349-f791-488f-8da1-687eb25c9603",
    "security_id": "c0ebbb49-8499-4863-bf27-279bc842bf20",
    "date": "2022-12-31",
    "security_law_exemptions": [
        {
            "description": "Rule 701",
            "jurisdiction": "U.S."
        }
    ],
    "stakeholder_id": "be7d1e2e-0c9c-485b-a27d-a5c982c4e659",
    "custom_id": "CA-1",
    "stock_plan_id": "257e5da9-5268-465c-84be-f6d4d4703a9b",
    "compensation_type": "OPTION_ISO",
    "quantity": "100000",
    "exercise_price": {
        "amount": "0.10",
        "currency": "USD"
    },
    "vesting_terms_id": "f58fa866-be71-4d79-b52a-ea5379a71551",
    "expiration_date": "2032-12-31",
    "termination_exercise_windows": [
        {
            "reason": "INVOLUNTARY_WITH_CAUSE",
            "period": 1,
            "period_type": "DAYS"
        }
    ]
}
```

Note a couple features here:

1. **Termination exercise windows** specify how long Jim may exercise the option after each
   [termination reason](../../schema_markdown/schema/enums/TerminationWindowType.md).
2. **Securities exemptions** list the applicable exemptions and their jurisdictions.

## (Advanced) Change the Option Pool

What happens if you need to increase (or sometimes, decrease) your option pool for a stock plan? OCF
has special transaction events to modify certain critical fields in objects like Stock Plan Objects
and Stock Objects. Although a bit out of scope for this walkthrough, we'll briefly mention a couple
of these events so you can review the concepts separately:

1. [Stock Class Authorized Shares Adjustment](../../schema_markdown/schema/objects/transactions/adjustment/StockClassAuthorizedSharesAdjustment.md) -
   records when the authorized shares for a given stock class are adjusted (up or down).
2. [Stock Class Conversion Ratio Adjustment](../../schema_markdown/schema/objects/transactions/adjustment/StockClassConversionRatioAdjustment.md) -
   records when the conversion ratio of a conversion ratio conversion mechanism is adjusted
   (typically due to an anti-dilution mechanism adjusting the conversion ratio in response to a down
   round).
3. [Stock Plan Pool Adjustment](../../schema_markdown/schema/objects/transactions/adjustment/StockPlanPoolAdjustment.md) -
   records adjustments (up or down) to the number of shares reserved in a stock plan pool.

We'll likely be adding more such adjustment events in the future to adjust specific fields in
existing objects and capture these changes over time.

To adjust the pool in the "2023 Stock Incentive Plan" from 10,000,000 shares to 8,000,000, you'll
need a `Stock Plan Pool Adjustment` like this:

```json
{
    "object_type": "TX_STOCK_PLAN_POOL_ADJUSTMENT",
    "id": "decrease_sop_pool",
    "comments": ["Pool is too large. Decrease to 8,000,000 shares."],
    "date": "2023-01-01",
    "stock_plan_id": "257e5da9-5268-465c-84be-f6d4d4703a9b",
    "board_approval_date": "2023-01-01",
    "stockholder_approval_date": "2023-01-01",
    "shares_reserved": "8000000"
}
```

## (Advanced) Exercise the Option

Jim's vesting starts on December 31, 2022. The vesting start transaction links his option to the
first condition in the schedule.

```json
{
    "object_type": "TX_VESTING_START",
    "id": "688f67dd-6e89-4dbc-b2e8-a9511a7cffff",
    "security_id": "c0ebbb49-8499-4863-bf27-279bc842bf20",
    "vesting_condition_id": "3010a0b6-b79f-45c8-9abe-68d827d4dfc9",
    "date": "2022-12-31"
}
```

On January 31, 2024, Jim exercises his option for the 25,000 shares that vested at the one-year
cliff. Record the stock issuance and the
[`EquityCompensationExercise`](../../schema_markdown/schema/objects/transactions/exercise/EquityCompensationExercise.md)
that links it to the option. In this example, `cost_basis` is $0.10 per share and Jim pays $2,500 in
total.

**Issuance**

```json
{
    "object_type": "TX_STOCK_ISSUANCE",
    "id": "505bc49d-cd87-44cb-87cb-7a6dfe486fe5",
    "security_id": "6cf44121-67b7-4868-807b-b2581efe6b21",
    "date": "2024-01-31",
    "security_law_exemptions": [],
    "stakeholder_id": "be7d1e2e-0c9c-485b-a27d-a5c982c4e659",
    "custom_id": "C-1",
    "stock_plan_id": "257e5da9-5268-465c-84be-f6d4d4703a9b",
    "stock_class_id": "e1d930f7-592d-4414-a3ab-a78fe4b932d1",
    "share_price": {
        "amount": "0.10",
        "currency": "USD"
    },
    "quantity": "25000",
    "cost_basis": {
        "amount": "0.10",
        "currency": "USD"
    },
    "stock_legend_ids": ["650a3a80-868a-411b-b3c0-03ea6a1773ea"]
}
```

**Exercise**

```json
{
    "object_type": "TX_EQUITY_COMPENSATION_EXERCISE",
    "id": "8efcfd8f-80fc-4f89-ae4f-1fd2c3c5cc2d",
    "security_id": "c0ebbb49-8499-4863-bf27-279bc842bf20",
    "date": "2024-01-31",
    "resulting_security_ids": ["6cf44121-67b7-4868-807b-b2581efe6b21"],
    "quantity": "25000",
    "consideration_text": "2,500.00 USD, Wire"
}
```

The exercise's `security_id` identifies Jim's option. Its `resulting_security_ids` lists the
`security_id` of the new shares.

## Validation

The [completed package](./issuance_aperture_science_inc.ocf.zip) includes the exercise, so its
[manifest](./samples/Manifest.ocf.json) sets `as_of` to January 31, 2024.

The
[OCF CLI](https://github.com/Open-Cap-Table-Coalition/Open-Cap-Format-OCF/tree/main/packages/cli)
checks the manifest, verifies each listed file's MD5 checksum and validates each listed core file
against its schema. Add `--include-extensions` to check extension schemas and resolve
`ObjectReference` values in extension files. For ID references in core files and other cap table
rules, see [OCF-Tools](https://github.com/Open-Cap-Table-Coalition/OCF-Tools).

From the repository root, build the CLI, update the checksums after any edits, then validate the
package against the checked-out schemas.

```sh
cd packages/cli && npm ci && npm run build && cd ../..
node packages/cli/cli.mjs checksums ./docs/tutorials/options/samples
node packages/cli/cli.mjs validate ./docs/tutorials/options/samples --schema-dir ./schema
```
