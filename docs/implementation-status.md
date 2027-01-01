# Implementation status

## Implemented locally

- pnpm workspaces, Node 24 LTS pinned to this repo, strict TypeScript, Vite, Vitest, Oxlint and Oxfmt. Host web/API processes; DynamoDB Local alone in Compose with persistent storage.
- Dark MUI app with Overview, Accounts, Budget and History routes, Recharts, responsive navigation and snapshot modal. The approved sample mockup remains available separately in development.
- Real Google authorization-code login with PKCE/state/nonce, browser binding, hashed opaque sessions, conditional 45-day sliding expiry and immediate logout. No login bypass.
- User-scoped ElectroDB entities in one table; conditional account/budget changes; atomic monthly snapshot/revision/operation receipts. Stale edits rejected; retries do not create duplicate revisions.
- Generic signed cash/debt accounts and manual pension accounts, rename/archive/restore, autosaved working balances and snapshot prefills.
- Trading 212 Invest/Stocks ISA connection management, encrypted local credentials, current values/holdings, read-only paginated cash history with resumable rate-limit handling. Disconnections remove credentials and retain recorded history.
- Current-month fetch-and-save, manual past monthly totals, correction of recorded manual values/notes, replacement warnings and revision inspection. Provider valuation failures block recording; incomplete history withholds inference without blocking net worth.
- TanStack Table 9 with MUI cells and dnd-kit: Accounts, History and budget line tables; inline editing, grouping, sorting, keyboard/pointer column and account/budget row dragging. Preferences sync per user across devices.
- Autosaved revision-preserving history corrections with frozen provider values; serialised budget autosave and visible validation/conflict errors. Record snapshot remains explicit.
- Budget line add/edit/reorder/remove, salary-frequency conversion, annual provisions, saving allocations, destination funding totals, emergency target, dynamic cash/investment split, cash/year-end/deposit goals.
- Inferred savings/spending with confirmed interval inputs, pension exclusion, explicit cash-income classification, elapsed-time-normalised projections, savings summaries and planned-versus-inferred comparison. See [calculation rules](calculation-rules.md).

- Recharts composition, asset mix, interval savings/rates, budget allocation/categories/spending/funding, working balances/holdings and component-history/change charts. Missing months remain gaps; negative values use signed bars. Date ranges and history series are selectable.
- An app-wide "Include pensions" switch (sidebar, the More menu on phones, and beside the charts it affects) filters Overview net-worth totals/comparisons, composition, asset mix and account moves, the Accounts balance strip and the History charts, while preserving budget/savings/goal calculations and every stored record.
- Optional budget categories with MUI freeSolo autocomplete, case-insensitive canonical names, inline autosave and grouping. Yearly/recent savings-rate summaries are income-weighted.

- UI polish across live pages and dialogs: aligned table values, readable long labels/notes, responsive budget layouts, scrollable forms with visible actions and navigation scroll reset. See [UI review](ui-polish-review.md).

- Account-persisted light/dark appearance with a sidebar switch. Dark mode uses a near-black ground; light mode a soft warm-grey one (see Open layout below for what sits on a surface). Tables, dialogs, controls, chart axes/tooltips and line contrast follow the theme. New users default to dark. A local cache applies the last confirmed theme before the first paint and while account settings load; the account remains authoritative. Appearance is stored separately from table preferences, with version checks and failed-save recovery.

- Accounts are separated into manually tracked Cash/Debt/Investment/Pension accounts and automated Trading 212 tracking. Cash/Debt can be reclassified inline without rewriting snapshots. Manual investment totals are included in recording/corrections, asset filters and funding destinations; savings/spending inference is withheld for affected intervals. Existing records need no migration.

- Snapshot balance entry uses a compact Account/Balance table, inheriting the manual-account grouping and row order. Groups open expanded and total draft balances; edits stay in the modal until recording. Browser checks covered signed totals, collapse/expand, validation, Enter behaviour, cancel/reopen and 390px layout without saving user records.

