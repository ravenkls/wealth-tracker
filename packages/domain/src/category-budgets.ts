import { canonicalCategory, categoryRole, type CategoryRole } from "./categories";
import { monthlyBudgets, type LiveBudgetTotals, type TrackingStatus } from "./budget-tracking";
import { pence, type Pence } from "./money";
import { month as toMonth, type Month } from "./month";
import type { BudgetHold, BudgetMove, BudgetPlan, BudgetRollover } from "./models";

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
  // The period's budget before anything changed it, and what is there to spend after it did:
  // the share, plus what moved in less what moved out (`moved`), less what is held back. A pot
  // or a fixed bill always has the month's figures here.
  share: Pence;
  moved: Pence;
  // What this budget gave other budgets this period, and what it held back for its month.
  given: Pence;
  held: Pence;
  // What other budgets put towards this one this period, whether or not it can be spent.
  taken: Pence;
  allowance: Pence;
  periodSpent: Pence;
  // Where an everyday budget stands against the calendar month, whatever the period: how far
  // spending is ahead of the month's pace after what other budgets covered (`covered`) and what
  // it gave away (`lent`), and how far over the month's budget. Zero for a pot or a bill.
  monthly: {
    pace: Pence;
    covered: Pence;
    lent: Pence;
    ahead: number;
    over: number;
    offPace: boolean;
  };
  // Earlier periods, oldest first, back to the first transaction.
  history: (BudgetSpan & { allowance: Pence; spent: Pence })[];
  // Carried into this month; zero unless the category rolls over.
  carried: Pence;
  since: Month | null;
  // A pot reset to nothing this month: the day, and what was added to get it there. A reset
  // from an earlier month is part of `carried`.
  cleared: { on: string; amount: Pence } | null;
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
  // Weeks that start before the month ends, counting the one today is in.
  weeksLeft: number;
  budgets: CategoryBudget[];
  // Spending this month in categories no monthly budget line covers.
  unbudgeted: { id: string; name: string; spent: Pence }[];
  uncategorised: Pence;
}

