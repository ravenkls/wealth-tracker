import { canonicalCategory, categoryRole, type CategoryRole } from "./categories";
import { monthlyBudgets, type LiveBudgetTotals, type TrackingStatus } from "./budget-tracking";
import { pence, type Pence } from "./money";
import { month as toMonth, type Month } from "./month";
import type { BudgetMove, BudgetPlan } from "./models";

// What happens to a budget category when the month ends. A fixed bill is checked off rather
// than paced, and stays out of what is left to spend.
export type BudgetBehaviour = "reset" | "roll" | "fixed";
// How often the everyday budgets start again: every Monday or on the 1st.
export type BudgetPeriod = "week" | "month";
// Money spent on one day in one transaction category, as positive pence.
export interface DatedSpend {
  date: string;
  categoryId: string | null;
  amount: number;
}
// Days of the month, both inclusive.
export interface BudgetWeek {
  from: number;
  to: number;
}
// One week or one month, as dates. A week is named by its Monday and a month by YYYY-MM.
export interface BudgetSpan {
  key: string;
  from: string;
  to: string;
  days: number;
}
export interface CategoryBudget {
  name: string;
  behaviour: BudgetBehaviour;
  budget: Pence;
  categoryIds: string[];
  // Spent this month, whatever the period.
  spent: Pence;
  // The period's budget before any money moved, what moved in (or out, negative) and the two
  // together. A pot or a fixed bill always has the month's figures here.
  share: Pence;
  moved: Pence;
  allowance: Pence;
  periodSpent: Pence;
  // Earlier periods, oldest first, back to the first transaction.
  history: (BudgetSpan & { allowance: Pence; spent: Pence })[];
  // Carried into this month; zero unless the category rolls over.
  carried: Pence;
  since: Month | null;
}
export interface CategoryBudgets {
  month: Month;
  days: number;
  day: number;
  weeks: BudgetWeek[];
  week: number;
  period: BudgetPeriod;
  // The period today falls in, and how many of its days have started.
  span: BudgetSpan & { day: number };
  budgets: CategoryBudget[];
  // Spending this month in categories no monthly budget line covers.
  unbudgeted: { id: string; name: string; spent: Pence }[];
  uncategorised: Pence;
}

const DAY = 86400000;
const HISTORY = 6;
const time = (date: string) => Date.parse(`${date}T00:00:00Z`);
const addDays = (date: string, days: number) =>
  new Date(time(date) + days * DAY).toISOString().slice(0, 10);
const nextMonth = (value: Month) => {
  const [year, number] = value.split("-").map(Number);
  return toMonth(
    number === 12
      ? `${String(year! + 1).padStart(4, "0")}-01`
      : `${value.slice(0, 4)}-${String(number! + 1).padStart(2, "0")}`,
  );
};
// Monday-to-Sunday weeks, cut off at the edges of the month.
export function monthWeeks(value: Month): BudgetWeek[] {
  const [year, number] = value.split("-").map(Number);
  const days = new Date(Date.UTC(year!, number!, 0)).getUTCDate();
  const firstWeekday = (new Date(Date.UTC(year!, number! - 1, 1)).getUTCDay() + 6) % 7;
  const weeks: BudgetWeek[] = [];
  for (let from = 1; from <= days;) {
    const to = Math.min(days, from + 6 - (from === 1 ? firstWeekday : 0));
    weeks.push({ from, to });
    from = to + 1;
  }
  return weeks;
}
// The whole Monday-to-Sunday week, or the calendar month, that a date falls in. A week is not
// cut at the month's edge: it is a budget of its own.
export function budgetSpan(period: BudgetPeriod, date: string): BudgetSpan {
  if (period === "week") {
    const from = addDays(date, -((new Date(time(date)).getUTCDay() + 6) % 7));
    return { key: from, from, to: addDays(from, 6), days: 7 };
  }
  const key = date.slice(0, 7);
  const [year, number] = key.split("-").map(Number);
  const days = new Date(Date.UTC(year!, number!, 0)).getUTCDate();
  return { key, from: `${key}-01`, to: `${key}-${String(days).padStart(2, "0")}`, days };
}
// A week's budget is a fifty-second of the year's, so every week gets the same amount.
export const periodShare = (budget: number, period: BudgetPeriod) =>
  pence(period === "week" ? Math.round((budget * 12) / 52) : budget);
