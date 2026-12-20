import { expect, it } from "vitest";
import {
  budgetPosition,
  categoryBudgets,
  everydayTotals,
  monthWeeks,
  withBudgetBehaviour,
  withCarriedIn,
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
it("gives each week its share and carries earlier weeks into this one", () => {
  const result = categoryBudgets({
    plan,
    categories,
    today: "2026-12-17",
    spending: [
      spend("2026-12-02", "groceries", 9000),
      spend("2026-12-09", "groceries", 9000),
      spend("2026-12-15", "groceries", 2500),
      spend("2026-12-17", "groceries", 500),
      spend("2026-12-18", "groceries", 99999),
      spend("2026-11-30", "groceries", 4000),
    ],
  });
  expect(result).toMatchObject({ month: "2026-12", days: 31, day: 17, week: 2 });
  const food = result.budgets.find((row) => row.name === "Food")!;
  // 20 of 31 days have accrued by Sunday (20000); 18000 went in earlier weeks.
  expect(food).toMatchObject({
    behaviour: "reset",
    budget: 31000,
    categoryIds: ["groceries"],
    spent: 21000,
    weekSpent: 3000,
    weekShare: 7000,
    weekAllowance: 2000,
    carried: 0,
    since: null,
  });
  expect(food.weeks.map((week) => [week.share, week.spent])).toEqual([
    [6000, 9000],
    [7000, 9000],
    [7000, 3000],
    [7000, 0],
    [4000, 0],
  ]);
  expect(budgetPosition(result, food, "week")).toMatchObject({
    allowance: 2000,
    spent: 3000,
    left: -1000,
    status: "over",
  });
  expect(budgetPosition(result, food, "month")).toMatchObject({
    allowance: 31000,
    left: 10000,
    status: "ahead",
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