const DAY = 86400000;
const HISTORY = 6;
// A budget is off its month's pace once it is this share of the monthly amount ahead, so a
// small wobble is not a warning.
const OFF_PACE = 0.05;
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
// Whether a pot's reset happened this month, in an earlier month it covers, or not at all yet.
const clearedWhen = (rollover: BudgetRollover, today: string) => {
  const on = rollover.cleared?.on;
  if (!on || on > today || on.slice(0, 7) < rollover.since) return null;
  return on.startsWith(today.slice(0, 7)) ? "now" : "before";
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
    if (name) {
      // Added in place: this runs again for every step of a previewed change.
      const dated = byDate.get(name) ?? [];
      dated.push([item.date, item.amount]);
      byDate.set(name, dated);
    } else if (item.date.startsWith(current)) {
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
  const monthOf = (move: BudgetMove) => move.month ?? move.period.slice(0, 7);
  // What moved into and out of a budget in one week, or counted towards one month. In a month
  // every move of that month counts in full, the ones made week by week included.
  const flows = (name: string, key: string) => {
    let taken = 0;
    let received = 0;
    let given = 0;
    for (const move of moves) {
      if ((key.length === 7 ? monthOf(move) : move.period) !== key) continue;
      if (move.to === name) {
        taken += move.amount;
        received +=
          key.length === 7 ? move.amount : Math.min(move.received ?? move.amount, move.amount);
      }
      if (move.from === name) given += move.amount;
    }
    return { taken, received, given };
  };
  const holds = (input.plan.liveBudgetHolds ?? []).flatMap((hold) => {
    const category = canonicalCategory(hold.category, names);
    return category && amounts.has(category) && behaviourOf(category) === "reset"
      ? [{ ...hold, category }]
      : [];
  });
  const heldIn = (name: string, key: string) =>
    holds.reduce(
      (sum, hold) => (hold.period === key && hold.category === name ? sum + hold.amount : sum),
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
    const flow = everyday ? flows(name, span.key) : { taken: 0, received: 0, given: 0 };
    const moved = flow.received - flow.given;
    const held = everyday ? heldIn(name, span.key) : 0;
    const month = everyday ? flows(name, current) : { taken: 0, received: 0, given: 0 };
    const pace = everyday ? Math.round((budget * day) / days) : 0;
    const ahead = everyday ? spent - month.taken + month.given - pace : 0;
    let carried = 0;
    if (behaviour === "roll") {
      carried = rollover!.opening;
      for (let earlier = rollover!.since; earlier < current; earlier = nextMonth(earlier)) {
        const months = budgetSpan("month", `${earlier}-01`);
        carried += budget - between(name, months.from, months.to);
      }
      if (clearedWhen(rollover!, input.today) === "before") carried += rollover!.cleared!.amount;
    }
    return {
      name,
      behaviour,
      budget: pence(budget),
      categoryIds: [...linked].filter(([, target]) => target === name).map(([id]) => id),
      spent,
      share,
      moved: pence(moved),
      given: pence(flow.given),
      held: pence(held),
      taken: pence(flow.taken),
      allowance: pence(share + moved - held),
      periodSpent: everyday ? between(name, span.from, input.today) : spent,
      monthly: {
        pace: pence(pace),
        covered: pence(month.taken),
        lent: pence(month.given),
        ahead,
        over: everyday ? spent - month.taken + month.given - budget : 0,
        offPace: everyday && ahead > budget * OFF_PACE,
      },
      history: everyday
        ? past.map((earlier) => {
            const before = flows(name, earlier.key);
            return {
              ...earlier,
              allowance: pence(share + before.received - before.given - heldIn(name, earlier.key)),
              spent: between(name, earlier.from, earlier.to),
            };
          })
        : [],
      carried: pence(Math.round(carried)),
      since: behaviour === "roll" ? rollover!.since : null,
      cleared:
        behaviour === "roll" && clearedWhen(rollover!, input.today) === "now"
          ? rollover!.cleared!
          : null,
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
    weeksLeft:
      Math.floor((time(monthSpan.to) - time(budgetSpan("week", input.today).from)) / (7 * DAY)) + 1,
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
// What is in a pot now, which is negative when it is overdrawn.
export const potBalance = (row: Pick<CategoryBudget, "budget" | "carried" | "spent" | "cleared">) =>
  pence(row.carried + row.budget - row.spent + (row.cleared?.amount ?? 0));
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
// Holds money back from an everyday budget for one week, and forgets holds from weeks too old
// to show.
export function withBudgetHold(
  plan: Pick<BudgetPlan, "liveBudgetHolds">,
  hold: BudgetHold,
  today: string,
): Required<Pick<BudgetPlan, "liveBudgetHolds">> {
  const oldest = addDays(today, -200);
  return {
    liveBudgetHolds: [
      ...(plan.liveBudgetHolds ?? []).filter((earlier) => earlier.period >= oldest),
      ...(hold.amount > 0 ? [hold] : []),
    ],
  };
}
export function withoutBudgetHold(
  plan: Pick<BudgetPlan, "liveBudgetHolds">,
  hold: BudgetHold,
): Required<Pick<BudgetPlan, "liveBudgetHolds">> {
  const holds = plan.liveBudgetHolds ?? [];
  const index = holds.findLastIndex(
    (other) =>
      other.period === hold.period &&
      other.category === hold.category &&
      other.amount === hold.amount,
  );
  return { liveBudgetHolds: holds.filter((_, position) => position !== index) };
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
// Resets a pot to nothing as of today by writing off what it owes, or what is in it. Its
// history stays, and a reset from an earlier month becomes part of what the pot opened with.
export function withPotCleared(
  plan: Pick<BudgetPlan, "liveBudgetRollovers">,
  row: Pick<CategoryBudget, "name" | "budget" | "carried" | "spent" | "cleared">,
  today: string,
): Required<Pick<BudgetPlan, "liveBudgetRollovers">> {
  const balance = potBalance(row);
  return {
    liveBudgetRollovers: (plan.liveBudgetRollovers ?? []).map((rollover) => {
      if (balance === 0 || canonicalCategory(rollover.category, [row.name]) !== row.name)
        return rollover;
      const { cleared, ...pot } = rollover;
      const when = clearedWhen(rollover, today);
      const amount = (when === "now" ? cleared!.amount : 0) - balance;
      return {
        ...pot,
        opening: pence(pot.opening + (when === "before" ? cleared!.amount : 0)),
        ...(amount !== 0 ? { cleared: { on: today, amount: pence(amount) } } : {}),
      };
    }),
  };
}
// Takes this month's reset back, so the pot is what it would have been without it.
export function withoutPotCleared(
  plan: Pick<BudgetPlan, "liveBudgetRollovers">,
  category: string,
): Required<Pick<BudgetPlan, "liveBudgetRollovers">> {
  return {
    liveBudgetRollovers: (plan.liveBudgetRollovers ?? []).map((rollover) => {
      if (canonicalCategory(rollover.category, [category]) !== category) return rollover;
      const { cleared: _, ...pot } = rollover;
      return pot;
    }),
  };
}
