import { expect, it } from "vitest";
import { categoryBudgets, month, pence, type BudgetPlan } from "@wealth/domain";
import {
  ledgerRange,
  nowTotal,
  nowView,
  periodStrip,
  rowView,
  summary,
  tickingParts,
  weekViews,
} from "./liveBudgetModel";

const line = (category: string, amount: number) => ({
  id: category,
  name: category,
  category,
  amount: pence(amount),
  frequency: "monthly" as const,
  destinationId: null,
});
const plan = {
  expenses: [line("Food", 31000), line("Fun", 3100), line("Holidays", 30000), line("Bills", 9000)],
  liveBudgetExclusions: ["Bills"],
  liveBudgetRollovers: [{ category: "Holidays", since: month("2026-11"), opening: pence(54000) }],
} as BudgetPlan;
const all = categoryBudgets({
  plan,
  categories: ["Food", "Fun", "Holidays", "Bills"].map((name) => ({
    id: name.toLowerCase(),
    name,
    budgetCategory: name,
  })),
  today: "2026-12-17",
  spending: [
    { date: "2026-12-02", categoryId: "food", amount: 9000 },
    { date: "2026-12-09", categoryId: "food", amount: 9000 },
    { date: "2026-12-15", categoryId: "food", amount: 3000 },
    { date: "2026-12-16", categoryId: "fun", amount: 3750 },
    { date: "2026-12-10", categoryId: "holidays", amount: 18640 },
    { date: "2026-12-01", categoryId: "bills", amount: 9000 },
  ],
});
const row = (name: string) => all.budgets.find((budget) => budget.name === name)!;

it("shows an everyday budget for the week as a sum that adds up", () => {
  const view = rowView(all, row("Food"), "week");
  expect(view).toMatchObject({
    caption: "£70 a week · −£50 from earlier weeks",
    spentLabel: "£30 spent of £20",
    headline: "£10 over",
    status: "over this week",
    tone: "over",
    fill: 1,
    marker: 4 / 7,
  });
  expect(view.terms.map((term) => [term.label, term.value])).toEqual([
    ["This week’s share of £310.00", "£70.00"],
    ["Overspent in earlier weeks", "− £50.00"],
    ["Spent this week", "− £30.00"],
    ["Over this week", "£10.00"],
  ]);
  expect(rowView(all, row("Food"), "month")).toMatchObject({
    caption: "£310 a month",
    headline: "£100 left",
    status: "ahead of pace",
    tone: "ahead",
    marker: 17 / 31,
  });
  expect(weekViews(all, row("Food")).map((week) => week.text)).toEqual([
    "£90 of £60",
    "£90 of £70",
    "£30 of £70",
    "£70 share",
    "£40 share",
  ]);
});
it("shows a pot with what it carried in and a fixed bill as paid", () => {
  const pot = rowView(all, row("Holidays"), "week");
  expect(pot).toMatchObject({
    caption: "£300 a month · £840 carried in",
    headline: "£954",
    status: "in the pot",
    tone: "neutral",
    marker: null,
  });
  expect(pot.carriedShare).toBeCloseTo(840 / 1140);
  expect(pot.terms.map((term) => term.value)).toEqual([
    "£840.00",
    "+ £300.00",
    "− £186.40",
    "£953.60",
  ]);
  expect(pot.explain).toContain("31 December carries into January");
  expect(rowView(all, row("Bills"), "month")).toMatchObject({
    headline: "Paid",
    status: "for December",
    spentLabel: "£90 of £90 paid",
  });
});
it("totals what is left across everyday budgets and names the ones over", () => {
  // Food is £10 over this week and Fun £17.50 over: 2000 of 3100 accrued, 3750 spent.
  expect(summary(all, "week")).toEqual({
    left: -2750,
    note: "across 2 everyday budgets, after Food and Fun went over",
  });
  expect(summary(all, "month").note).toBe("across 2 everyday budgets, after Fun went over");
  expect(periodStrip(all, "week")).toMatchObject({
    label: "Week 3 · 14–20 December",
    remaining: "3 days after today",
  });
  expect(periodStrip(all, "week").steps.map((step) => `${step.label} ${step.state}`)).toEqual([
    "Mon past",
    "Tue past",
    "Wed past",
    "Thu current",
    "Fri future",
    "Sat future",
    "Sun future",
  ]);
  expect(periodStrip(all, "month").steps.map((step) => step.size)).toEqual([6, 7, 7, 7, 4]);
});
it("accrues each everyday budget and says when an overspent one can spend again", () => {
  const day = 86400000;
  expect(nowView(row("Fun"), 0, 31 * day, 15 * day)).toMatchObject({
    available: 0,
    status: "over until February",
    tone: "over",
  });
  expect(nowView(row("Food"), 0, 31 * day, 20 * day)).toMatchObject({
    available: 0,
    status: "spend again in 1d 0h",
    tone: "ahead",
  });
  expect(nowView(row("Food"), 0, 31 * day, 22 * day)).toMatchObject({
    available: 1000,
    status: "available now",
  });
  expect(nowTotal(all, 0, 31 * day, 22 * day)).toBe(1000);
  expect(tickingParts(123456.789)).toEqual(["£1,234.56", "789"]);
});
it("loads the shared window unless a pot started before it", () => {
  expect(ledgerRange("2026-12-17", plan)).toEqual({ from: "2025-12-01", to: "2026-12-31" });
  const old = (since: string) =>
    ledgerRange("2026-12-17", {
      liveBudgetRollovers: [{ category: "Holidays", since: month(since), opening: pence(0) }],
    }).from;
  expect(old("2025-06")).toBe("2025-06-01");
  expect(old("2020-01")).toBe("2024-12-01");
});