## Verification

- User confirmed real Google login and live Trading 212 account values/holdings load.
- Full formatting, lint, type-check, 100 unit tests and frontend production-build checks pass.
- Twenty DynamoDB integration tests pass using their own temporary table: expiry/revocation, OAuth replay, ownership, transaction conflicts, snapshot retries, blocked valuation failures, immutable provider corrections history pagination/rate-limit resumption, working balances/preferences, inline correction transactions and canonical budget-category persistence.
- Browser checks used an isolated temporary user for accounts, debts, pensions, budget saving, current recording, historical totals, correction/revisions, conflicting two-tab edits and responsive layout. Logout cleared its cookie and a subsequent private read returned 401. Temporary test records were removed.
- Table browser checks passed for persisted inline account/history/budget edits, grouping across reload, keyboard row dragging, synced column order, select editors, rapid budget edits, revision inspection and working-balance snapshot prefills. A stale two-tab edit was rejected with its typed value retained. No browser exceptions or mobile page overflow were observed; isolated test records/session were removed.
- Chart browser checks covered all four pages using existing records read-only; isolated component fixtures covered category blur/Enter/clear behaviour and signed values. Desktop and 390px mobile layouts were reviewed with no page overflow or browser errors. Fixture files were removed.
- Live savings reconciliation across two real monthly capture intervals has not yet occurred; calculation fixtures and provider-contract tests cover the supported cases. Ambiguous provider transfers deliberately show unavailable metrics.

## AWS deployment

Terraform and GitHub Actions deploy the app to `wealth.kristiansmith.dev`: private S3, CloudFront, HTTP API Gateway and one Node 24 Lambda in London. Production uses KMS credential encryption, Secrets Manager for Google OAuth, secure session cookies, protected DynamoDB storage and short-lived GitHub OIDC credentials. See [deployment and operations](../infra/README.md) for bootstrap, CI, migration and recovery.

The Google OAuth client's publishing/test-user restrictions are controlled in Google Cloud; application authorization itself accepts any successfully verified Google identity and isolates users' data.

Group headers default to expanded and show meaningful account/investment/budget sums. Browser fixtures verified negative-balance totals, collapse/expand, regrouping, reordered columns and reload defaults without touching stored user data. Budget aggregation tests cover mixed annual/monthly periods and invalid/missing inputs.

Imported history can be enriched with date-only London readings, declared Trading 212/cash coverage and an explicit monthly income assumption. Savings, spending, income-weighted rates and normalised projections then use real provider movements and interval income, including multi-month gaps. History details allow revision-preserving income corrections. No historical holdings or exact capture times are fabricated.

## Monzo automated cash tracking

Implemented user-supplied confidential OAuth clients, session-bound callbacks, encrypted rotating tokens, account/pot selection, automated cash snapshot readings and missing-pot archiving. Disconnect converts tracked accounts to manual. Existing manual accounts and saved history are preserved. See [Monzo integration](monzo-integration.md) for setup and lifecycle details. The user confirmed real authorization and matching personal account/pot balances. Live API inspection also confirmed business and Flex availability; both are now supported, with Flex classified as debt and its £0 balance confirmed by the user.

## Connection controls and holdings display

Automated tracking uses one Connect Account menu and per-row action menus leading to Manage Monzo or Manage Trading 212. Trading 212 management contains valuations, holdings, history refresh/retry and disconnect controls. Its table display is chosen during connection and can be changed later with autosave. Existing connections default to one account row; the holdings view replaces that row with individual holdings, uninvested cash and any reconciliation difference. This preference is stored per connection with version checks. Cash remains investments for calculations, and snapshots and savings continue using the account once. Monzo connections with no selected balances retain a management row in the table.

## Budget planning visuals

