# Financial calculation rules

These are the user-approved adaptations of the spreadsheet, implemented in `packages/domain`. All stored money is integer GBP pence. Decimal conversions and allocation rounding use decimal arithmetic.

## Monthly net worth

`net cash + manual investment balances + full Trading 212 account totals + manual pensions`.

Net cash includes signed Cash and Debt balances. Cash/Debt reclassification does not change totals or historical records. Brokerage cash stays in investments, and holdings are not added again to the account total. One active snapshot exists per literal `YYYY-MM`, with previous revisions retained. Europe/London determines the current month and year; UTC capture timestamps support inference, not snapshot identity. Charts leave missing months missing.

Committed spending on Accounts is known only when a bank feed supplies transactions, and is then always marked on the cash beside what is owed. It is every regular outgoing payment that is still running (not lapsed) on each date it is expected from today to the last day of the current month, including each repeat of a weekly or fortnightly payment. It goes by the calendar alone: a payment counts until its expected date has passed and then drops out, whether or not it has appeared in the transactions. Free cash is `cash − debts − committed`. Net worth and every other figure ignore it, because a bill that has not left yet is not a debt. The "Free cash only" switch is a display choice too, saved with the account and offered when there is a debt or a bank feed: it draws the strip from `max(free cash, 0) + investments + pensions` and puts `net worth − committed` in the headline, labelled as net worth after committed spending. Nothing outside the Accounts strip changes. A monthly, quarterly or annual payment is next expected on the same day of the month as its last payment (the month's last day when the month is shorter), not a fixed number of days later.

The app-wide "Include pensions" switch is a display choice only. When it is off, Overview totals and comparisons, the Accounts balance strip and the History charts show `net cash + investments`; recorded snapshots, the History table and every calculation below keep their own stated treatment of pensions.

## Budget

Monthly income is converted take-home pay plus monthly side income. Preserve the spreadsheet's conversion factors: monthly 1, twice monthly 2, weekly 4.34523783659, fortnightly 2.172618918295, four-weekly 1.0833333333. Annual expenses/saving allocations are divided by 12. Values are rounded to pence.

- Planned spending is expenses only; explicit saving allocations remain savings.
- Surplus is income minus expenses minus explicit saving allocations.
- Emergency target is expenses × selected months, rounded **up to £1,000**.
- Recorded cash share is cash / (cash + manual investments + full brokerage value); pensions are excluded.
- Adjusted cash share is `target + strength × (target − recorded share)`, rounded away from zero to two decimals and clamped to 0–1. Strength is 1, 2 or 3.
- Cash below the emergency target forces the surplus cash share to 100%. Otherwise a nonpositive denominator makes the split unavailable.
- Cash and investment recommendations are rounded independently **down to £10**. The remainder stays unallocated. Negative surplus remains visible; no negative transfers are recommended.
- Funding instructions sum expense provisions, explicit savings and dynamic allocations by generic destination account, then convert back to the selected pay frequency. They do not execute payments.
- Planned savings rate is `(income − expenses) / income`; zero income has no rate.

## Inferred savings and spending

Use the actual interval **after the previous capture time through the current capture time**, `(previous, current]`. Confirm income actually received over that interval; the monthly budget is only a prefill. Confirm the optional pension amount paid from cash (zero is valid).

```text
net brokerage deposits = deposits − withdrawals
qualifying investment income = identifiable dividends + cash/lending interest
cash saved = current cash − previous cash
saved excluding pensions = cash saved + net brokerage deposits
                           + qualifying investment income − brokerage fees
income = confirmed period income + qualifying investment income
inferred spending = income − saved excluding pensions − pension contributions paid from cash
savings rate = saved excluding pensions / income, when income > 0
```

Market growth, pension growth and purchases/sales within a brokerage account are not new savings. Employer/salary-sacrifice contributions need no input. Pension payments from cash are neither spending nor included in the savings-rate numerator. Return-of-capital and capital distributions are not income.

Unknown transaction/distribution types, ambiguous `TRANSFER` events, incomplete history, changed account coverage, absent confirmed inputs, or a missing/invalid capture interval make affected metrics unavailable. Historical totals alone cannot establish savings. Enriched history may supply a date-only reading, a declared set of Trading 212 connections, consistent aggregate cash coverage, interval income and cash-paid pension contributions. Use those inputs with complete provider history; never invent historical holdings or brokerage cash. Date-only readings use the start of the specified date in Europe/London as the interval boundary. Known deposit/withdrawal pairs across connected accounts cancel when combined; an ambiguous provider transfer is not guessed.

If either reading contains a manually tracked Investment account, inferred savings/spending and the interval savings rate are unavailable. No manual contribution or transaction inputs are collected; investment balance changes are not guessed to be contributions or returns. Manual investment balances remain included in net-worth totals, charts, budget allocation and goal progress.

Net worth may save while history is incomplete. History ingestion resumes from stored cursors and retries rate limits; a valuation failure still blocks the entire snapshot. Account-set changes with unknown opening/closing balances make inference unavailable until comparable readings exist.

## Enriched historical readings

Historical imports remain totals with their original balances and immutable prior revisions. Reading dates and account coverage are separate metadata; `capturedAt` remains null because no live valuation was fetched. A user-approved monthly income assumption is multiplied by the number of calendar months between readings, including gaps. The first reading is only a baseline. The assumption is shown in History details and dashboard savings information; editing an interval's income replaces its assumed status with a confirmed value.

Two aggregate readings must declare the same cash coverage and connected investment accounts. Switching from aggregate imports to individual recorded accounts does not silently assert equivalent coverage. Manual-investment restrictions still apply. Ordinary manual historical entries without this metadata remain unavailable for savings. An operator migration adds the approved metadata using conditional saves and new revisions, with a private backup and idempotent receipts.

## Projections and summaries

Use complete intervals wholly within the 365-day window ending at the latest captured reading, and starting on/after the optional job-start month in London. Sum savings and divide by their total covered days, then multiply by **30.436875** (365.2425 / 12) for a monthly rate. Do not treat a two-month interval as one month's saving or fill gaps with zeros. Six-month inferred spending applies the same normalisation to its shorter window.

Cash-goal progress uses latest recorded cash. With a positive monthly cash-saving rate, arrival is the latest recorded month plus `ceil((goal − cash) / monthly cash savings)`. Already met goals show reached; zero/negative or unavailable rates have no arrival date.

Year-end cash projection adds monthly cash savings for the remaining calendar months from the latest saved month to December of the current London year. The required monthly saving divides the remaining cash target by those remaining months, rather than the sheet's unconditional divisor of 12. The UI shows the recorded basis and year. No investment-return assumption is added.

Recorded year-to-date savings sum complete intervals associated with saved months in the current London year. Yearly and three-interval savings-rate summaries use total eligible savings divided by total eligible income. Only complete intervals with positive income and an available rate contribute to either side of that ratio; if none qualify, the rate is unavailable. The savings amount still includes all complete intervals. Trend compares the income-weighted rate for the latest three complete intervals with that for the preceding three. These are recorded interval summaries, not a claim to cover every calendar day.

House-deposit progress is **cash above the emergency target plus the chosen fraction of investments**. Its monthly contribution is the normalised total savings rate × the chosen deposit-saving fraction. Both fractions must be entered by the user; no silent 65% default. Arrival uses the same positive-rate/reached rules as cash goals.

These changes intentionally fix the identified projection and trend inconsistencies, as approved. The original spreadsheet formula inventory remains in [PRD section 15](PRD.md#15-budgeting-and-savings--approved-spreadsheet-parity).

## Budget-driven balance forecast

The forecast starts from the latest recorded snapshot and repeats the current budget for 12, 24 or 60 complete monthly steps. Income uses the existing pay-frequency conversion; annual costs use monthly provisions, so this is not a within-month cash-flow calendar. Each step recalculates the existing dynamic split from the previous projected cash/investment balances. Investment growth and interest are zero. Forecast totals include net cash and investments only, excluding pensions from the starting point and every projected month; recorded net worth elsewhere is unchanged. Planned savings follow their destination: investment accounts and Trading 212 receive investment contributions; pension allocations leave accessible balances; cash, debt and unassigned allocations remain in net cash. Cash increases by income minus expenses, planned pension contributions, planned investment contributions and the rounded surplus investment allocation; this retains rounding leftovers in cash without assigning a recommended transfer. A deficit reduces cash, with no negative investment transfer. Missing split inputs with a positive surplus withhold the forecast rather than invent an allocation. These estimates do not replace the existing history-based goal projections or save forecast snapshots.

## Income flow

The diagram shows the current plan’s monthly funding: income sources, the monthly plan, spending/saving purposes and destination accounts. An income deficit is an explicit funding-shortfall source, not income. Unassigned destinations and unallocated surplus/rounding remain visible. All intermediate nodes conserve the full amount; internal transfers are not extra expenses.

## Emergency reserve coverage

Users select their own active Cash accounts (including automated Monzo accounts/pots) and explicitly mark essential expense lines. Each saved snapshot’s selected cash balances are summed and divided by the current budget’s essential monthly expense total. Annual essentials use monthly provisions. Debt, investments and pensions are excluded. Missing selected account balances make that reading unavailable, including imported monthly totals with no account detail. Negative reserve totals provide zero months of cover; zero essential costs provide no estimate. The history uses today’s selections and essential costs, not historical expense estimates. The existing emergency-month setting provides the coverage target; the coverage view does not change the existing allocation emergency target or dynamic rules. Settings autosave with the budget and use its version checks.

## Forecast uncertainty

The budget forecast also runs 2,000 repeatable Monte Carlo paths in a browser worker. Budget-only balances remain the no-growth reference. Pensions are excluded. The user can view cash, investments or their combined total, with a median line and the pointwise 10th–90th percentile band. Quantiles are calculated separately for each measure; the median total is not obtained by adding component medians. This range describes the model's simulations, not a guarantee or a prediction interval calibrated to the user's history.

Assumptions autosave with the budget. Existing budgets start with 5% annual compound growth, 18% annual volatility, and £0 for all three spending adjustments. The editable spending distribution is triangular: lowest <= usual (mode) <= highest, sampled independently each month. The usual amount is the most likely adjustment, not necessarily the average. Positive adjustments increase budgeted monthly expenses; negative adjustments reduce them, with total expenses floored at zero. Income stays fixed, annual bills remain monthly provisions, and deficits can reduce cash below zero. No separate fictional emergencies are added.

Each path uses the existing allocation rules and its own previous cash/investment balances. The emergency target remains based on budgeted expenses, rather than fluctuating with temporary overspending. Adjusted surplus determines that month's investment contribution; planned investment contributions are added to investments, pension contributions leave accessible balances, and cash/unassigned planned savings and rounding remain in cash. There are no automatic investment sales to cover a cash deficit.

Investment growth is applied to the opening exposed balance before adding month-end contributions. With annual compound growth `g`, annual log-return volatility `v`, and an independent standard normal draw `z`, the monthly growth factor is `exp(log(1 + g) / 12 + v / sqrt(12) * z)`. Thus the growth input describes the median compound path, not the arithmetic mean return. Market draws are independent of spending and other months. All exposed investments share this aggregate market model. Known brokerage cash from saved valuations stays inside the investment total but earns neither market returns nor interest. Amounts without a recorded brokerage cash split are modelled as exposed, and the UI states that limitation. Negative or inconsistent brokerage balances withhold simulation.

The model uses nominal GBP, no cash interest, no separate fees/tax/inflation adjustments, and no modelling of persistent shocks or market/spending correlations. Investment growth is a scenario assumption, not a portfolio-specific estimate. A fixed seed per path preserves results across rerenders and prefixes across 12/24/60-month horizons. The worker is replaced when inputs change, and stale results are not displayed. Simulation never writes account balances or snapshots.

## Planned saving destinations

Planned savings may target any active user-owned cash, debt, investment or pension account, or a connected Trading 212 account. Expenses remain restricted to cash/debt destinations. Existing archived/disconnected references may be retained while the user repairs them, but cannot be selected for new lines. Funding charts include pension and investment destinations.

These allocations are funded from the budget's take-home income. Monthly pension allocations (including monthly provisions for annual contributions) reduce cash and pension-excluded forecast growth. They are excluded from the planned savings-rate numerator, consistent with the existing pension-excluded savings-rate policy; payroll pension deductions should not also be entered here. Investment allocations leave cash, receive future simulated market returns after month-end contribution, and count as planned saving. Fixed allocations still occur in deficit scenarios, drawing down cash. Current account types resolve destination classification, with saved snapshot metadata as a fallback. Actual snapshots and historical savings metrics are unchanged.

## Category roles in spending analysis

Each transaction category counts as **spending** (the default), **saving & investing** or **ignored**, and every transaction takes the role of its category. Uncategorised transactions are spending.

- Spending figures use spending transactions only: money in and out, pace, category and merchant totals, patterns, unusual payments, detected regular payments, budget tracking and the live budget.
- Saving & investing is totalled separately as money paid in less money taken back out. It is never spending or income, so the savings rate treats it as money kept.
- Ignored transactions, such as transfers between the user's own accounts, appear in the transaction list and export but in no total.
- A saving or ignored category takes no part in budgets even if it is still linked to a budget category.
- Excluding a single transaction or merchant by rule is separate and still removes it from everything.

The role is stored per category, so changing it applies to the whole imported history at once. It does not affect net worth, recorded snapshots or the reading-based savings estimates, which never use categories.

## Live budget

The live budget is worked out per budget category, from the monthly expense lines of the budget and this month's spending transactions in the transaction categories linked to it. Annual lines take no part. Each budget category has one of three behaviours, saved on the budget:

- **Resets** (the default). The month's budget is all there is: unspent money is not carried and an overspend is forgotten on the 1st.
- **Rolls over**. The category is a pot. Its balance is what it carried in, plus this month's budget, less this month's spending. What it carried in is its opening amount plus, for every month from the month rollover started to last month, the budget less the spending. An overspend carries forward as well as an underspend. Past months use today's budget amount, because budget history is not kept; setting "carried in" restarts the pot from the current month with that amount. A pot can be reset to £0: the amount that brings its balance to nothing that day is saved on the rollover as `cleared` (positive when an overspend is written off, negative when money in the pot is cleared out) with the date. It counts in the pot from then on, shown as its own line in the month it was made and as part of what was carried in afterwards, and spending after the reset counts as usual. A reset made this month can be undone, a second reset in the same month adds to the first, and setting "carried in" drops it.
- **Fixed bill**. Shown as paid against its budget and left out of pacing and of money left to spend.

Everyday (resetting) budgets run by the week or by the month. The choice is saved on the budget as `liveBudgetPeriod` (month until it is changed), so it follows you across devices, and it is a mode rather than a view: each period is its own budget.

- **By month.** The allowance is the monthly budget, and the period is the calendar month.
- **By week.** Weeks are whole, Monday to Sunday, and are not cut at the month's edges. A week's allowance is the monthly budget times 12 over 52, rounded to the penny. Only spending dated inside the week counts against it. Nothing carries between weeks: an overspend is forgotten on Monday and unspent money is not added.

Pots and fixed bills are always monthly, whichever period is chosen.

Money can be moved into an everyday budget from another for the current period only ("move money into this envelope"). The amount is chosen on a slider that runs from nothing to all the giving budget has left, and the page shows both budgets before and after until the move is made. A move takes its amount off the giving budget's allowance for that period, and both go back to their normal share when the period ends. Moves are saved on the budget as `liveBudgetMoves`, keyed by the week's Monday or by the month. A move made in a week also counts towards a month: the one saved on it as `month`, or the month of its Monday when none is saved. In monthly mode every move of the month counts in full, the ones made week by week included. In weekly mode the receiving budget's allowance rises by the move's `received` amount, which is the whole amount unless stated. A move that names a budget which no longer resets is ignored, and moves from periods that started more than 200 days ago are dropped on the next save.

In weekly mode each everyday budget is also measured against its calendar month, because weeks that reset can hide a month that is running hot. The month's pace is the monthly budget times the days of the month elapsed, counting today, over the days in the month. A budget is ahead by its spending this month, less what other budgets covered this month, plus what it lent them, less that pace. It is flagged once it is ahead by more than 5% of the monthly budget. The amount it is ahead by, once flagged, is the month's gap.

Money moved into a budget in a week pays for what has already gone wrong before it becomes new spending room. In order:

1. **This week's overspend.** This part is added to the receiver's week, so it stops showing as over.
2. **The month's gap**, for whatever of it is left after that. This part counts towards the receiver's month but adds nothing to its week: it pays for the month, it is not fresh spending room.
3. **Extra to spend.** Anything past both is added to the receiver's week.

The move's `received` is the first and third parts together, and the whole amount counts towards the receiver's month and comes off the giver's week and month. In monthly mode there is no gap, so the whole amount is added to the receiver's month. The slider opens on what clears this week's overspend; with none, on one week's share of the gap (the gap divided by the weeks left in the month, counting this one, rounded up to the penny), so catching a month up does not empty another budget for a gap that has weeks left to close; and with nothing to put right, on nothing. Budgets that are on pace for their own month are offered first, then by how much they have left.

A flagged budget with money left this week and nothing held back can also take the money from itself, which is **holding back**: an amount comes off this week's allowance for that budget only, saved as `liveBudgetHolds` keyed by the week's Monday. The slider runs up to the gap or what is left in this week's allowance, whichever is less, and opens on one week's share of the gap. A hold does not change how far ahead the month is: spending less is what closes the gap. Holds do nothing in monthly mode and are dropped after 200 days.

The slider moves in whole pounds (50p steps when there is £30 or less to move, 10p when £5 or less) and catches on the amounts that finish one of those jobs. Money held back, and the part of a move that pays for the month, come off "left to spend" for the week.

An everyday budget is over when the period's spending exceeds its allowance, and otherwise ahead of pace when spending exceeds the allowance times the share of the period elapsed, counting today as elapsed. "Left to spend" is the sum over everyday budgets of allowance less spending, where an overspent budget counts negative. Pots and fixed bills are outside it.

"Free to spend right now" accrues each everyday budget evenly across the current period to the second: available is the allowance times the elapsed share of the period, less the period's spending, floored at zero and rounded down to the penny. When nothing is available the budget gives the time at which accrual catches up with spending, or says it is over until it refills.

Each everyday budget also shows up to six earlier periods as kept or over, stopping at the first transaction on record. Earlier periods use today's budget amount and include any moves and holds made in them.

Spending in a category linked to no budget, and uncategorised spending, is listed but counts against nothing. Overview's "Left to spend" uses the resetting categories only, for the saved period.
