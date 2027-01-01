import { expect, it } from "vitest";
import { categoryBudgets, pence, type BudgetPlan } from "@wealth/domain";
import type { LedgerEntry } from "../analysis/ledgerModel";
import {
  linesFor,
  linkView,
  monthlyAverage,
  moveTargets,
  sortView,
  type Category,
} from "./sortingModel";

const line = (id: string, category: string, amount: number) => ({
  id,
  name: id,
  category,
  amount: pence(amount),
  frequency: "monthly" as const,
  destinationId: null,
});
const plan = {
  expenses: [
    line("Supermarket", "Food", 30000),
    line("Lunches", "Food", 8000),
    line("Fun", "Fun", 5000),
    line("Bills", "Bills", 9000),
  ],
} as unknown as BudgetPlan;
const category = (
  id: string,
  budgetCategory: string | null,
  countsAs: Category["countsAs"] = "spending",
): Category => ({ id, name: id[0]!.toUpperCase() + id.slice(1), budgetCategory, countsAs });
const categories = [
  category("groceries", "Food"),
  category("cafes", "Food"),
  category("fun", "Fun"),
  category("pets", null),
  category("savings", null, "saving"),
];
const entry = (
  date: string,
  categoryId: string | null,
  amount: number,
  merchant: string,
  extra: Partial<LedgerEntry> = {},
) =>
  ({
    key: `${date}-${merchant}-${amount}`,
    date,
    amount,
    currency: "GBP",
    categoryId,
    countsAs: categories.find((item) => item.id === categoryId)?.countsAs ?? null,
    merchant,
    description: "",
    status: categoryId ? "complete" : "failed",
    ...extra,
  }) as LedgerEntry;
const entries = [
  entry("2026-10-04", "groceries", -4000, "Tesco"),
  entry("2026-11-09", "groceries", -6000, "Tesco"),
  entry("2026-11-20", "cafes", -500, "Tesco"),
  entry("2026-11-21", "pets", -2500, "Vet"),
  entry("2026-12-02", "pets", -1500, "Vet"),
  entry("2026-12-03", null, -1250, "Tesco"),
  entry("2026-12-05", null, -2000, "Corner Shop", { status: "pending" }),
  entry("2026-12-06", null, -700, "Unknown merchant", { description: "CARD 4411" }),
  entry("2026-12-07", null, 5000, "Refund Co"),
  entry("2026-12-20", null, -900, "Tesco"),
  entry("2026-11-30", null, -300, "Tesco"),
];
const all = categoryBudgets({
  plan,
  period: "month",
  categories,
  today: "2026-12-17",
  spending: [
    { categoryId: "groceries", date: "2026-12-01", amount: pence(1000) },
    { categoryId: "pets", date: "2026-12-02", amount: pence(1500) },
  ],
} as Parameters<typeof categoryBudgets>[0]);
const row = (name: string) => all.budgets.find((item) => item.name === name)!;

it("finds the plan lines behind an envelope", () => {
  expect(linesFor(plan, row("Food")).map((item) => item.id)).toEqual(["Supermarket", "Lunches"]);
  expect(linesFor(plan, row("Fun")).map((item) => item.id)).toEqual(["Fun"]);
});

it("offers every other envelope with a category, then the categories no envelope counts", () => {
  const targets = moveTargets(all, categories, row("Fun"));
  // Bills has no category linked, so nothing sent there could be counted.
  expect(targets.envelopes.map((target) => target.row.name)).toEqual(["Food"]);
  expect(targets.envelopes[0]!.categories).toEqual([
    { categoryId: "groceries", name: "Groceries" },
    { categoryId: "cafes", name: "Cafes" },
  ]);
  expect(targets.others).toEqual([
    { categoryId: "pets", name: "Pets", note: "no envelope yet" },
    { categoryId: "savings", name: "Savings", note: "counts as saved" },
  ]);
  expect(moveTargets(all, categories, null).envelopes.map((target) => target.row.name)).toEqual([
    "Food",
    "Fun",
  ]);
});

it("lists the categories an envelope counts and the spending ones it could", () => {
  const view = linkView(all, categories, row("Food"));
  expect(view.linked.map((item) => item.id)).toEqual(["groceries", "cafes"]);
  expect(view.available).toEqual([
    { id: "fun", name: "Fun", note: "now counts towards Fun" },
    { id: "pets", name: "Pets", note: "no envelope yet" },
  ]);
});