Budget now leads with a 12/24/60-month balance forecast driven by the editable plan, including monthly dynamic allocation and cash deficits. Forecast totals exclude pensions and the chart title states this explicitly. The income-flow Sankey replaces the allocation doughnut and shows category/destination funding, unassigned money and deficits. Existing category, spending and payday charts follow the editor. Essential expense flags and selected reserve accounts autosave with the budget; Budget shows recorded reserve coverage and a target/history chart; Overview summarises the cover in its safety net widget. No new accounts are selected or expenses classified automatically. See [calculation rules](calculation-rules.md) for the approved assumptions and missing-data behavior.

Budget forecasts now include an editable, autosaved Monte Carlo model with 2,000 paths, 5% compound growth and 18% volatility defaults, and bounded monthly spending adjustments. A dedicated worker keeps input editing responsive. The chart supports net worth, net cash and investments, showing a simulation median, middle-80% band and budget-only reference. Known brokerage cash is excluded from market fluctuations. Assumptions expand inline; invalid drafts remain editable and are not persisted. Calculation tests cover budget equivalence, brokerage cash, contribution timing, overspending, distribution behaviour, reproducibility and horizon consistency. Database integration checks verify assumptions round-trip through the budget record.

Planned savings now accept active investment/pension accounts and Trading 212 connections as well as cash/debt accounts. Expense destinations retain their existing restriction. The budget summary and both deterministic and simulated forecasts route fixed savings to the selected asset type, excluding take-home pension contributions from accessible growth and the planned savings rate. Funding views and unavailable-destination detection use the expanded savings destination list.

## Overview dashboard

Overview is now a glanceable dashboard rather than a second copy of the Accounts, Budget and History pages. The net worth hero sits beside a "Worth knowing" feed: deterministic insights ranked by importance from recorded readings (new highs, streaks, debt changes, savings trend, emergency cover, goals), the budget (categories over pace) and the Analysis highlights (pace, category rises and falls, price rises, new regular payments, unusual payments). These fixed checks now stand in only until Gemini has written a set; see Gemini-written insights below. "This month" needs Endute and shares the Analysis page's cached 12-month ledger: spending pace, left to spend, budget health, payments coming up, top categories and biggest payments. "Your wealth" shows the biggest account moves since the previous reading, all recorded investments (connected holdings with unit-price movement, uninvested cash and investment accounts recorded as a balance), safety net and goals, and savings for the year. Each widget links to its detail page.

The per-account list, monthly budget figures and reserve coverage chart were removed from Overview because Accounts and Budget already hold them. The savings-between-readings and savings-rate charts moved to History. The development sample dashboard still renders the original mockup.

Verified with `pnpm check` and browser screenshots against mocked API responses at desktop, laptop and mobile widths in both themes, including no bank connection, an unrecorded month, a slow ledger and an empty ledger. Not checked against a live account in the browser.

## Category roles

Categories can be marked as spending, saving & investing, or ignored from the category editor on Analysis. The role is saved with the category list, returned on every ledger and transaction row, and applied in the shared analysis model, so Analysis, the Overview dashboard, budget tracking and the live budget all agree. Analysis shows a "Saved & invested" figure and states what was left out of spending; transaction rows and the CSV export show the role. A save that omits the role keeps the existing one. See [calculation rules](calculation-rules.md).

Verified with `pnpm check`, the DynamoDB integration suite against DynamoDB Local, and browser screenshots against mocked API responses. Not checked against a live account in the browser. Regular payments into saving or ignored categories no longer appear under Recurring or "Coming up", because those views total spending.

## Ranked amount charts

The horizontal bar charts on Accounts (working balances), Budget (spending breakdown, funding per payday) and Analysis (payment sizes) are now compact ranked lists: each row has its label, its exact value and a thin proportional bar, with no axis or label gutter. Up to twelve rows show at once (eight on narrow screens); anything beyond that is added into one final "smaller" row whose tooltip lists what it contains, replacing the "Show all" expander. Working balances gained a colour key for account types and lists amounts owed in their own section, on the same scale as balances held, rather than as bars pointing the other way. Verified with `pnpm check` and browser screenshots against mocked API responses.

## Balance strip and the app-wide pensions switch

