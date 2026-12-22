import { expect, it } from "vitest";
import {
  budgetPosition,
  budgetSpan,
  categoryBudgets,
  everydayTotals,
  monthWeeks,
  potBalance,
  withBudgetBehaviour,
  withBudgetHold,
  withBudgetMove,
  withCarriedIn,
  withPotCleared,
  withoutBudgetHold,
  withoutBudgetMove,
  withoutPotCleared,
} from "./category-budgets";
import { pence } from "./money";
import { month } from "./month";
import type { BudgetPlan } from "./models";

const line = (category: string, amount: number, frequency: "monthly" | "annual" = "monthly") => ({
  id: `${category}-${amount}`,
  name: category,
  category,
  amount: pence(amount),
  frequency,
  destinationId: null,
});
const plan = {
  expenses: [
    line("Food", 31000),
    line("Holidays", 30000),
    line("Bills", 100000),
    line("Insurance", 60000, "annual"),
  ],
  liveBudgetExclusions: ["bills"],
  liveBudgetRollovers: [{ category: "HOLIDAYS", since: month("2026-10"), opening: pence(5000) }],
} as BudgetPlan;
const categories = [
  { id: "groceries", name: "Groceries", budgetCategory: "food" },
  { id: "flights", name: "Flights", budgetCategory: "Holidays" },
  { id: "rent", name: "Rent", budgetCategory: "Bills" },
  { id: "gym", name: "Gym", budgetCategory: "Removed" },
  { id: "isa", name: "Investing", budgetCategory: "Food", countsAs: "saving" as const },
];
const spend = (date: string, categoryId: string | null, amount: number) => ({
  date,
  categoryId,
  amount,
});

