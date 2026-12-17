# Transaction Traversal

Perhaps the most important part of interacting with OCF is traversing the event stack to determine
the current state of a company's capitalization table. Most of the time, this involves tracking the
state of a given issuance of securities to a stakeholder from the date of issuance until the
issuance is ultimately extinguished—meaning no shares remaining outstanding under the original
`security_id`.

## Refresher on OCF ID Types and Uses

Remember, there are multiple IDs associated with issuance transactions, and each has a different
purpose:

1. **`id`** - _Every_ OCF object has an `id`. This is meant to be a unique identifier within OCF
   such that no two objects _of the same type_ within a given OCF export have the same `id` value
   (though the specific format is up to the implementer). While implementers can assign `id` values
   that have significance elsewhere in their systems—e.g. using IDs that correspond to values in
   other cap table systems or some global registry of securities—we only use OCF `id` values to
   identify objects for programmatic processing and extraction of OCF cap table data.

2. **`security_id`** - This is best thought of as analogous to a certificate ID in the
   old-fashioned, paper security world. Every issuance has a `security_id`, and this ID should be
   used anytime another transaction is acting on the shares issued in the issuance event identified
   with this `security_id`. **Here are a couple illustrations of where and how `security_id` is
   used**:

    - To exercise an option, the `PlanSecurityExercise` transaction refers to a `security_id`. This
      must be the `security_id` of the `PlanSecurityIssuance` event used to issue the option being
      exercised.
    - To transfer shares of stock, the `StockTransfer` transaction's `security_id` field should
      contain the `security_id` value provided in the `StockIssuance` event used to issue the
      original shares being transferred.

3. **`custom_id`** - A freetext field provided to store a certificate ID or some other
   implementer-specific identifier for a given issuance of securities.

4. **`share_numbers_issued`** - Meant to track specific share numbers that are part of an issuance
   in situations where shares are **not** fungible. For example, in a jurisdiction where issuing
   shares 300-500 is legally significant and different from issuing shares 700-900, you'd need to
   use this field to track the specific share numbers that are part of a given issuance.

### What an identifier must contain

An identifier is any `id`, and any field that names an object or a security, such as
`stakeholder_id`, `security_id`, `balance_security_id` or an item of `resulting_security_ids`.