Working balances on Accounts is now one strip drawn to scale: every account you hold is a segment, grouped into cash, investments and pensions, with the total you hold, the total you owe and the net above it. Money owed is not drawn as a separate or downward bar; it is hollowed out of the cash group (dimmed, hatched, and marked by a thin bracket beneath), so what stays solid is the cash left after debts. If debts exceed cash the whole cash group is hollowed and the sentence under the strip says so. The lists below give each account's exact amount; more than eight in a group fold into one "smaller" row.

The Overview's asset multi-select is replaced by a single "Include pensions" switch that applies across the app and is saved to the account, reusing the existing overview setting (pensions count when the stored list contains them, so no migration is needed; a stored selection that left out cash or investments now reads as "pensions excluded" or "included" only). It appears in the sidebar, in the More menu on phones, and beside the charts it changes. Switching it off removes pensions from Overview net worth, comparisons, composition and account moves, from the Accounts strip, and from the History series, net-worth change and totals in its charts. The History table, saved snapshots, budget, savings and goal calculations are unchanged. Verified with `pnpm check` and browser screenshots against mocked API responses; not checked against a live account.

Connected Trading 212 accounts are segments of the strip too, from their latest valuation, so its net figure agrees with a net worth recorded from the same balances. Investment holdings on Accounts now defaults to every investment: positions across all connected accounts (the same holding in two accounts is one slice), cash waiting in them, and investment accounts kept as a single balance such as a crypto exchange or another provider's ISA.

## Investment holdings panel

Investment holdings on Accounts is a ring beside a ranked list, split by Holding, Type or Account. Every holding has an investment type (shares & funds, bonds, crypto, commodities, cash or other): a first guess is read from its name (`guessInvestmentType`; a broker position and an account kept as one balance are read differently, so a share called Coinbase and an account called Coinbase differ), and "Edit types" on the panel sets it where the guess is wrong. Chosen types are one versioned record per user, keyed by broker ticker or `account:<id>`, returned with bootstrap and `overview_get`, and saved with `investments.saveTypes` (MCP `investments_save_types`).

The panel is built for any number of holdings. Colour follows the type, never the holding, so the same few checked colours cover a long list. Past seven rows the list keeps the largest six and adds the rest up into one row and one neutral slice, so every slice has a row beside it; "Show all" scrolls the full list in place without growing the card. A type or an account opens into its own holdings, with shares shown within it and a way back, which replaces the old account menu. Hovering a row or slice dims the others. The panel lays itself out by its own width with container queries: ring above the list in a narrow column, a smaller ring with each share under its value in a medium one.

## Recorded balances reach the accounts

Recording the current month now also saves each typed balance as that account's working balance, in the same transaction as the snapshot, and keeps the Trading 212 valuation fetched for it on the connection. Before this, the figures went only into the month's record, so Accounts kept showing older working balances and an older valuation. Corrections to a saved month still change only that month.

A bank refresh no longer saves accounts it has nothing new for. Unsynced accounts were being saved again on every refresh with an unchanged balance, which made their "Last updated" time look current. Verified with `pnpm check` and the DynamoDB integration suite against DynamoDB Local.

## Gemini-written insights

The "Worth knowing" feed is now written by Gemini. Recording a snapshot queues a generation, and a Regenerate button on the feed queues one on demand. The model is given the user's snapshots, budget plan and full transaction history as an in-memory SQLite database, explores it with its own SQL, and publishes five to seven insights with a tone and a link into the app. It is told which month the insights stay up for and what earlier sets said, so it writes things that hold for the month and does not repeat itself. Published pound amounts and percentages are checked against the query results; unsupported ones are sent back and finally dropped. The fixed checks remain as the feed for a user with no generated set, or where Gemini is not configured. Sandbox limits, the worker hand-off and what the model can see are described in the [deployment notes](../infra/README.md#gemini-insights).

