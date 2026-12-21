import { expect, it } from "vitest";
import { categoryBudgets, month, pence, type BudgetPeriod, type BudgetPlan } from "@wealth/domain";
import type { LedgerEntry } from "../analysis/ledgerModel";
import {
  countdown,
  donors,
  envelopeView,
  freeNow,
  historyView,
  ledgerRange,
  movesFor,
  nowView,
  periodSteps,
  periodWords,
  spanBounds,
  spentList,
  summary,
  tickingParts,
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
  expenses: [line("Food", 31200), line("Fun", 5200), line("Holidays", 30000), line("Bills", 9000)],
  liveBudgetExclusions: ["Bills"],
  liveBudgetRollovers: [{ category: "Holidays", since: month("2026-11"), opening: pence(54000) }],
} as BudgetPlan;
const build = (period: BudgetPeriod, extra: Partial<BudgetPlan> = {}) =>
  categoryBudgets({
    plan: { ...plan, ...extra },
    period,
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
      { date: "2026-12-16", categoryId: "fun", amount: 1750 },
      { date: "2026-12-10", categoryId: "holidays", amount: 18640 },
      { date: "2026-12-01", categoryId: "bills", amount: 9000 },
    ],
  });
const weekly = build("week");
const monthly = build("month");
const row = (all: typeof weekly, name: string) =>
  all.budgets.find((budget) => budget.name === name)!;

