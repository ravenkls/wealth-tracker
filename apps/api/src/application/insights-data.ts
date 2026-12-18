import {
  categoryRole,
  emergencyCoverage,
  includesPensions,
  monthlyLine,
  readingAt,
} from "@wealth/domain";
import type { CategoryRole } from "@wealth/domain";
import type { LedgerEntry } from "./ledger";
import type { SandboxTable, SandboxValue } from "./insights-sandbox";
import type { WealthService } from "./wealth-service";

export type InsightsSource = Pick<
  Awaited<ReturnType<WealthService["bootstrap"]>>,
  "snapshots" | "metrics" | "budget" | "budgetSummary" | "projections" | "overview"
>;
export interface InsightsDataInput {
  source: InsightsSource;
  // Null when no bank is connected, so there are no transactions to read.
  entries: readonly LedgerEntry[] | null;
  // False when the oldest transactions were left out to keep the run bounded.
  entriesComplete: boolean;
  categories: readonly { name: string; budgetCategory?: string | null; countsAs?: CategoryRole }[];
  // The date in Europe/London.
  today: string;
}
const pounds = "Integer pence. Divide by 100.0 for pounds; never add pounds and pence together.";
const dropEmpty = <T extends Record<string, unknown>>(value: T) =>
  Object.fromEntries(
    Object.entries(value).filter(([, item]) => item !== null && item !== undefined),
  );