Verified with `pnpm check`: unit tests cover the SQLite sandbox (limits, runaway statements, file access), the figure check, the tool-calling loop against a scripted model, the dataset built from a user's records, the request and run life cycle, and the Gemini request format against Google's published API schema. The sandbox was also run from a minified bundle on Node 24. The feed was checked in a browser against mocked API responses in each state (not yet generated, generating, generated, failed, Gemini not configured) at desktop and phone widths. Not run against the live Gemini API, on Lambda, or through `terraform validate` and `terraform test`: none of those were reachable from the environment this was written in.

The first generation in production never reported back and the feed sat on "generating" until the six-minute stall. The worker logs were not available to find out why, so the worker now reports instead: it saves what it is doing as it goes (shown on the feed), gives up with the stage it was in shortly before its time limit rather than be cut off by it, and a job the platform delivers again after its worker died is marked failed with the stage it died in. The SQL process is also stopped if it does not start within 20 seconds or holds more than 300 MB (SQLite allocates outside the JavaScript heap, which the earlier limit did not cover), and the worker has 1024 MB. Verified with unit tests only; the cause of the first failure is not known.

The first set that did arrive read as shallow and wordy, and called a late salary payment a refund because the bank feed labels it "Monzo Refund". The prompt now asks for one-line details (about 100 characters) that add a cause rather than restate the title, tells the model that merchant and category labels are guesses to be checked against size, timing and other months, to rule out timing explanations (a snapshot before pay day, late pay, a card read before it is cleared) before reporting a change, and not to restate figures the dashboard already shows. Transactions now carry the account they are on, so the model can tell a card from a current account; this sends the bank's account names to Gemini, which were left out before. The model is asked for its high thinking level and a run may take eight minutes (worker limit 600 seconds, stall after eleven minutes). A set written again in the same month replaces the previous one instead of being told to avoid its topics. Verified with unit tests only: whether the insights read better has to be judged on a live run.

## Committed spending on the balance strip

With a bank feed connected, the regular outgoing payments still expected by the end of the month are always carved out of the cash group next to what is owed: dotted and dimmed less than debt, with an amber bracket beneath where debt has a red one. Neither carve-out has a minimum width; a bracket is simply left out when the stretch it would mark is under 12px, and the shading stays. The figures gain Committed and Free cash (cash after debts and committed spending), and a "Committed this month" list gives each payment with its expected date. A payment counts from today until its expected date has passed, then drops out whether or not it was seen in the transactions. Net worth is unchanged.

A "Free cash only" switch sits beside "Include pensions", saved with the account in the existing overview setting (`subtractCommitted`, off until chosen) and shown when there is a debt or a bank feed. With it on, what is owed and committed is no longer marked on the cash but taken off it: cash is drawn as one "Free cash" slice of what remains, every share is of that reduced total, the Cash list ends in the Owed and Committed deductions, and the headline reads "Net worth after committed spending". When more is owed and committed than there is cash, no cash is drawn and the shortfall comes off the headline.

Expected dates for monthly, quarterly and annual payments now keep their day of the month instead of adding 30.44, 91.31 or 365.25 days, which had put a payment made on the 1st of a 31-day month back into the same month. Saving the overview setting keeps any choice the caller leaves out, so the pensions switch and this one cannot overwrite each other.

Verified with `pnpm check` and browser screenshots of the strip in both themes, including a case where both carve-outs are too narrow to bracket.

The figures beside the net worth are now a sum that starts from cash: Cash − Owed − Committed = Free cash (Cash − Owed = Cash after debts with the switch off), with the signs drawn in and exact pence so it always adds up. It replaced a row that opened with Held, which includes investments and pensions and so read as a sum that did not add up. The sentence under the strip no longer repeats what is left; it names what is owed and committed, and says so when they come to more than the cash held.

## Monzo transaction import

