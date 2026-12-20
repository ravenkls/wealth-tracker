import { canonicalCategory, categoryRole, type CategoryRole } from "./categories";
import { monthlyBudgets, type LiveBudgetTotals, type TrackingStatus } from "./budget-tracking";
import { pence, type Pence } from "./money";
import { month as toMonth, type Month } from "./month";
import type { BudgetPlan } from "./models";

// What happens to a budget category when the month ends. A fixed bill is checked off rather
// than paced, and stays out of what is left to spend.
export type BudgetBehaviour = "reset" | "roll" | "fixed";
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
export interface CategoryBudget {
  name: string;
  behaviour: BudgetBehaviour;
  budget: Pence;
  categoryIds: string[];
  spent: Pence;
  weekSpent: Pence;
  // This week's share of the month by days.
  weekShare: Pence;
  // The share, plus what earlier weeks left unspent or less what they overspent.
  weekAllowance: Pence;
  weeks: (BudgetWeek & { share: Pence; spent: Pence })[];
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
  budgets: CategoryBudget[];
  // Spending this month in categories no monthly budget line covers.
  unbudgeted: { id: string; name: string; spent: Pence }[];
  uncategorised: Pence;
}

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
// Every monthly budget category with this month's spending, its weeks and, for a category that
// rolls over, what earlier months left behind. Past months use today's budget amount.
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
}): CategoryBudgets {
  const current = toMonth(input.today.slice(0, 7));
  const day = Number(input.today.slice(8, 10));
  const weeks = monthWeeks(current);
  const days = weeks.at(-1)!.to;
  const week = weeks.findIndex((span) => day <= span.to);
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
  // Saving and ignored categories take no part: their transactions count nowhere.
  const known = new Map(input.categories.map((category) => [category.id, category]));
  const linked = new Map<string, string>();
  for (const category of input.categories) {
    const name = canonicalCategory(category.budgetCategory, names);
    if (categoryRole(category) === "spending" && name && amounts.has(name))
      linked.set(category.id, name);
  }
  const byDay = new Map<string, number[]>();
  const byMonth = new Map<string, Map<string, number>>();
  const loose = new Map<string, number>();
  let uncategorised = 0;
  for (const item of input.spending) {
    if (item.date > input.today) continue;
    const spentIn = item.date.slice(0, 7);
    const name = item.categoryId ? linked.get(item.categoryId) : undefined;
    if (name && spentIn === current) {
      const daily = byDay.get(name) ?? [];
      const index = Number(item.date.slice(8, 10));
      daily[index] = (daily[index] ?? 0) + item.amount;
      byDay.set(name, daily);
    } else if (name) {
      const months = byMonth.get(name) ?? new Map<string, number>();
      months.set(spentIn, (months.get(spentIn) ?? 0) + item.amount);
      byMonth.set(name, months);
    } else if (spentIn === current) {
      const category = item.categoryId ? known.get(item.categoryId) : undefined;
      if (!category) uncategorised += item.amount;
      else if (categoryRole(category) === "spending")
        loose.set(category.id, (loose.get(category.id) ?? 0) + item.amount);
    }
  }
  const budgets = names.map((name): CategoryBudget => {
    const budget = amounts.get(name)!;
    const rollover = rollovers.get(name);
    const behaviour = fixed.has(name) ? "fixed" : rollover ? "roll" : "reset";
    const daily = byDay.get(name) ?? [];
    const between = (from: number, to: number) => {
      let total = 0;
      for (let index = from; index <= to; index++) total += daily[index] ?? 0;
      return pence(Math.round(total));
    };
    const share = (span: BudgetWeek) =>
      pence(Math.round((budget * (span.to - span.from + 1)) / days));
    const spent = between(1, day);
    const weekSpent = between(weeks[week]!.from, day);
    let carried = 0;
    if (behaviour === "roll") {
      carried = rollover!.opening;
      for (let past = rollover!.since; past < current; past = nextMonth(past))
        carried += budget - (byMonth.get(name)?.get(past) ?? 0);
    }
    return {
      name,
      behaviour,
      budget: pence(budget),
      categoryIds: [...linked].filter(([, target]) => target === name).map(([id]) => id),
      spent,
      weekSpent,
      weekShare: share(weeks[week]!),
      weekAllowance: pence(Math.round((budget * weeks[week]!.to) / days) - (spent - weekSpent)),
      weeks: weeks.map((span) => ({
        ...span,
        share: share(span),
        spent: between(span.from, Math.min(span.to, day)),
      })),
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
// Where an everyday budget stands for the week or the month, against how far through it today is.
export function budgetPosition(
  all: Pick<CategoryBudgets, "day" | "days" | "weeks" | "week">,
  row: Pick<CategoryBudget, "budget" | "spent" | "weekSpent" | "weekAllowance">,
  period: "week" | "month",
) {
  const span = all.weeks[all.week]!;
  const allowance = period === "week" ? row.weekAllowance : row.budget;
  const spent = period === "week" ? row.weekSpent : row.spent;
  const elapsed =
    period === "week" ? (all.day - span.from + 1) / (span.to - span.from + 1) : all.day / all.days;
  const left = allowance - spent;
  const status: Exclude<TrackingStatus, "unlinked"> =
    left < 0 ? "over" : spent > allowance * elapsed ? "ahead" : "on-track";
  return { allowance, spent, left, elapsed, status };
}
// The budgets that reset each month, as one total for pacing.
export function everydayTotals(
  budgets: readonly Pick<CategoryBudget, "behaviour" | "budget" | "spent">[],
): LiveBudgetTotals {
  const everyday = budgets.filter((row) => row.behaviour === "reset");
  return {
    budget: pence(everyday.reduce((sum, row) => sum + row.budget, 0)),
    spent: pence(everyday.reduce((sum, row) => sum + row.spent, 0)),
  };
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