// One user's finances as tables the model can query, plus the plan-level figures that have no
// natural table.
export function buildInsightsData(input: InsightsDataInput) {
  const { source, today } = input;
  const withPensions = includesPensions(source.overview);
  const transactions = (input.entries ?? [])
    .filter((entry) => entry.currency === "GBP" && entry.date <= today)
    .sort((a, b) => a.date.localeCompare(b.date));
  const tables: SandboxTable[] = [
    {
      name: "transactions",
      description:
        "Imported bank transactions from every connected account, oldest first. Transactions the user excluded are already left out. Spending in a period is -SUM(amount_pence) WHERE counts_as = 'spending' AND amount_pence < 0; money in (pay, refunds) is the positive rows with counts_as = 'spending'.",
      columns: [
        { name: "date", type: "TEXT", description: "Booking date, YYYY-MM-DD." },
        { name: "month", type: "TEXT", description: "YYYY-MM of the booking date." },
        {
          name: "amount_pence",
          type: "INTEGER",
          description: `Negative is money out, positive is money in. ${pounds}`,
        },
        {
          name: "merchant",
          type: "TEXT",
          description:
            "Who it was paid to or received from, as the bank feed guessed it. Sometimes wrong, or 'Unknown merchant'.",
        },
        { name: "description", type: "TEXT", description: "The bank's own description." },
        {
          name: "account",
          type: "TEXT",
          description:
            "Which of the user's accounts it is on: a current account, a credit card, a business account.",
        },
        {
          name: "category",
          type: "TEXT",
          description:
            "The category an automatic categoriser or the user gave it, or 'Uncategorised'. Sometimes wrong.",
        },
        {
          name: "counts_as",
          type: "TEXT",
          description:
            "'spending' (ordinary spending and income), 'saving' (money put into savings or investments: not spending, still kept) or 'ignored' (transfers between the user's own accounts: leave out of everything).",
        },
      ],
      rows: transactions.map((entry) => [
        entry.date,
        entry.date.slice(0, 7),
        Math.round(entry.amount),
        entry.merchant,
        entry.description.slice(0, 120),
        entry.account.slice(0, 80),
        entry.category ?? "Uncategorised",
        entry.countsAs,
      ]),
    },
    {
      name: "categories",
      description: "The user's transaction categories.",
      columns: [
        { name: "name", type: "TEXT", description: "Matches transactions.category." },
        { name: "counts_as", type: "TEXT", description: "As transactions.counts_as." },
        {
          name: "budget_category",
          type: "TEXT",
          description: "The budget_lines.category it is tracked against, if any.",
        },
      ],
      rows: input.categories.map((category) => [
        category.name,
        categoryRole(category),
        category.budgetCategory ?? null,
      ]),
    },
    {
      name: "snapshots",
      description:
        "Net worth as the user recorded it, one row per month, oldest first. Months can be missing.",
      columns: [
        { name: "month", type: "TEXT", description: "YYYY-MM." },
        {
          name: "recorded_on",
          type: "TEXT",
          description: "YYYY-MM-DD the balances were read, when known.",
        },
        { name: "cash_pence", type: "INTEGER", description: `Cash less debts. ${pounds}` },
        { name: "investments_pence", type: "INTEGER", description: pounds },
        { name: "pensions_pence", type: "INTEGER", description: pounds },
        {
          name: "net_worth_pence",
          type: "INTEGER",
          description: withPensions
            ? "Cash, investments and pensions: the total the user sees."
            : "Cash and investments only: the user has chosen to leave pensions out of their total.",
        },
        { name: "notes", type: "TEXT", description: "The user's own note for the month." },
      ],
      rows: source.snapshots.map((snapshot) => [
        snapshot.month,
        readingAt(snapshot)?.slice(0, 10) ?? null,
        snapshot.cash,
        snapshot.investmentTotal,
        snapshot.pensions,
        snapshot.cash + snapshot.investmentTotal + (withPensions ? snapshot.pensions : 0),
        snapshot.notes.slice(0, 200) || null,
      ]),
    },
    {
      name: "account_balances",
      description:
        "Each account's balance in each snapshot. Months recorded as totals only have no rows here.",
      columns: [
        { name: "month", type: "TEXT", description: "YYYY-MM, as snapshots.month." },
        { name: "account", type: "TEXT", description: "The account's name." },
        {
          name: "kind",
          type: "TEXT",
          description: "'cash', 'debt' (balance is negative), 'investment' or 'pension'.",
        },
        { name: "balance_pence", type: "INTEGER", description: pounds },
      ],
      rows: source.snapshots.flatMap((snapshot) => [
        ...snapshot.balances.map((row): SandboxValue[] => [
          snapshot.month,
          row.name,
          row.kind,
          row.balance,
        ]),
        ...snapshot.investments.map((row): SandboxValue[] => [
          snapshot.month,
          row.name,
          "investment",
          row.total,
        ]),
      ]),
    },
    {
      name: "holdings",
      description: "Individual investment positions in each snapshot, for connected brokerages.",
      columns: [
        { name: "month", type: "TEXT", description: "YYYY-MM, as snapshots.month." },
        { name: "account", type: "TEXT", description: "The brokerage account's name." },
        { name: "ticker", type: "TEXT", description: "" },
        { name: "name", type: "TEXT", description: "" },
        { name: "quantity", type: "REAL", description: "Units held." },
        { name: "value_pence", type: "INTEGER", description: pounds },
      ],
      rows: source.snapshots.flatMap((snapshot) =>
        snapshot.investments.flatMap((account) =>
          account.positions.map((position): SandboxValue[] => [
            snapshot.month,
            account.name,
            position.ticker,
            position.name,
            position.quantity,
            position.value,
          ]),
        ),
      ),
    },
    {
      name: "savings",
      description:
        "What was earned, saved and spent between one snapshot and the next, worked out from the recorded balances (not from transactions). Only intervals with complete records appear.",
      columns: [
        { name: "month", type: "TEXT", description: "The snapshot that ends the interval." },
        { name: "period_start", type: "TEXT", description: "YYYY-MM-DD." },
        { name: "period_end", type: "TEXT", description: "YYYY-MM-DD." },
        { name: "income_pence", type: "INTEGER", description: pounds },
        {
          name: "saved_pence",
          type: "INTEGER",
          description: `Negative when savings fell. ${pounds}`,
        },
        { name: "spending_pence", type: "INTEGER", description: pounds },
        {
          name: "savings_rate",
          type: "REAL",
          description: "saved / income as a fraction (0.25 is 25%).",
        },
      ],
      rows: source.metrics.flatMap(({ month, result }): SandboxValue[][] =>
        result.status === "complete"
          ? [
              [
                month,
                result.start.slice(0, 10),
                result.end.slice(0, 10),
                result.income,
                result.saved,
                result.spending,
                result.rate,
              ],
            ]
          : [],
      ),
    },
    {
      name: "budget_lines",
      description: "The user's monthly budget plan.",
      columns: [
        { name: "kind", type: "TEXT", description: "'expense' or 'saving'." },
        { name: "name", type: "TEXT", description: "" },
        {
          name: "category",
          type: "TEXT",
          description: "Budget category; matches categories.budget_category.",
        },
        {
          name: "monthly_pence",
          type: "INTEGER",
          description: `Planned amount per month (annual lines are spread over twelve). ${pounds}`,
        },
        { name: "essential", type: "INTEGER", description: "1 for an essential expense." },
      ],
      rows: (["expenses", "savingsAllocations"] as const).flatMap((section) =>
        (source.budget?.plan[section] ?? []).map((line): SandboxValue[] => [
          section === "expenses" ? "expense" : "saving",
          line.name,
          line.category ?? null,
          monthlyLine(line),
          line.essential ? 1 : 0,
        ]),
      ),
    },
  ];
  const plan = source.budget?.plan ?? null;
  const summary = source.budgetSummary;
  const projections = source.projections;
  const coverage = plan ? emergencyCoverage(plan, source.snapshots) : null;
  const arrival = (
    goal: { reached: boolean; month: string | null; months: number | null } | null | undefined,
  ) =>
    goal
      ? goal.reached
        ? "already reached"
        : goal.month
          ? { expected_month: goal.month, months_away: goal.months }
          : "not on course at the recent saving pace"
      : null;
  const facts = dropEmpty({
    today,
    net_worth_counts_pensions: withPensions,
    transactions: input.entries
      ? dropEmpty({
          count: transactions.length,
          first_date: transactions[0]?.date ?? null,
          last_date: transactions.at(-1)?.date ?? null,
          note: input.entriesComplete
            ? null
            : "Older transactions exist but were left out. Do not treat first_date as when the accounts were opened.",
        })
      : "No bank is connected, so the transactions table is empty.",
    budget:
      plan && summary
        ? dropEmpty({
            monthly_income_pence: summary.income,
            planned_monthly_spending_pence: summary.spending,
            planned_monthly_saving_pence: summary.explicitSavings,
            unallocated_monthly_surplus_pence: summary.surplus,
            planned_savings_rate: summary.plannedSavingsRate,
            cash_goal_pence: plan.cashGoal,
            end_of_year_cash_goal_pence: plan.endOfYearGoal,
            house_deposit_goal_pence: plan.depositGoal,
          })
        : null,
    emergency_fund:
      coverage && !coverage.configurationReason && coverage.current?.months != null
        ? dropEmpty({
            months_of_essentials_covered: Math.round(coverage.current.months * 10) / 10,
            target_months: coverage.targetMonths,
            shortfall_pence: coverage.shortfall,
            monthly_essentials_pence: coverage.monthlyEssentials,
          })
        : null,
    saving_pace: projections
      ? dropEmpty({
          average_saved_per_month_pence: projections.monthlySaved,
          average_cash_saved_per_month_pence: projections.monthlyCash,
          savings_rate_this_calendar_year: projections.yearRate,
          savings_rate_last_three_readings: projections.recentRate,
          savings_rate_three_readings_before_that: projections.previousRate,
          projected_cash_at_year_end_pence: projections.projectedYearEndCash,
          cash_goal: arrival(projections.cashGoal),
          house_deposit: projections.deposit
            ? dropEmpty({
                counted_towards_it_pence: projections.deposit.eligible,
                arrival: arrival(projections.deposit.arrival),
              })
            : null,
        })
      : null,
  });
  return { tables, facts };
}