it("shows a weekly envelope afresh, however earlier weeks went", () => {
  // £312 a month is £72 a week. £90 went in each of the two weeks before; neither counts here.
  expect(envelopeView(weekly, row(weekly, "Food"))).toMatchObject({
    amount: "£42.00",
    suffix: "left",
    status: "On pace",
    detail: "of £72.00",
    tone: "ok",
    over: false,
    level: 42 / 72,
    pace: 1 - 4 / 7,
    caption: "£30.00 spent of £72.00 this week.",
  });
  const fun = envelopeView(weekly, row(weekly, "Fun"));
  expect(fun).toMatchObject({
    amount: "£5.50",
    suffix: "over",
    status: "Refills Mon",
    tone: "over",
    over: true,
    level: 0,
  });
  expect(fun.explain).toContain("Refills to £12.00 on Monday 21 December");
  expect(envelopeView(monthly, row(monthly, "Food"))).toMatchObject({
    amount: "£102.00",
    status: "Ahead of pace",
    detail: "of £312.00",
    tone: "ahead",
    pace: 1 - 17 / 31,
    caption: "£210.00 spent of £312.00 this month.",
  });
  expect(historyView(weekly, row(weekly, "Food"))).toMatchObject({
    title: "Last 2 weeks",
    kept: "Kept 0 of 2",
    cells: [
      { kept: false, label: "30 Nov–6 Dec: £90.00 of £72.00, £18.00 over" },
      { kept: false, label: "7–13 Dec: £90.00 of £72.00, £18.00 over" },
    ],
  });
});
it("shows a pot with what it carried in and a fixed bill as paid", () => {
  const pot = envelopeView(weekly, row(weekly, "Holidays"));
  expect(pot).toMatchObject({
    amount: "£953.60",
    suffix: "in the pot",
    detail: "rolls into January",
    tone: "neutral",
    pace: null,
    caption: "£300 a month. £840 carried in, £186 spent in December.",
  });
  expect(pot.level).toBeCloseTo(953.6 / 1140);
  expect(pot.terms.map((term) => term.value)).toEqual([
    "£840.00",
    "+ £300.00",
    "− £186.40",
    "£953.60",
  ]);
  expect(pot.explain).toContain("31 December carries into January");
  expect(envelopeView(monthly, row(monthly, "Bills"))).toMatchObject({
    amount: "Paid",
    suffix: "",
    detail: "£90 of £90 paid",
    level: 1,
  });
});
it("totals what is left and counts down to the refill", () => {
  // Food has £42 left and Fun is £5.50 over.
  expect(summary(weekly)).toEqual({
    count: 2,
    label: "Left this week",
    value: "£36.50",
    over: false,
    of: "of £84.00",
  });
  expect(summary(monthly)).toMatchObject({ label: "Left this month", value: "£136.50" });
  expect(periodWords(weekly)).toMatchObject({
    refillTitle: "Refills Monday",
    refillDay: "Monday 21 December",
  });
  expect(periodWords(monthly)).toMatchObject({
    refillTitle: "Refills 1 January",
    refillShort: "1 Jan",
  });
  expect(periodSteps(weekly).map((step) => `${step.label} ${step.state}`)).toEqual([
    "Mon past",
    "Tue past",
    "Wed past",
    "Thu current",
    "Fri future",
    "Sat future",
    "Sun future",
  ]);
  expect(periodSteps(monthly).map((step) => [step.label, step.size, step.state])).toEqual([
    ["1–6", 6, "past"],
    ["7–13", 7, "past"],
    ["14–20", 7, "current"],
    ["21–27", 7, "future"],
    ["28–31", 4, "future"],
  ]);
  const { start, end } = spanBounds(weekly.span);
  expect(new Date(start).getDay()).toBe(1);
  expect(end - start).toBe(7 * 86400000);
  expect(countdown(weekly, end - (3 * 24 + 10) * 3600000)).toBe("in 3 days 10 hours");
  expect(countdown(weekly, end - 5 * 3600000 + 1000)).toBe("in 5 hours");
  expect(countdown(weekly, end - 90000)).toBe("in 2 minutes");
});
it("accrues each envelope across its period and says when an overspent one frees up", () => {
  const { start, end } = spanBounds(weekly.span);
  const day = 86400000;
  // By Thursday noon £36 of Food's £72 has accrued and £30 is spent.
  expect(nowView(weekly, row(weekly, "Food"), start + 3.5 * day)).toMatchObject({
    available: 600,
    status: "£6.00 free right now",
  });
  // Fun spent more than its whole week.
  expect(nowView(weekly, row(weekly, "Fun"), start + 3.5 * day).status).toBe(
    "Nothing free until it refills Mon",
  );
  expect(nowView(weekly, row(weekly, "Food"), start + 2 * day)).toMatchObject({
    available: 0,
    status: "Ahead of pace: free again in 22h 0m",
  });
  // Between whole pence the status rounds down instead of failing on a fraction of a penny.
  expect(nowView(weekly, row(weekly, "Food"), start + 3.5 * day + 1000).status).toBe(
    "£6.00 free right now",
  );
  expect(freeNow(weekly, start + 3.5 * day)).toEqual({ available: 600, waiting: null });
  expect(freeNow(weekly, start + 2 * day)).toEqual({
    available: 0,
    waiting: "Food frees up in 22h 0m",
  });
  expect(end).toBeGreaterThan(start);
  expect(tickingParts(123456.789)).toEqual(["£1,234.56", "789"]);
});
it("offers the envelopes with money to spare to cover one that is over", () => {
  const cover = donors(weekly, row(weekly, "Fun"));
  expect(cover).toEqual([
    {
      name: "Food",
      categoryIds: ["food"],
      spare: "£42.00 spare",
      label: "Cover £5.50 from Food",
      move: { period: "2026-12-14", from: "Food", to: "Fun", amount: 550 },
    },
  ]);
  expect(donors(weekly, row(weekly, "Food"))).toEqual([]);
  expect(donors(weekly, row(weekly, "Holidays"))).toEqual([]);

  const moves = { liveBudgetMoves: [cover[0]!.move] };
  const covered = build("week", moves);
  expect(envelopeView(covered, row(covered, "Fun"))).toMatchObject({
    amount: "£0.00",
    status: "Covered",
    tone: "neutral",
    over: false,
  });
  expect(envelopeView(covered, row(covered, "Fun")).terms.map((term) => term.value)).toEqual([
    "£12.00",
    "+ £5.50",
    "− £17.50",
    "£0.00",
  ]);
  expect(summary(covered).value).toBe("£36.50");
  expect(movesFor(moves, covered, row(covered, "Fun")).map((entry) => entry.text)).toEqual([
    "£5.50 moved in from Food for this week.",
  ]);
  expect(movesFor(moves, covered, row(covered, "Food")).map((entry) => entry.text)).toEqual([
    "£5.50 moved out to Fun for this week.",
  ]);
  // A move belongs to its week alone.
  expect(movesFor(moves, monthly, row(monthly, "Fun"))).toEqual([]);
});
it("lists what came out of an envelope in its period, newest first", () => {
  const entry = (date: string, categoryId: string, amount: number, merchant: string) =>
    ({
      key: `${date}-${merchant}`,
      date,
      amount,
      currency: "GBP",
      categoryId,
      countsAs: "spending",
      merchant,
      description: "",
    }) as LedgerEntry;
  const entries = [
    entry("2026-12-09", "food", -9000, "Tesco"),
    entry("2026-12-15", "food", -1800, "Lidl"),
    entry("2026-12-16", "food", -1200, "Co-op"),
    entry("2026-12-16", "food", 500, "Refund"),
    entry("2026-12-16", "fun", -1750, "Cinema"),
    entry("2026-12-18", "food", -999, "Tomorrow"),
  ];
  expect(spentList(entries, weekly, row(weekly, "Food"), "2026-12-17")).toEqual({
    title: "Spent this week",
    items: [
      { key: "2026-12-16-Co-op", when: "Wed 16", what: "Co-op", amount: "£12.00" },
      { key: "2026-12-15-Lidl", when: "Tue 15", what: "Lidl", amount: "£18.00" },
    ],
    more: 0,
  });
  expect(spentList(entries, monthly, row(monthly, "Food"), "2026-12-17", 2)).toMatchObject({
    title: "Spent in December",
    more: 1,
  });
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