it("cuts Monday-to-Sunday weeks off at the edges of the month", () => {
  expect(monthWeeks(month("2026-12"))).toEqual([
    { from: 1, to: 6 },
    { from: 7, to: 13 },
    { from: 14, to: 20 },
    { from: 21, to: 27 },
    { from: 28, to: 31 },
  ]);
  expect(monthWeeks(month("2027-02"))).toEqual([
    { from: 1, to: 7 },
    { from: 8, to: 14 },
    { from: 15, to: 21 },
    { from: 22, to: 28 },
  ]);
  expect(monthWeeks(month("2026-11")).at(0)).toEqual({ from: 1, to: 1 });
});
it("starts every week afresh with the same share, whatever earlier weeks spent", () => {
  const input = {
    plan,
    categories,
    today: "2026-12-17",
    spending: [
      spend("2026-11-30", "groceries", 4000),
      spend("2026-12-02", "groceries", 9000),
      spend("2026-12-09", "groceries", 9000),
      spend("2026-12-15", "groceries", 2500),
      spend("2026-12-17", "groceries", 500),
      spend("2026-12-18", "groceries", 99999),
    ],
  };
  const weekly = categoryBudgets({ ...input, period: "week" });
  expect(weekly).toMatchObject({
    month: "2026-12",
    days: 31,
    day: 17,
    week: 2,
    period: "week",
    span: { key: "2026-12-14", from: "2026-12-14", to: "2026-12-20", days: 7, day: 4 },
  });
  const food = weekly.budgets.find((row) => row.name === "Food")!;
  // 31000 a month is 372000 a year, or 7154 for each of 52 weeks. Last week went 1846 over
  // and none of it comes off this week.
  expect(food).toMatchObject({
    behaviour: "reset",
    budget: 31000,
    categoryIds: ["groceries"],
    spent: 21000,
    share: 7154,
    moved: 0,
    allowance: 7154,
    periodSpent: 3000,
    carried: 0,
    since: null,
  });
  // History stops at the week of the first transaction.
  expect(food.history.map((week) => [week.key, week.to, week.allowance, week.spent])).toEqual([
    ["2026-11-30", "2026-12-06", 7154, 13000],
    ["2026-12-07", "2026-12-13", 7154, 9000],
  ]);
  expect(budgetPosition(weekly, food)).toMatchObject({
    allowance: 7154,
    spent: 3000,
    left: 4154,
    elapsed: 4 / 7,
    status: "on-track",
  });
  expect(everydayTotals(weekly.budgets)).toEqual({ budget: 7154, spent: 3000 });

  const monthly = categoryBudgets(input);
  const whole = monthly.budgets.find((row) => row.name === "Food")!;
  expect(monthly).toMatchObject({ period: "month", span: { key: "2026-12", days: 31, day: 17 } });
  expect(whole).toMatchObject({ share: 31000, allowance: 31000, periodSpent: 21000 });
  expect(whole.history.map((past) => [past.key, past.spent])).toEqual([["2026-11", 4000]]);
  expect(budgetPosition(monthly, whole)).toMatchObject({ left: 10000, status: "ahead" });
});
it("keeps a week whole across the end of a month", () => {
  expect(budgetSpan("week", "2027-01-01")).toEqual({
    key: "2026-12-28",
    from: "2026-12-28",
    to: "2027-01-03",
    days: 7,
  });
  expect(budgetSpan("month", "2027-02-10")).toMatchObject({ to: "2027-02-28", days: 28 });
  const result = categoryBudgets({
    plan,
    categories,
    today: "2027-01-01",
    period: "week",
    spending: [spend("2026-12-29", "groceries", 1000), spend("2027-01-01", "groceries", 500)],
  });
  expect(result.span.day).toBe(5);
  expect(result.budgets.find((row) => row.name === "Food")).toMatchObject({
    spent: 500,
    periodSpent: 1500,
  });
});
it("moves money between everyday budgets for one period only", () => {
  const moving = {
    ...plan,
    expenses: [...plan.expenses, line("Fun", 5200)],
    liveBudgetMoves: [
      { period: "2026-12-14", from: "fun", to: "Food", amount: pence(1000) },
      { period: "2026-12-07", from: "Food", to: "Fun", amount: pence(500) },
      { period: "2026-12", from: "Fun", to: "Food", amount: pence(2000) },
      // A pot is not an everyday budget, so nothing comes out of it.
      { period: "2026-12-14", from: "Holidays", to: "Food", amount: pence(9999) },
    ],
  } as BudgetPlan;
  const input = {
    plan: moving,
    categories: [...categories, { id: "games", name: "Games", budgetCategory: "Fun" }],
    today: "2026-12-17",
    spending: [spend("2026-12-08", "games", 1600), spend("2026-12-15", "groceries", 8000)],
  };
  const weekly = categoryBudgets({ ...input, period: "week" });
  const row = (all: typeof weekly, name: string) => all.budgets.find((item) => item.name === name)!;
  expect(row(weekly, "Food")).toMatchObject({ share: 7154, moved: 1000, allowance: 8154 });
  expect(row(weekly, "Fun")).toMatchObject({ share: 1200, moved: -1000, allowance: 200 });
  expect(row(weekly, "Fun").history.at(-1)).toMatchObject({ allowance: 1700, spent: 1600 });
  expect(row(weekly, "Holidays")).toMatchObject({ moved: 0, allowance: 30000 });
  // The total across everyday budgets is unchanged by a move.
  expect(everydayTotals(weekly.budgets).budget).toBe(7154 + 1200);
  // A month counts every move made in it, the ones made week by week included.
  const monthly = categoryBudgets(input);
  expect(row(monthly, "Food")).toMatchObject({ moved: 2500, allowance: 33500 });

  const move = { period: "2026-12-14", from: "Fun", to: "Food", amount: pence(300) };
  const old = { period: "2026-05", from: "Fun", to: "Food", amount: pence(100) };
  const recent = { period: "2026-06", from: "Fun", to: "Food", amount: pence(100) };
  expect(withBudgetMove({ liveBudgetMoves: [old, recent] }, move, "2026-12-17")).toEqual({
    liveBudgetMoves: [recent, move],
  });
  expect(withBudgetMove({}, { ...move, amount: pence(0) }, "2026-12-17").liveBudgetMoves).toEqual(
    [],
  );
  expect(withoutBudgetMove({ liveBudgetMoves: [move, recent, move] }, move)).toEqual({
    liveBudgetMoves: [move, recent],
  });
});
it("rolls unspent and overspent months into a pot from its first month", () => {
  const spending = [
    spend("2026-09-10", "flights", 99999),
    spend("2026-10-03", "flights", 10000),
    spend("2026-11-20", "flights", 45000),
    spend("2026-12-05", "flights", 7000),
  ];
  const holidays = (today: string) =>
    categoryBudgets({ plan, categories, spending, today }).budgets.find(
      (row) => row.name === "Holidays",
    )!;
  // 5000 opening + (30000 - 10000) for October + (30000 - 45000) for November.
  expect(holidays("2026-12-17")).toMatchObject({
    behaviour: "roll",
    carried: 10000,
    spent: 7000,
    since: "2026-10",
  });
  expect(holidays("2026-10-31").carried).toBe(5000);
  expect(holidays("2027-01-01")).toMatchObject({ carried: 33000, spent: 0 });
});
it("resets a pot to nothing, keeps counting from there and can take it back", () => {
  const spending = [
    spend("2026-10-03", "flights", 10000),
    spend("2026-11-20", "flights", 45000),
    spend("2026-12-05", "flights", 87000),
    spend("2026-12-19", "flights", 2000),
  ];
  const holidays = (rollovers: Pick<BudgetPlan, "liveBudgetRollovers">, today: string) =>
    categoryBudgets({ plan: { ...plan, ...rollovers }, categories, spending, today }).budgets.find(
      (row) => row.name === "Holidays",
    )!;
  // 10000 carried in + 30000 for December - 87000 spent.
  const before = holidays(plan, "2026-12-17");
  expect(potBalance(before)).toBe(-47000);
  const reset = withPotCleared(plan, before, "2026-12-17");
  expect(reset.liveBudgetRollovers).toEqual([
    { ...plan.liveBudgetRollovers![0], cleared: { on: "2026-12-17", amount: 47000 } },
  ]);
  const after = holidays(reset, "2026-12-17");
  expect(after).toMatchObject({ carried: 10000, cleared: { on: "2026-12-17", amount: 47000 } });
  expect(potBalance(after)).toBe(0);
  // It has not happened yet on an earlier day, and nothing changes for a pot already at nothing.
  expect(holidays(reset, "2026-12-16").cleared).toBeNull();
  expect(withPotCleared(reset, after, "2026-12-18")).toEqual(reset);
  // Spending after the reset counts as usual, and a second reset the same month adds to the first.
  const later = holidays(reset, "2026-12-20");
  expect(potBalance(later)).toBe(-2000);
  const again = withPotCleared(reset, later, "2026-12-20");
  expect(again.liveBudgetRollovers[0]!.cleared).toEqual({ on: "2026-12-20", amount: 49000 });
  // The next month it is part of what was carried in: 10000 + 30000 - 89000 + 49000.
  const january = holidays(again, "2027-01-05");
  expect(january).toMatchObject({ carried: 0, cleared: null });
  expect(potBalance(january)).toBe(30000);
  // Resetting then folds the old reset into the opening amount.
  expect(withPotCleared(again, january, "2027-01-05").liveBudgetRollovers).toEqual([
    {
      category: "HOLIDAYS",
      since: "2026-10",
      opening: 54000,
      cleared: { on: "2027-01-05", amount: -30000 },
    },
  ]);
  expect(withoutPotCleared(reset, "Holidays")).toEqual({
    liveBudgetRollovers: plan.liveBudgetRollovers,
  });
  expect(withCarriedIn(reset, "Holidays", pence(0), month("2026-12")).liveBudgetRollovers).toEqual([
    { category: "Holidays", since: "2026-12", opening: 0 },
  ]);
});
it("separates fixed bills, unbudgeted categories and uncategorised spending", () => {
  const result = categoryBudgets({
    plan,
    categories,
    today: "2026-12-17",
    spending: [
      spend("2026-12-01", "rent", 100000),
      spend("2026-12-03", "gym", 3800),
      spend("2026-12-04", "isa", 50000),
      spend("2026-12-05", null, 1200),
      spend("2026-12-06", "deleted", 300),
      spend("2026-11-06", "gym", 9999),
    ],
  });
  expect(result.budgets.map((row) => [row.name, row.behaviour, row.spent])).toEqual([
    ["Food", "reset", 0],
    ["Holidays", "roll", 0],
    ["Bills", "fixed", 100000],
  ]);
  expect(result.unbudgeted).toEqual([{ id: "gym", name: "Gym", spent: 3800 }]);
  expect(result.uncategorised).toBe(1500);
  expect(everydayTotals(result.budgets)).toEqual({ budget: 31000, spent: 0 });
});
it("changes how a category behaves without losing an existing pot", () => {
  const current = month("2026-12");
  expect(withBudgetBehaviour(plan, "Food", "roll", current)).toEqual({
    liveBudgetExclusions: ["bills"],
    liveBudgetRollovers: [
      ...plan.liveBudgetRollovers!,
      { category: "Food", since: "2026-12", opening: 0 },
    ],
  });
  expect(withBudgetBehaviour(plan, "Holidays", "roll", current).liveBudgetRollovers).toEqual(
    plan.liveBudgetRollovers,
  );
  expect(withBudgetBehaviour(plan, "Holidays", "fixed", current)).toEqual({
    liveBudgetExclusions: ["bills", "Holidays"],
    liveBudgetRollovers: [],
  });
  expect(withBudgetBehaviour(plan, "Bills", "reset", current)).toEqual({
    liveBudgetExclusions: [],
    liveBudgetRollovers: plan.liveBudgetRollovers,
  });
  expect(withCarriedIn(plan, "Holidays", pence(84000), current).liveBudgetRollovers).toEqual([
    { category: "Holidays", since: "2026-12", opening: 84000 },
  ]);
});
it("holds a week back, and lets another budget cover it, to catch the month up", () => {
  const base = {
    ...plan,
    expenses: [...plan.expenses, line("Fun", 5200)],
  } as BudgetPlan;
  const input = {
    categories: [...categories, { id: "games", name: "Games", budgetCategory: "Fun" }],
    today: "2026-12-17",
    spending: [
      spend("2026-12-02", "groceries", 12000),
      spend("2026-12-09", "groceries", 8000),
      spend("2026-12-15", "groceries", 3000),
    ],
  };
  const row = (all: ReturnType<typeof categoryBudgets>, name: string) =>
    all.budgets.find((item) => item.name === name)!;
  // On pace for the week, but 23000 spent against a pace of 17000 by the 17th of the month.
  const before = categoryBudgets({ ...input, plan: base, period: "week" });
  expect(before.weeksLeft).toBe(3);
  expect(row(before, "Food")).toMatchObject({
    allowance: 7154,
    periodSpent: 3000,
    monthly: { pace: 17000, covered: 0, lent: 0, ahead: 6000, over: -8000, offPace: true },
  });
  expect(row(before, "Fun").monthly).toMatchObject({ ahead: -2852, offPace: false });
  expect(row(before, "Holidays").monthly).toMatchObject({ ahead: 0, offPace: false });

  const caught = {
    ...base,
    liveBudgetHolds: [
      { period: "2026-12-14", category: "food", amount: pence(2000) },
      { period: "2026-12-07", category: "Food", amount: pence(700) },
      // Only an everyday budget can be held back.
      { period: "2026-12-14", category: "Holidays", amount: pence(500) },
    ],
    liveBudgetMoves: [
      // Fun pays 1000 of the month's overshoot. Food gets none of it to spend this week.
      {
        period: "2026-12-14",
        from: "Fun",
        to: "Food",
        amount: pence(1000),
        received: pence(0),
        month: "2026-12",
      },
      // A week that began in November, covered on the 1st for December.
      { period: "2026-11-30", from: "Fun", to: "Food", amount: pence(400), month: "2026-12" },
      // Without a month it counts towards the month of its Monday.
      { period: "2026-11-30", from: "Fun", to: "Food", amount: pence(50) },
    ],
  } as BudgetPlan;
  const weekly = categoryBudgets({ ...input, plan: caught, period: "week" });
  expect(row(weekly, "Food")).toMatchObject({
    share: 7154,
    moved: 0,
    taken: 1000,
    given: 0,
    held: 2000,
    allowance: 5154,
    monthly: { covered: 1400, ahead: 4600, offPace: true },
  });
  expect(row(weekly, "Food").history.at(-1)).toMatchObject({ allowance: 6454 });
  expect(row(weekly, "Fun")).toMatchObject({
    moved: -1000,
    given: 1000,
    held: 0,
    allowance: 200,
    monthly: { lent: 1400, ahead: -1452 },
  });
  expect(row(weekly, "Holidays")).toMatchObject({ held: 0, allowance: 30000 });
  // What is held back, and a cover that adds no spending room, come off what is left to spend.
  expect(everydayTotals(weekly.budgets).budget).toBe(5154 + 200);
  // In a month the cover counts in full and a week's hold does nothing.
  const monthly = categoryBudgets({ ...input, plan: caught });
  expect(row(monthly, "Food")).toMatchObject({ moved: 1400, held: 0, allowance: 32400 });
  expect(row(monthly, "Fun")).toMatchObject({ moved: -1400, allowance: 3800 });

  const hold = { period: "2026-12-14", category: "Food", amount: pence(900) };
  const old = { period: "2026-05-04", category: "Food", amount: pence(100) };
  const recent = { period: "2026-06-08", category: "Food", amount: pence(100) };
  expect(withBudgetHold({ liveBudgetHolds: [old, recent] }, hold, "2026-12-17")).toEqual({
    liveBudgetHolds: [recent, hold],
  });
  expect(withBudgetHold({}, { ...hold, amount: pence(0) }, "2026-12-17").liveBudgetHolds).toEqual(
    [],
  );
  expect(withoutBudgetHold({ liveBudgetHolds: [hold, recent, hold] }, hold)).toEqual({
    liveBudgetHolds: [hold, recent],
  });
});