Analysis no longer needs Endute: a ready Monzo connection imports its current accounts' transactions into the same store, at most every 15 minutes on the existing schedule and at once on Refresh. A transaction that Endute already imported is recognised by Monzo's own transaction ID and kept as one row, with its category and exclusion; only a changed amount is carried over. The first import covers the last 89 days, which is all Monzo serves after sign-in. Flex transactions, webhooks and a full-history backfill at sign-in are not implemented. Tested against DynamoDB Local with a mocked Monzo; not yet run against the live Monzo API. See [Monzo integration](monzo-integration.md#transactions).

## Live budget by category

Live budget no longer shows one figure for the month. Every budget category is an envelope: a tile whose level drains as it is spent, with a line for where the level should be by tonight. Everyday budgets run by the week or by the month. The period is a saved mode (`liveBudgetPeriod`), not a view: in weekly mode each budget gets a week's share of the monthly amount, refills every Monday and carries nothing over, so an overspend last week no longer shows as over this week. Each category can be set to reset, roll over or be treated as a fixed bill. Rolling categories become pots that carry unspent money and overspends forward, with an editable carried-in amount; pots and bills stay monthly. Money can be moved into an everyday budget from another for the current period (`liveBudgetMoves`), and undone. In weekly mode each everyday budget is also checked against its calendar month: one that is running ahead of the month's pace is flagged on its tile and in the summary, and its detail shows the month so far. Moving money is one tool in the envelope's detail: pick the envelope it comes from (or the envelope itself, to hold part of this week back as `liveBudgetHolds`), choose the amount on a slider, and read what changes for both envelopes, this week and against the month, before anything is saved. The track is coloured by what the money does (clears this week's overspend, closes the month's gap, extra to spend), quick amounts jump to where each job is done, and the two tiles involved show the result as a preview while the slider moves. A move made in a week counts in the month too, so it shows in monthly mode. Money set aside either way is hatched off the top of the envelope, and both can be undone. Selecting an envelope shows what was spent, the last six periods and the sum behind its figure, beside the grid on a wide screen and as a sheet on a phone or tablet. The summary shows what is left for the period, a figure that accrues by the second for what is free to spend right now, and when the budgets refill. Overview's "Left to spend" follows the saved period. The behaviours are stored on the budget as `liveBudgetExclusions` (fixed bills, as before) and `liveBudgetRollovers`; `liveBudgetExcludedCategoryIds` is no longer used and is dropped on the next budget save. See [calculation rules](calculation-rules.md#live-budget).

Overview's "Left to spend" now paces the resetting categories only, so spending in a category with no budget, uncategorised spending, pots and fixed bills no longer count against it.

A pot's detail offers "Reset pot to £0", which writes off what it is overdrawn by (or clears out what is in it) and can be undone for the rest of the month. Every envelope's detail also says in one line where its money usually goes: the three places it was spent at most often over the past year, so an envelope with nothing spent yet still says what it is for. In weekly mode an everyday envelope's detail lists, under what was spent this week, what was spent earlier in the month with its total, so a month that is over budget because of earlier weeks can be explained. The net worth chart on Overview has its value labels on the right.

Verified with `pnpm check` and browser screenshots against mocked API responses at desktop and phone widths in both themes, including changing a category to roll over and setting its carried-in amount. Not checked against a live account or DynamoDB. A pot whose rollover started more than 24 months ago is only totalled over the loaded range, and the page says so.

## Budget opens on the live budget

Budget and Live budget are one destination. Budget, in the sidebar and the phone tab bar, opens the live budget at `/budget`; the plan it is worked out from (income, expenses, planned savings, the cash and investment split, reserves and goals) is one step in at `/budget/plan`, reached from the cog in the page heading, with a way back beside its title. The old `/live` address goes to `/budget`. Links from Overview go to whichever of the two they are about.

The balance forecast moved from the top of the plan to a Forecast tab on Analysis, beside Trends. It follows the saved plan, and its assumptions still save as they change. The month and history controls of Analysis are hidden on that tab, since the forecast always starts from the latest recorded balances. The plan links to it.

Without a bank connection there is no spending to show, so Budget opens the plan directly and the forecast stays at the top of it, as before.

Verified with `pnpm check` and by clicking through the app in a browser against mocked API responses at desktop and phone widths: Budget from the sidebar and the tab bar, the cog and the way back, the forecast tab and a saved change to its assumptions, the old `/live` address, an account with no bank connection and one with no budget.

## Open layout

The app no longer puts every block in a card. Content sits on the page ground; only things that can be picked up or opened keep a surface (envelope tiles, account tiles, the update-balances nudge, dialogs and menus). Sections are separated by space and one hairline, blocks side by side by a vertical hairline (`divided()` in `components/open.tsx`), and headline figures are large with pence set smaller. The sidebar has no border and marks the current page with weight, an accent icon and a dot; tabs are underlined over a hairline; toggle groups are borderless with the chosen option on a soft fill; buttons are pills. `Widget`, `ChartFrame`, the Analysis `Section` and `DataTable` lost their frames, so every page built from them follows. Chart strokes that cut a shape out of its background use `--paper-bg`, which is the page ground outside a `Paper` and the surface inside one.

Two pages changed in content as well as look:

- Overview replaces the single "Left to spend" widget with a strip for the saved budget period: what is left, the daily amount that keeps inside it, and a compact tile per everyday envelope with its level, each linking to Budget. Net worth is the headline figure above an area chart, beside the "Worth knowing" list.
- Accounts shows each account as a tile: balance, change since the previous recorded month, a trend line from recorded months, type, provider and when it was last updated. A connection with nothing to total shows what it needs instead. The tile opens the account (edit for a manual one, manage for a connection) and has the same action menu as the table row. The table is still there behind a Tiles/Table switch, remembered on the device (`wealth.accounts.view`), and tiles follow the table's saved row order.

History leads with the latest recorded net worth and what was saved between readings; Analysis keeps its tabs and content with the frames removed. The live budget and the budget plan take the shared styles (pills, tabs, frameless tables) but were not redesigned. The development sample dashboard still renders the original card mockup.

Verified with `pnpm check` and browser screenshots against mocked API responses: Overview, Accounts, History and every Analysis tab at desktop width in dark, Overview and Accounts in light, the four pages at phone width, Budget and the budget plan, and opening an account from a tile, a tile's menu and the table view. Not checked against a live account or the real API.

## Scheduled balance refresh

Connected balances used to change only on Refresh, on recording a snapshot or on connecting. The five-minute transaction job now reads them first (`ScheduledBalances` in `application/balance-refresh.ts`): Endute every run, Monzo and Trading 212 once 15 minutes have passed since the last read. Each connection fails on its own and never holds up the import. Endute is read without a lease and saved only when something changed; Monzo and Trading 212 go through the same refresh as the buttons, so their "updated" time moves on every read. A rate-limited Monzo now keeps a wait on the connection for the schedule.

An owner with only a Trading 212 connection is registered for the schedule too, and stays registered while that connection exists. The open app reloads its data every five minutes while visible.

A scheduled read changes a connection's version, so saving a selection or disconnecting from a dialog left open across one reports a conflict and reloads, as any other concurrent change does. Recording a snapshot in the second or two a scheduled read holds a connection is asked to retry.

Verified with `pnpm check` and the DynamoDB integration tests. Not checked against live Monzo, Endute or Trading 212 accounts, and the in-app reload was not exercised in a browser.

## Ledger loading and the Accounts summary

Committed spending is worked out in the browser from about 13 months of transactions, so it can only appear once the whole ledger has arrived. The ledger used to come 500 entries a request, one request after another, and each request categorised its rows with ten keyed batch reads sent in turn. `analysis.ledger` now reads up to four stored pages a request (2,000 entries), categorises each page while the next is being read, and sends each page's batch reads together (`batches` in `storage/electro.ts`). The cursor and the entries are unchanged, so the web app needed no change to read it.

On Accounts the summary above the accounts (the headline, the sum beside it and the bar) is a placeholder until committed spending is known, instead of showing figures that then change. The accounts underneath show straight away, since nothing in them depends on it.

Verified with `pnpm check`, the DynamoDB integration tests (2,100 rows: 2,000 then 100, each once, newest first) and in a browser against a seeded local app, where 2,472 transactions arrived in two requests. The time saved was not measured against the deployed API.

## Sorting payments from the budget

The live budget is also where payments are sorted, so the budget can be managed without leaving
the page.

- A payment in an envelope's list opens to be moved: to another envelope, to a category no
  envelope counts, or out of spending. An envelope fed by several categories asks which one.
  One switch makes the choice a rule for every payment from that merchant; a payment with no
  known merchant cannot have one.
- A move of one payment is saved as a category chosen by hand (`categories.assign`), or
  `analysis.exclude` for "Not spending". A move for a merchant saves a rule (`rules.save`).
  Each can be undone from the notice in the same panel, which puts back the category, the
  exclusion or the earlier rule.
- An envelope has a "Set up" tab: the monthly amount of each plan line behind it, the
  transaction categories that count towards it, and how it behaves. Adding or removing plan
  lines stays on the budget plan.
- "To sort" sits above the envelopes while anything is uncounted: this month's spending with no
  category, each with the envelope the same merchant's payments usually go to, and categories
  with spending but no envelope, which can be given one. It replaces the read-only
  "No budget yet" list.

Verified with `pnpm check` and in a browser against a seeded local app, on a phone-sized and a
desktop screen: moving a payment and undoing it, a merchant rule and undoing it, accepting a
"To sort" suggestion, changing an amount, and unlinking and relinking a category.

## Net worth trend on the Overview

The net worth chart can carry a trend: a shaded range for where the total would be if it kept
changing as it has, over 6, 12 or 24 months.

- `netWorthTrend` in the domain package takes the last 12 monthly changes and uses the lower
  quartile, the median and the upper quartile as the slow, typical and fast pace. It assumes no
  growth rate and no future contributions, and gives nothing until there are 6 monthly changes.
  It never looks further ahead than the history it is drawn from is long.
- The caption gives the range in round figures and when the next round-figure total would be
  reached at the fast and the slow pace. It shows unless it has been switched off, a choice kept on the device.
- It follows the pension switch, so the trend is for the same total the chart shows.

Verified with `pnpm check` and in a browser against a seeded local app with 18 monthly snapshots.

## Categorisation that learns from corrections

Gemini was categorising each transaction knowing only the category names, so a correction taught it nothing, one merchant got different answers on different days, and refunds were filed as income. Three things change that:

- **Merchant memory.** The worker reads how each merchant's earlier transactions were categorised. Where the user's own choices for a merchant all agree, the next transaction takes that category without being sent to Gemini. Otherwise the history goes to Gemini with the transaction. It is evidence rather than a rule: one correction against a settled automatic history stays an exception until it is repeated, a person has to be paid for the same thing twice, and money in and money out are remembered apart. Rules still decide first.
- **A clearer prompt on a better model.** The prompt says to follow the user's choices, to keep a merchant in one category unless the descriptions differ in kind, and that money back from a merchant the user pays is a refund for that merchant's category. Categorisation moves from `gemini-3.1-flash-lite` to `gemini-3.8-flash`.
- **A review list.** An automatic category is flagged when it differs from where the merchant usually goes, when Gemini calls it a guess, or when it is a first payment of £50 or more to a merchant. This month's flagged payments appear under "To sort" on Budget with one tap to keep the category or change it; either way it becomes the user's own choice and is remembered.

"Recategorise all" now shows what it would send and roughly cost before it runs, from `categories.estimate`. Google Search grounding was considered and left out: it could not be tested here against the Batch API with a JSON schema, and it would not have fixed the errors found.

Verified with `pnpm check` and the DynamoDB integration suite against DynamoDB Local, which covers the worker end to end with a scripted model. The new "To sort" section and the cost panel were checked in a browser at phone and desktop widths. The request to Gemini itself was not run against Google from the build environment, which has no API key: watch the Categories panel for "Needs attention" after the first batch.