-   It must not be empty or only whitespace. Which characters count as whitespace is being decided
    in [#691](https://github.com/Open-Cap-Table-Coalition/Open-Cap-Format-OCF/issues/691).
-   It is matched exactly, with no trimming, case folding or Unicode normalization. `"Plan A"` is a
    valid identifier, and `" Plan A "` matches only a declaration with the same spaces.
-   An optional reference that names nothing is left out. A cancellation, repurchase, transfer or
    conversion that leaves nothing outstanding omits `balance_security_id`; `""` does not mean "no
    balance".

The 1.x schemas do not enforce these rules, so a file can pass schema validation and still break
them. [OCF-Tools#266](https://github.com/Open-Cap-Table-Coalition/OCF-Tools/issues/266) tracks a
check for blank identifiers.

Free-text identifiers that come from outside OCF, such as `custom_id`, `issuer_assigned_id` and
`tax_id`, are not covered.

## Stock class and stock plan history

Stock class and plan files show the values at the manifest’s `as_of` date. History is optional. For
prerelease exports, share the schema revision with readers so they can validate the events.

Start with a dated snapshot and record another whenever an attribute changes. Each event has its own
`id`, `date` and optional `comments`. Use the original object’s ID as `stock_class_id` on
`CE_STOCK_CLASS` or `stock_plan_id` on `CE_STOCK_PLAN`.

Include all attributes in effect on that date, even unchanged ones. An omitted optional field clears
any previous value. Keep `initial_shares_authorized` and `initial_shares_reserved` at their original
values. Use the existing transactions for adjustments to authorized shares, conversion ratios and
plan pools.

For a given object, read the latest snapshot on or before the requested date. For same-day changes,
record events in effective order and take the last one in manifest `transactions_files` order, then
file `items` order. The history is unknown before the first snapshot. The latest snapshot through
`as_of` must match the object’s attributes.

Compare consecutive snapshots to see what changed. In the
[sample transactions](https://github.com/Open-Cap-Table-Coalition/Open-Cap-Format-OCF/blob/main/samples/Transactions.ocf.json),
Class A Common became Common Stock on February 15, 2022 and went from two votes per share to one.

## Terminal Transactions

A **terminal** transaction is an OCF event which acts on a `security_id` created in one of our
[Issuance](../schema_markdown/schema/primitives/objects/transactions/issuance/Issuance.md) events
and, in the process, either:

1. Issues a new `security_id` for the securities that result from the transaction, or
2. Extinguishes the securities entirely (in which case no `security_id` applies to them anymore)

The following transactions are terminal:

1. **Cancellation** - Transactions composed of
   [Cancellation](../schema_markdown/schema/primitives/objects/transactions/cancellation/Cancellation.md)—
   which includes `StockCancellation`, `WarrantCancellation`, `PlanSecurityCancellation`, and
   `ConvertibleCancellation`—all extinguish a given `security_id` and must refer to the pre-existing
   `security_id` of the securities being cancelled. These transactions assume you can cancel an
   existing issuance in whole _or in part_. Their `balance_security_id` field is meant to be used
   where an issuance is cancelled in part and some of the original securities issued under the
   original `security_id` remain outstanding, issued to the same stakeholder as the original
   `security_id`.
2. **Conversion** - Transactions composed of
   [Conversion](../schema_markdown/schema/primitives/objects/transactions/conversion/Conversion.md)—
   which includes `ConvertibleConversion` and `StockConversion`—are terminal. These events must link
   to the `security_id` of the original issuance being converted. If the `balance_security_id` field
   is present, it means the original security was only converted in part and the remaining
   securities have the new `security_id` provided in the `balance_security_id` field. Any resulting
   securities from the conversion—e.g. stock issued as part of a convertible conversion or a
   conversion from preferred to common—should have their issuance IDs in the
   `resulting_security_ids` field.
3. **Exercise** - Transactions composed of
   [Exercise](../schema_markdown/schema/primitives/objects/transactions/exercise/Exercise.md)— which
   includes `PlanSecurityExercise` and `WarrantExercise`—are terminal. These events must link to the
   `security_id` of the original issuance being exercised. If the `balance_security_id` field is
   present, it means the original security was only exercised in part and the remaining securities
   have the new `security_id` provided in the `balance_security_id` field. Any resulting securities
   from the exercise—e.g. stock issued from a warrant or option exercise—should have their issuance
   IDs in the `resulting_security_ids` field.
4. **Repurchase** -
   [StockRepurchase](../schema_markdown/schema/objects/transactions/repurchase/StockRepurchase.md)
   transactions must link to the `security_id` of the original stock issuance that is being
   repurchased. Their `balance_security_id` field is meant to be used where an issuance is only
   repurchased in part and some of the original securities issued under the original `security_id`
   remain outstanding, issued to the same stakeholder as the original `security_id`.
5. **Reissuance** - A
   [stock reissuance](../schema_markdown/schema/objects/transactions/reissuance/StockReissuance.md)
   or
   [equity compensation reissuance](../schema_markdown/schema/objects/transactions/reissuance/EquityCompensationReissuance.md)
   replaces the original `security_id` in full. List each new issuance's `security_id` in
   `resulting_security_ids`. There is no `balance_security_id`. For example, when replacing an
   option to change its exercise price and expiration date, record both terms on the new grant. A
   [repricing](../schema_markdown/schema/objects/transactions/repricing/EquityCompensationRepricing.md)
   changes the price on the existing grant and keeps its `security_id`.
6. **Transfer** - Transactions composed of
   [Transfer](../schema_markdown/schema/primitives/objects/transactions/transfer/Transfer.md)— which
   includes `StockTransfer`, `WarrantTransfer`, `PlanSecurityTransfer`, and
   `ConvertibleTransfer`—must link to the `security_id` of the original issuance the transferred
   securities were issued as a part of. This transfer can be in whole or in part, and it can be to a
   single new issuance or to multiple new issuances. If the transfer is in part, any remaining
   securities must be issued with a new `security_id` which should be referred to as the
   `balance_security_id`. The `security_id`s of the resulting issuances to the transferees should be
   recorded in an array in the `resulting_security_ids` field.
7. **Release** - Transactions composed of
   [Release](../schema_markdown/schema/primitives/objects/transactions/release/Release.md)—which
   includes `PlanSecurityRelease`—must link to the `security_id` of the original plan security
   issuance that is being released. There is never a `balance_security_id` field.
8. **Retraction** - Transactions composed of
   [Retraction](../schema_markdown/schema/primitives/objects/transactions/retraction/Retraction.md)—
   which includes `StockRetraction`, `WarrantRetraction`, `PlanSecurityRetraction`, and
   `ConvertibleRetraction`—must link to the `security_id` of the original security issuance that is
   being retracted. Unlike many of the preceding transaction types, there is never a
   `balance_security_id` on this transaction type.

## Transactions in Part are Still Terminal

In many cases, our OCF transaction events allow _part_ of an issuance to be acted upon—e.g. a
transfer or repurchase in part—while some of the original issuance remains outstanding to the same
holder. This is still a terminal transaction in OCF nomenclature as these events require new
`security_id`s to be issued.

### Example: Partial Transfer

For example, let's say 1,000 shares are issued to Bob and then Bob transfers 500 to Frank. In order
to model this in OCF, there are three transaction events:

1. **Original Issuance**: 1,000 shares issued to Bob with `security_id` = "BOB-001"
2. **Transfer Event**: Links to "BOB-001" and specifies:
    - `resulting_security_ids`: ["FRANK-001"] (500 shares to Frank)
    - `balance_security_id`: "BOB-002" (Bob's remaining 500 shares)
3. **Balance Issuance**: 500 shares to Bob with `security_id` = "BOB-002"
4. **Transferee Issuance**: 500 shares to Frank with `security_id` = "FRANK-001"

After recording the transfer event, the original `security_id` "BOB-001" from the original issuance
is no longer active—it has been terminated by the transfer transaction.

## ISO and NSO quantities on option vestings

Reporting ISO and NSO quantities is optional and applies only to options. For each
[installment](../schema_markdown/schema/types/vesting/OptionVesting.md) with a calculated
allocation, include both `iso_quantity` and `nso_quantity` in the issuance's `vestings` array. This
includes installments that are entirely incentive stock options (ISOs) or entirely nonqualified
stock options (NSOs). You can report future installments as soon as their dates, amounts and
allocations are known.

For example, these 3,000 shares first become exercisable as they vest. The producer reports 1,500
ISO shares and 1,500 NSO shares across three installments.

```json
{
    "vestings": [
        { "date": "2027-01-01", "amount": "1000", "iso_quantity": "1000", "nso_quantity": "0" },
        { "date": "2027-02-01", "amount": "1000", "iso_quantity": "500", "nso_quantity": "500" },
        { "date": "2027-03-01", "amount": "1000", "iso_quantity": "0", "nso_quantity": "1000" }
    ]
}
```

-   The two quantities must be nonnegative and sum to that installment's `amount`. Use `"0"` for an
    empty portion. Count the installment only once when totaling shares.
-   Without a calculated allocation, keep the usual `date` and `amount` alone. The grant's
    `compensation_type` stays the same. Even on an `OPTION_ISO` grant, a missing pair means the
    producer supplied no allocation for that installment. If you only have annual totals, leave the
    installment allocations unspecified.
-   If a performance milestone leaves the vesting date unknown, keep the condition in the vesting
    terms or template. Do not invent a date or a zero installment to carry an allocation.

### Early exercise

Keep the vesting date in `date`. If the shares first become exercisable in a different calendar
year, include `first_exercisable_year` on the installment with both quantities. The year describes
when the holder can first exercise, even if they never do. When the field is absent on a reported
allocation, use the year of `date`. To get annual totals, group the quantities by the year the
shares first become exercisable. If any allocations are missing, the reported quantities cover only
the installments with a split.

In the
[issuance examples](../schema_markdown/schema/objects/transactions/issuance/EquityCompensationIssuance.md),
`option-3` has `early_exercisable` set to `true`. All 6,000 shares are exercisable at grant in 2021.
They vest in 2022 and 2023. Both entries carry `first_exercisable_year: 2021`, so the reported
totals for 2021 are 4,000 ISO shares and 2,000 NSO shares. Do not count them again in the vesting
years or add a vesting at grant.

## Settlement of Releases and Exercises

On an equity compensation release or exercise, `quantity` is the number of units that leave the
grant. The stock delivered to the holder is whatever `resulting_security_ids` names, and it can
total fewer shares than `quantity`: shares may be withheld for taxes, units may be paid in cash, and
a stock appreciation right pays out only the gain. An empty `resulting_security_ids` means that no
stock was issued.

A release or exercise does not return shares to a stock plan pool by itself. Whether shares that
were not issued go back to the pool depends on the plan. If they do, record a
`TX_STOCK_PLAN_RETURN_TO_POOL`.

Each example below starts with a grant of 100 units from a stock plan, settled or exercised in full.
"Held from the pool" is the number of the plan's shares that are not available for new awards
because of this grant.

### Example: RSU Net Withholding

The company settles 100 RSUs, withholds 10 shares for taxes and issues 90.

| Record                                                                                              | Units left on the grant | Stock the holder has | Held from the pool |
| --------------------------------------------------------------------------------------------------- | ----------------------: | -------------------: | -----------------: |
| Grant of 100 RSUs, `RSU-1`                                                                          |                     100 |                    0 |                100 |
| `TX_EQUITY_COMPENSATION_RELEASE` of `RSU-1`, `quantity` 100, and a `TX_STOCK_ISSUANCE` of 90 shares |                       0 |                   90 |                100 |
| Only if the plan returns withheld shares: `TX_STOCK_PLAN_RETURN_TO_POOL` of 10 against `RSU-1`      |                       0 |                   90 |                 90 |

### Example: Sell-to-Cover

The company issues all 100 shares, and 10 are then sold to pay taxes. If the sale is on the issuer's
ledger, record it as a `TX_STOCK_TRANSFER`. The pool is not affected.

| Record                                                                                                                                                                       | Units left on the grant | Stock the holder has | Held from the pool |
| ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------: | -------------------: | -----------------: |
| Grant of 100 RSUs, `RSU-2`                                                                                                                                                   |                     100 |                    0 |                100 |
| `TX_EQUITY_COMPENSATION_RELEASE` of `RSU-2`, `quantity` 100, and a `TX_STOCK_ISSUANCE` of 100 as `CS-1`                                                                      |                       0 |                  100 |                100 |
| `TX_STOCK_TRANSFER` of 10 from `CS-1`, and a `TX_STOCK_ISSUANCE` for each result: 10 to the buyer (in `resulting_security_ids`) and 90 as `CS-2` (the `balance_security_id`) |                       0 |                   90 |                100 |

### Example: Tender-Back

The company issues all 100 shares and buys 10 back to cover taxes.

| Record                                                                                                                              | Units left on the grant | Stock the holder has | Held from the pool |
| ----------------------------------------------------------------------------------------------------------------------------------- | ----------------------: | -------------------: | -----------------: |
| Grant of 100 RSUs, `RSU-3`                                                                                                          |                     100 |                    0 |                100 |
| `TX_EQUITY_COMPENSATION_RELEASE` of `RSU-3`, `quantity` 100, and a `TX_STOCK_ISSUANCE` of 100 as `CS-3`                             |                       0 |                  100 |                100 |
| `TX_STOCK_REPURCHASE` of 10 from `CS-3` at fair market value, and a `TX_STOCK_ISSUANCE` of 90 as `CS-4` (the `balance_security_id`) |                       0 |                   90 |                100 |
| Only if the plan returns these shares: `TX_STOCK_PLAN_RETURN_TO_POOL` of 10 against `CS-3`                                          |                       0 |                   90 |                 90 |

### Example: Stock-Settled SAR

100 stock appreciation rights (`SSAR`) with a base price of $1 are exercised when a share is worth
$10. The gain is $900, which is delivered as 90 shares.

| Record                                                                                        | Units left on the grant | Stock the holder has | Held from the pool |
| --------------------------------------------------------------------------------------------- | ----------------------: | -------------------: | -----------------: |
| Grant of 100 rights, `SAR-1`                                                                  |                     100 |                    0 |                100 |
| `TX_EQUITY_COMPENSATION_EXERCISE` of `SAR-1`, `quantity` 100, and a `TX_STOCK_ISSUANCE` of 90 |                       0 |                   90 |                100 |
| Only if the plan returns the difference: `TX_STOCK_PLAN_RETURN_TO_POOL` of 10 against `SAR-1` |                       0 |                   90 |                 90 |

### Example: Cash-Settled SAR

The same 100 rights are cash-settled (`CSAR`), and the $900 gain is paid in cash. The
`TX_EQUITY_COMPENSATION_EXERCISE` has a `quantity` of 100 and an empty `resulting_security_ids`, and
no stock is issued. OCF has no field for the cash paid, so note it in `comments`. If the plan
counted these rights against its pool and gives them back, record a `TX_STOCK_PLAN_RETURN_TO_POOL`.