// Every monthly budget category with its spending. The budgets that reset do so each `period`:
// a week or month starts with its full share whatever happened in the one before. A category
// that rolls over carries what earlier months left behind. Past periods use today's budget amount.
export function categoryBudgets(input: {
  plan: BudgetPlan;
  categories: readonly {
    id: string;
    name: string;
    budgetCategory?: string | null;
    countsAs?: CategoryRole;
  }[];
  spending: readonly DatedSpend[];
  today: string;
  period?: BudgetPeriod;
}): CategoryBudgets {
  const period = input.period ?? "month";
  const current = toMonth(input.today.slice(0, 7));
  const day = Number(input.today.slice(8, 10));
  const weeks = monthWeeks(current);
  const days = weeks.at(-1)!.to;
  const week = weeks.findIndex((span) => day <= span.to);
  const span = budgetSpan(period, input.today);
  const amounts = monthlyBudgets(input.plan);
  const names = [...amounts.keys()];
  const fixed = new Set(
    (input.plan.liveBudgetExclusions ?? []).map((name) => canonicalCategory(name, names)),
  );
  const rollovers = new Map(
    (input.plan.liveBudgetRollovers ?? []).map((rollover) => [
      canonicalCategory(rollover.category, names),
      rollover,
    ]),
  );
  const behaviourOf = (name: string): BudgetBehaviour =>
    fixed.has(name) ? "fixed" : rollovers.has(name) ? "roll" : "reset";
  // Saving and ignored categories take no part: their transactions count nowhere.
  const known = new Map(input.categories.map((category) => [category.id, category]));
  const linked = new Map<string, string>();
  for (const category of input.categories) {
    const name = canonicalCategory(category.budgetCategory, names);
    if (categoryRole(category) === "spending" && name && amounts.has(name))
      linked.set(category.id, name);
  }
  const byDate = new Map<string, [date: string, amount: number][]>();
  const loose = new Map<string, number>();
  let uncategorised = 0;
  let first = input.today;
  for (const item of input.spending) {
    if (item.date > input.today) continue;
    if (item.date < first) first = item.date;
    const name = item.categoryId ? linked.get(item.categoryId) : undefined;
    if (name) byDate.set(name, [...(byDate.get(name) ?? []), [item.date, item.amount]]);
    else if (item.date.startsWith(current)) {
      const category = item.categoryId ? known.get(item.categoryId) : undefined;
      if (!category) uncategorised += item.amount;
      else if (categoryRole(category) === "spending")
        loose.set(category.id, (loose.get(category.id) ?? 0) + item.amount);
    }
  }
  const between = (name: string, from: string, to: string) =>
    pence(
      Math.round(
        (byDate.get(name) ?? []).reduce(
          (sum, [date, amount]) => (date >= from && date <= to ? sum + amount : sum),
          0,
        ),
      ),
    );
  // Money only moves between two budgets that both still reset.
  const moves = (input.plan.liveBudgetMoves ?? []).flatMap((move) => {
    const from = canonicalCategory(move.from, names);
    const to = canonicalCategory(move.to, names);
    return from &&
      to &&
      [from, to].every((name) => amounts.has(name) && behaviourOf(name) === "reset")
      ? [{ ...move, from, to }]
      : [];
  });
  const movedIn = (name: string, key: string) =>
    moves.reduce(
      (sum, move) =>
        move.period !== key
          ? sum
          : sum + (move.to === name ? move.amount : 0) - (move.from === name ? move.amount : 0),
      0,
    );
  const past: BudgetSpan[] = [];
  for (let earlier = budgetSpan(period, addDays(span.from, -1)); past.length < HISTORY;) {
    if (earlier.to < first) break;
    past.unshift(earlier);
    earlier = budgetSpan(period, addDays(earlier.from, -1));
  }
  const monthSpan = budgetSpan("month", input.today);
  const budgets = names.map((name): CategoryBudget => {
    const budget = amounts.get(name)!;
    const behaviour = behaviourOf(name);
    const rollover = rollovers.get(name);
    const spent = between(name, monthSpan.from, input.today);
    const everyday = behaviour === "reset";
    const share = periodShare(budget, everyday ? period : "month");
    const moved = everyday ? movedIn(name, span.key) : 0;
    let carried = 0;
    if (behaviour === "roll") {
      carried = rollover!.opening;
      for (let earlier = rollover!.since; earlier < current; earlier = nextMonth(earlier)) {
        const months = budgetSpan("month", `${earlier}-01`);
        carried += budget - between(name, months.from, months.to);
      }
    }
    return {
      name,
      behaviour,
      budget: pence(budget),
      categoryIds: [...linked].filter(([, target]) => target === name).map(([id]) => id),
      spent,
      share,
      moved: pence(moved),
      allowance: pence(share + moved),
      periodSpent: everyday ? between(name, span.from, input.today) : spent,
      history: everyday
        ? past.map((earlier) => ({
            ...earlier,
            allowance: pence(share + movedIn(name, earlier.key)),
            spent: between(name, earlier.from, earlier.to),
          }))
        : [],
      carried: pence(Math.round(carried)),
      since: behaviour === "roll" ? rollover!.since : null,
    };
  });
  return {
    month: current,
    days,
    day,
    weeks,
    week,
    period,
    span: { ...span, day: Math.round((time(input.today) - time(span.from)) / DAY) + 1 },
    budgets,
    unbudgeted: input.categories
      .filter((category) => loose.has(category.id))
      .map((category) => ({
        id: category.id,
        name: category.name,
        spent: pence(Math.round(loose.get(category.id)!)),
      })),
    uncategorised: pence(Math.round(uncategorised)),
  };
}
// Where an everyday budget stands in its period, against how far through it today is.
export function budgetPosition(
  all: Pick<CategoryBudgets, "span">,
  row: Pick<CategoryBudget, "allowance" | "periodSpent">,
) {
  const elapsed = all.span.day / all.span.days;
  const left = row.allowance - row.periodSpent;
  const status: Exclude<TrackingStatus, "unlinked"> =
    left < 0 ? "over" : row.periodSpent > row.allowance * elapsed ? "ahead" : "on-track";
  return { allowance: row.allowance, spent: row.periodSpent, left, elapsed, status };
}
// The budgets that reset, as one total for pacing over their period.
export function everydayTotals(
  budgets: readonly Pick<CategoryBudget, "behaviour" | "allowance" | "periodSpent">[],
): LiveBudgetTotals {
  const everyday = budgets.filter((row) => row.behaviour === "reset");
  return {
    budget: pence(everyday.reduce((sum, row) => sum + row.allowance, 0)),
    spent: pence(everyday.reduce((sum, row) => sum + row.periodSpent, 0)),
  };
}
// Moves money from one everyday budget to another for one period, and forgets moves from
// periods too old to show.
export function withBudgetMove(
  plan: Pick<BudgetPlan, "liveBudgetMoves">,
  move: BudgetMove,
  today: string,
): Required<Pick<BudgetPlan, "liveBudgetMoves">> {
  const oldest = addDays(today, -200);
  const starts = (key: string) => (key.length === 7 ? `${key}-01` : key);
  return {
    liveBudgetMoves: [
      ...(plan.liveBudgetMoves ?? []).filter((earlier) => starts(earlier.period) >= oldest),
      ...(move.amount > 0 ? [move] : []),
    ],
  };
}
export function withoutBudgetMove(
  plan: Pick<BudgetPlan, "liveBudgetMoves">,
  move: BudgetMove,
): Required<Pick<BudgetPlan, "liveBudgetMoves">> {
  const moves = plan.liveBudgetMoves ?? [];
  const index = moves.findLastIndex(
    (other) =>
      other.period === move.period &&
      other.from === move.from &&
      other.to === move.to &&
      other.amount === move.amount,
  );
  return { liveBudgetMoves: moves.filter((_, position) => position !== index) };
}
type BehaviourSettings = Required<Pick<BudgetPlan, "liveBudgetExclusions" | "liveBudgetRollovers">>;
// A category that starts rolling over begins this month with nothing carried in; one that
// already rolls over keeps its pot.
export function withBudgetBehaviour(
  plan: Pick<BudgetPlan, "liveBudgetExclusions" | "liveBudgetRollovers">,
  category: string,
  behaviour: BudgetBehaviour,
  current: Month,
): BehaviourSettings {
  const same = (name: string) => canonicalCategory(name, [category]) === category;
  const rollovers = plan.liveBudgetRollovers ?? [];
  const existing = rollovers.find((rollover) => same(rollover.category));
  return {
    liveBudgetExclusions: [
      ...(plan.liveBudgetExclusions ?? []).filter((name) => !same(name)),
      ...(behaviour === "fixed" ? [category] : []),
    ],
    liveBudgetRollovers: [
      ...rollovers.filter((rollover) => !same(rollover.category)),
      ...(behaviour === "roll"
        ? [existing ?? { category, since: current, opening: pence(0) }]
        : []),
    ],
  };
}
// Setting what a pot carried into this month restarts its history from this month.
export function withCarriedIn(
  plan: Pick<BudgetPlan, "liveBudgetExclusions" | "liveBudgetRollovers">,
  category: string,
  carried: Pence,
  current: Month,
): BehaviourSettings {
  const settings = withBudgetBehaviour(plan, category, "roll", current);
  return {
    ...settings,
    liveBudgetRollovers: settings.liveBudgetRollovers.map((rollover) =>
      canonicalCategory(rollover.category, [category]) === category
        ? { category, since: current, opening: carried }
        : rollover,
    ),
  };
}