it("gathers this month's uncategorised spending with where each merchant usually goes", () => {
  const view = sortView(entries, all, categories, "2026-12-17");
  // Money in, other months and days still to come are left out.
  expect(view.payments.map((item) => [item.what, item.amount, item.note])).toEqual([
    ["CARD 4411", "£7.00", "6 Dec · no category"],
    ["Corner Shop", "£20.00", "5 Dec · waiting to be categorised"],
    ["Tesco", "£12.50", "3 Dec · usually Food"],
  ]);
  expect(view.payments[2]!.suggestion).toMatchObject({ categoryId: "groceries", name: "Food" });
  expect(view.unbudgeted).toEqual([
    { id: "pets", name: "Pets", spent: "£15.00 spent in December" },
  ]);
  expect(view.count).toBe(4);
  expect(view.line).toBe(
    "3 payments with no category · 1 category with no envelope · £54.50 not counted yet",
  );
  expect(view.caption).toBe(
    "£39.50 across 3 payments has no category, so no envelope is counting it.",
  );
});

it("lists the automatic categories worth a check, with where else the merchant has gone", () => {
  const sorted = entries.filter((item) => item.categoryId);
  const checked = [
    ...sorted,
    // The user's own choice outranks how often the other category was used.
    entry("2026-11-02", "fun", -900, "Medusa", { status: "manual" }),
    entry("2026-11-03", "cafes", -700, "Medusa"),
    entry("2026-11-04", "cafes", -650, "Medusa"),
    entry("2026-12-08", "cafes", -814, "Medusa", { review: "differs" }),
    entry("2026-12-09", "pets", -18039, "World Duty Free", { review: "new" }),
    entry("2026-12-10", "groceries", -450, "Unknown merchant", {
      description: "CARD 9",
      review: "unsure",
    }),
    // Settled by hand, next month, or money in: none of these is asked about.
    entry("2026-12-11", "fun", -500, "Medusa", { status: "manual", review: "unsure" }),
    entry("2026-12-25", "fun", -500, "Medusa", { review: "unsure" }),
    entry("2026-12-12", "fun", 500, "Medusa", { review: "unsure" }),
  ];
  const view = sortView(checked, { ...all, unbudgeted: [] }, categories, "2026-12-17");
  expect(view.checks.map((item) => [item.what, item.amount, item.note])).toEqual([
    ["CARD 9", "£4.50", "10 Dec · put in Food as a best guess"],
    ["World Duty Free", "£180.39", "9 Dec · put in Pets · first payment here"],
    ["Medusa", "£8.14", "8 Dec · put in Food, usually Fun"],
  ]);
  expect(view.checks[2]!.current).toMatchObject({ categoryId: "cafes", name: "Food" });
  expect(view.checks[2]!.suggestion).toMatchObject({ categoryId: "fun", name: "Fun" });
  expect(view.checks[0]!.suggestion).toBeNull();
  expect(view.payments).toEqual([]);
  expect(view.count).toBe(3);
  expect(view.line).toBe("3 payments to check");
  expect(view.caption).toBe(
    "Every payment this month has a category. 3 automatic choices could do with a look.",
  );
  // Alongside something uncounted, the total is still given.
  expect(sortView([...checked, ...entries], all, categories, "2026-12-17").line).toBe(
    "3 payments with no category · 1 category with no envelope · 3 payments to check · £54.50 not counted yet",
  );
});

it("has nothing to sort once every payment has a place", () => {
  const sorted = entries.filter((item) => item.categoryId);
  const view = sortView(sorted, { ...all, unbudgeted: [] }, categories, "2026-12-17");
  expect(view).toMatchObject({ count: 0, payments: [], checks: [], unbudgeted: [] });
});

it("averages a category over the finished months the transactions reach", () => {
  // October and November: the ledger starts in October, so September is not a month of nothing.
  expect(monthlyAverage(entries, "groceries", "2026-12", 3)).toEqual({ months: 2, average: 5000 });
  expect(monthlyAverage(entries, "pets", "2026-12", 1)).toEqual({ months: 1, average: 2500 });
  expect(monthlyAverage([], "pets", "2026-12", 3)).toEqual({ months: 0, average: 0 });
});
