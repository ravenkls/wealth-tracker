import { expect, it } from "vitest";
import {
  categoryBudgets,
  month,
  pence,
  withPotCleared,
  type BudgetHold,
  type BudgetMove,
  type BudgetPeriod,
  type BudgetPlan,
} from "@wealth/domain";
import type { LedgerEntry } from "../analysis/ledgerModel";
import {
  countdown,
  earlierList,
  envelopeView,
  freeNow,
  historyView,
  holdsFor,
  ledgerRange,
  monthNote,
  monthView,
  moveEffect,
  mover,
  moverOffer,
  movesFor,
  nowView,
  periodSteps,
  periodWords,
  potReset,
  spanBounds,
  spentList,
  summary,
  tickingParts,
  usualPlaces,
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
it("moves money into an envelope that is over, sized on a slider", () => {
  const start = { from: null, amount: null };
  expect(moverOffer(weekly, row(weekly, "Fun"))).toEqual({
    title: "Move money into Fun",
    reason: "£5.50 over this week. Cover it from another envelope.",
  });
  expect(moverOffer(weekly, row(weekly, "Holidays"))).toBeNull();
  expect(mover(weekly, row(weekly, "Holidays"), start)).toBeNull();

  // It opens on what clears the overspend, from the envelope with the most to spare.
  const cover = mover(weekly, row(weekly, "Fun"), start)!;
  expect(cover).toMatchObject({
    note: "Only this week’s money moves. Everything refills as normal on Monday 21 December.",
    sources: [
      { name: "Food", label: "Food", note: "£42.00 spare", categoryIds: ["food"], selected: true },
    ],
    from: "Food",
    self: false,
    amount: 550,
    max: 4200,
    amountText: "£5.50",
    amountNote: "from Food",
    maxText: "£42.00",
    label: "How much to move from Food into Fun",
    // The track: what clears the overspend, then extra to spend.
    zones: [
      { size: 550, tone: "over" },
      { size: 3650, tone: "ok" },
    ],
    marks: [
      { at: 550, label: "Clear this week", amount: "£5.50", tone: "over", selected: true },
      { at: 4200, label: "All spare", amount: "£42.00", tone: "ok", selected: false },
    ],
    less: 500,
    more: 600,
    verdict: { text: "Clears this week’s overspend exactly.", tone: "ok" },
    confirm: "Move £5.50",
    draft: {
      kind: "move",
      move: {
        period: "2026-12-14",
        from: "Food",
        to: "Fun",
        amount: 550,
        received: 550,
        month: "2026-12",
      },
    },
  });
  // A drag lands on whole pounds, and catches on the amounts that finish a job.
  expect([580, 1234, 4190, 20].map(cover.snap)).toEqual([550, 1200, 4200, 0]);

  const less = mover(weekly, row(weekly, "Fun"), { from: "Food", amount: 300 })!;
  expect(less.verdict).toEqual({ text: "Fun would still be £2.50 over this week.", tone: "over" });
  expect(less).toMatchObject({ less: 200, more: 400, confirm: "Move £3.00" });
  // Past the overspend it is fresh money to spend this week.
  const more = mover(weekly, row(weekly, "Fun"), { from: "Food", amount: 2000 })!;
  expect(more.verdict.text).toBe(
    "Clears everything, and leaves £14.50 extra to spend on Fun this week.",
  );
  expect(more.draft).toMatchObject({ move: { amount: 2000, received: 2000 } });
  // Never more than the source has, and nothing to save at nothing.
  expect(mover(weekly, row(weekly, "Fun"), { from: "Food", amount: 99999 })!.amount).toBe(4200);
  expect(mover(weekly, row(weekly, "Fun"), { from: "Food", amount: 0 })).toMatchObject({
    verdict: { text: "Drag the slider, or pick an amount.", tone: "neutral" },
    draft: null,
  });

  const moves = { liveBudgetMoves: [(cover.draft as { move: BudgetMove }).move] };
  const covered = build("week", moves);
  // Before and after for both envelopes, this week and against December.
  expect(moveEffect(weekly, covered, row(weekly, "Fun"), cover)).toEqual([
    {
      name: "Food",
      categoryIds: ["food"],
      tag: "gives £5.50",
      lines: [
        { label: "This week", before: "£42.00 left", after: "£36.50 left", tone: "neutral" },
        { label: "December", before: "£38.90 ahead", after: "£44.40 ahead", tone: "ahead" },
      ],
    },
    {
      name: "Fun",
      categoryIds: ["fun"],
      tag: "gets £5.50",
      lines: [
        { label: "This week", before: "£5.50 over", after: "£0.00 left", tone: "neutral" },
        { label: "December", before: "£11.02 under", after: "£16.52 under", tone: "ok" },
      ],
    },
  ]);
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
    "£5.50 moved in from Food this week.",
  ]);
  expect(movesFor(moves, covered, row(covered, "Food")).map((entry) => entry.text)).toEqual([
    "£5.50 set aside this week for Fun.",
  ]);
  // A move made in a week counts in its month too.
  expect(movesFor(moves, monthly, row(monthly, "Fun")).map((entry) => entry.text)).toEqual([
    "£5.50 moved in from Food this month.",
  ]);

  // By the month it is a plain top-up: nothing to put right, and all of it can be spent.
  expect(moverOffer(monthly, row(monthly, "Fun"))!.reason).toBe(
    "Top it up from another envelope in December.",
  );
  const top = mover(monthly, row(monthly, "Fun"), { from: null, amount: 2000 })!;
  expect(top).toMatchObject({
    max: 10200,
    zones: [{ size: 10200, tone: "ok" }],
    marks: [
      { at: 5100, label: "Half" },
      { at: 10200, label: "All spare" },
    ],
    verdict: { text: "Fun gets £20.00 more to spend in December.", tone: "ok" },
    draft: { move: { period: "2026-12", from: "Food", to: "Fun", amount: 2000 } },
  });
  expect(mover(monthly, row(monthly, "Fun"), start)!.amount).toBe(0);
  const topped = build("month", { liveBudgetMoves: [(top.draft as { move: BudgetMove }).move] });
  expect(moveEffect(monthly, topped, row(monthly, "Fun"), top)).toMatchObject([
    { name: "Food", lines: [{ label: "December", before: "£102.00 left", after: "£82.00 left" }] },
    { name: "Fun", lines: [{ label: "December", before: "£34.50 left", after: "£54.50 left" }] },
  ]);
});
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
it("offers to reset a pot to nothing and shows a reset that can be undone", () => {
  const owing = { category: "Holidays", since: month("2026-11"), opening: pence(-200000) };
  const overdrawn = build("month", { liveBudgetRollovers: [owing] });
  // -£2,000 opening + £300 for November + £300 for December - £186.40 spent.
  expect(potReset(overdrawn, row(overdrawn, "Holidays"))).toEqual({
    offer: {
      title: "Reset pot to £0",
      reason: "Writes off the £1,586.40 it is overdrawn. It still gets £300 on 1 January.",
    },
    done: null,
  });
  expect(potReset(monthly, row(monthly, "Holidays")).offer?.reason).toBe(
    "Clears out the £953.60 in it. It still gets £300 on 1 January.",
  );
  expect(potReset(monthly, row(monthly, "Food"))).toEqual({ offer: null, done: null });
  const reset = build(
    "month",
    withPotCleared({ liveBudgetRollovers: [owing] }, row(overdrawn, "Holidays"), "2026-12-17"),
  );
  expect(potReset(reset, row(reset, "Holidays"))).toEqual({
    offer: null,
    done: "Reset to £0 on 17 December: £1,586.40 of overspending written off.",
  });
  const pot = envelopeView(reset, row(reset, "Holidays"));
  expect(pot).toMatchObject({
    amount: "£0.00",
    suffix: "in the pot",
    over: false,
    level: 0,
    caption:
      "£300 a month. £1,700 overspent before December, £186 spent in December. Reset to £0 on 17 December.",
  });
  expect(pot.terms.map((term) => [term.label, term.value])).toEqual([
    ["Carried in from November", "− £1,700.00"],
    ["December’s budget", "+ £300.00"],
    ["Spent in December", "− £186.40"],
    ["Written off on 17 December", "+ £1,586.40"],
    ["In the pot now", "£0.00"],
  ]);
});
it("says where an envelope’s money usually goes, most often first", () => {
  const entries = [
    entry("2026-06-03", "food", -3100, "ALDI"),
    entry("2026-09-12", "food", -2900, "Aldi"),
    entry("2026-11-28", "food", -4000, "Aldi"),
    entry("2026-10-02", "food", -700, "Co-op"),
    entry("2026-11-02", "food", -900, "Co-op"),
    entry("2026-08-20", "food", -15000, "Costco"),
    entry("2026-08-21", "food", -450, "Bakery"),
    entry("2026-08-22", "food", 450, "Refund"),
    entry("2025-11-30", "food", -5000, "Too long ago"),
    entry("2026-12-18", "food", -999, "Tomorrow"),
    entry("2026-11-05", "fun", -1750, "Cinema"),
  ];
  expect(usualPlaces(entries, monthly, row(monthly, "Food"), "2026-12-17")).toBe(
    "Usually goes on Aldi, Co-op and Costco.",
  );
  expect(usualPlaces(entries, monthly, row(monthly, "Food"), "2026-12-17", 1)).toBe(
    "Usually goes on Aldi.",
  );
  expect(usualPlaces(entries, monthly, row(monthly, "Holidays"), "2026-12-17")).toBeNull();
});
it("lists what came out of an envelope in its period, newest first", () => {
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
  // In weekly mode the rest of the month is listed apart from the week: 14 December is a Monday.
  const before = [
    entry("2026-11-30", "food", -700, "November"),
    entry("2026-12-02", "food", -4500, "Aldi"),
    entry("2026-12-13", "food", -2000, "Costco"),
    entry("2026-12-13", "fun", -600, "Arcade"),
  ];
  expect(earlierList([...entries, ...before], weekly, row(weekly, "Food"))).toEqual({
    title: "Earlier in December",
    total: "£155.00",
    items: [
      { key: "2026-12-13-Costco", when: "Sun 13", what: "Costco", amount: "£20.00" },
      { key: "2026-12-09-Tesco", when: "Wed 9", what: "Tesco", amount: "£90.00" },
      { key: "2026-12-02-Aldi", when: "Wed 2", what: "Aldi", amount: "£45.00" },
    ],
    more: 0,
  });
  expect(earlierList([...entries, ...before], weekly, row(weekly, "Food"), 1)).toMatchObject({
    total: "£155.00",
    more: 2,
  });
  expect(earlierList([...entries, ...before], monthly, row(monthly, "Food"))).toBeNull();
  expect(earlierList(entries.slice(1), weekly, row(weekly, "Food"))).toBeNull();
  expect(earlierList([...entries, ...before], weekly, row(weekly, "Holidays"))).toBeNull();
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
it("catches a month up from inside a week: hold back, or take it from another envelope", () => {
  const names = ["Food", "Fun", "Shop"];
  const make = (extra: Partial<BudgetPlan> = {}, period: BudgetPeriod = "week") =>
    categoryBudgets({
      plan: {
        expenses: [line("Food", 31200), line("Fun", 5200), line("Shop", 20000)],
        ...extra,
      } as BudgetPlan,
      period,
      categories: names.map((name) => ({ id: name.toLowerCase(), name, budgetCategory: name })),
      today: "2026-12-17",
      spending: [
        { date: "2026-12-02", categoryId: "food", amount: 9000 },
        { date: "2026-12-09", categoryId: "food", amount: 9000 },
        { date: "2026-12-15", categoryId: "food", amount: 3000 },
        { date: "2026-12-03", categoryId: "fun", amount: 2000 },
        { date: "2026-12-16", categoryId: "fun", amount: 1750 },
      ],
    });
  const all = make();
  // Food is fine this week (£30 of £72) but £210 of December's £312 is gone by the 17th.
  expect(envelopeView(all, row(all, "Food"))).toMatchObject({
    status: "On pace",
    band: 0,
    month: { text: "December: £38.90 ahead", tone: "ahead" },
  });
  expect(envelopeView(all, row(all, "Shop")).month).toBeNull();
  expect(monthNote(all)).toEqual({ text: "Ahead of pace for December: Food, Fun", tone: "ahead" });
  expect(monthView(all, row(all, "Food"))).toMatchObject({
    title: "December so far",
    status: "£38.90 ahead of pace",
    tone: "ahead",
    spentText: "£210.00 of £312.00",
    paceText: "Pace today £171.10",
  });
  // Holding back is taking it from the envelope itself. It opens on a share of the gap for
  // each week left, and goes up to the whole gap.
  const start = { from: null, amount: null };
  expect(moverOffer(all, row(all, "Food"))!.reason).toBe(
    "£38.90 ahead of pace for December. Catch it up.",
  );
  const food = mover(all, row(all, "Food"), start)!;
  expect(food).toMatchObject({
    // Fun is over this week, so it has nothing to give.
    sources: [
      { name: "Food", label: "This envelope", note: "Hold it back", selected: true },
      { name: "Shop", label: "Shop", note: "£46.15 spare", selected: false },
    ],
    self: true,
    amount: 1297,
    max: 3890,
    amountNote: "held back this week",
    zones: [{ size: 3890, tone: "ahead" }],
    marks: [
      { at: 1297, label: "Over 3 weeks", selected: true },
      { at: 3890, label: "All of the gap", selected: false },
    ],
    verdict: {
      text: "Stick to it and £25.93 of what December is ahead by is left for the weeks after.",
      tone: "ahead",
    },
    confirm: "Hold back £12.97",
    draft: { kind: "hold", hold: { period: "2026-12-14", category: "Food", amount: 1297 } },
  });
  expect(mover(all, row(all, "Food"), { from: "Food", amount: 3890 })!.verdict).toEqual({
    text: "Stick to it and that covers what December is ahead by.",
    tone: "ok",
  });
  // From another envelope it opens on one week's share of the gap, so covering a month does
  // not empty an envelope for a gap that has weeks left to close. None of it is fresh
  // spending room until the gap is closed.
  const lend = mover(all, row(all, "Food"), { from: "Shop", amount: null })!;
  expect(lend).toMatchObject({
    self: false,
    amount: 1297,
    max: 4615,
    zones: [
      { size: 3890, tone: "ahead" },
      { size: 725, tone: "ok" },
    ],
    marks: [
      { at: 1297, label: "A week’s share", tone: "ahead" },
      { at: 3890, label: "Back on pace", tone: "ahead" },
      { at: 4615, label: "All spare", tone: "ok" },
    ],
    verdict: {
      text: "Takes £12.97 off what Food is ahead by for December. £25.93 still to make up.",
      tone: "ahead",
    },
    draft: {
      kind: "move",
      move: {
        period: "2026-12-14",
        from: "Shop",
        to: "Food",
        amount: 1297,
        received: 0,
        month: "2026-12",
      },
    },
  });
  expect(mover(all, row(all, "Food"), { from: "Shop", amount: 3890 })!.verdict.text).toBe(
    "Puts Food back on pace for December.",
  );
  expect(mover(all, row(all, "Food"), { from: "Shop", amount: 4615 })).toMatchObject({
    verdict: { text: "Clears everything, and leaves £7.25 extra to spend on Food this week." },
    draft: { move: { amount: 4615, received: 725 } },
  });
  // An envelope that is on pace has nothing to hold back, and a month has no month to catch up.
  expect(mover(all, row(all, "Shop"), start)!.sources.map((source) => source.name)).toEqual([
    "Food",
  ]);
  expect(mover(make({}, "month"), row(make({}, "month"), "Food"), start)).toMatchObject({
    self: false,
    amount: 0,
  });
  expect(monthView(make({}, "month"), row(all, "Food"))).toBeNull();
  expect(monthNote(make({}, "month"))).toBeNull();

  const holds = { liveBudgetHolds: [(food.draft as { hold: BudgetHold }).hold] };
  const held = make(holds);
  expect(moveEffect(all, held, row(all, "Food"), food)).toEqual([
    {
      name: "Food",
      categoryIds: ["food"],
      tag: "holds back £12.97",
      lines: [
        { label: "This week", before: "£42.00 left", after: "£29.03 left", tone: "neutral" },
        { label: "December", before: "£38.90 ahead", after: "£25.93 to make up", tone: "ahead" },
      ],
    },
  ]);
  expect(envelopeView(held, row(held, "Food"))).toMatchObject({
    amount: "£29.03",
    detail: "of £59.03",
    band: 1297 / 7200,
    level: 2903 / 7200,
    month: { text: "December: £12.97 held back", tone: "neutral" },
  });
  // One hold a week: after it, the money can only come from another envelope.
  expect(mover(held, row(held, "Food"), start)).toMatchObject({ self: false, from: "Shop" });
  expect(holdsFor(holds, held, row(held, "Food")).map((entry) => entry.text)).toEqual([
    "£12.97 held back this week. £25.93 of what December is ahead by is left for the weeks after.",
  ]);
  expect(monthNote(held)).toEqual({
    text: "Ahead of pace for December: Fun · £12.97 set aside this week",
    tone: "ahead",
  });

  const moves = { liveBudgetMoves: [(lend.draft as { move: BudgetMove }).move] };
  const covered = make(moves);
  // Food gets nothing more to spend this week; the month is what was paid for.
  expect(envelopeView(covered, row(covered, "Food"))).toMatchObject({
    amount: "£42.00",
    month: { text: "December: £12.97 covered", tone: "neutral" },
  });
  expect(monthView(covered, row(covered, "Food"))).toMatchObject({
    status: "£25.93 ahead of pace",
    paceText: "Pace £171.10 + £12.97 covered",
  });
  // Shop keeps the rest of its week.
  expect(envelopeView(covered, row(covered, "Shop"))).toMatchObject({
    amount: "£33.18",
    band: 1297 / 4615,
    month: { text: "December: £12.97 lent out", tone: "neutral" },
  });
  expect(summary(covered).value).toBe("£69.68");

  // Fun is over this week as well as ahead for December. It opens on exactly what it is over
  // by, taken from the envelope that is on pace rather than the fuller one that is not.
  const fun = mover(all, row(all, "Fun"), start)!;
  expect(fun).toMatchObject({
    sources: [{ name: "Shop" }, { name: "Food" }],
    amount: 550,
    zones: [
      { size: 550, tone: "over" },
      { size: 348, tone: "ahead" },
      { size: 3717, tone: "ok" },
    ],
    marks: [
      { at: 550, label: "Clear this week", tone: "over" },
      { at: 898, label: "Back on pace", tone: "ahead" },
      { at: 4615, label: "All spare", tone: "ok" },
    ],
    verdict: {
      text: "Clears this week. Fun would still be £3.48 ahead for December.",
      tone: "ahead",
    },
  });
  const week = (fun.draft as { move: BudgetMove }).move;
  expect(week).toEqual({
    period: "2026-12-14",
    from: "Shop",
    to: "Fun",
    amount: 550,
    received: 550,
    month: "2026-12",
  });
  expect(mover(all, row(all, "Fun"), { from: "Shop", amount: 898 })).toMatchObject({
    verdict: { text: "Clears this week and puts December back on pace.", tone: "ok" },
    draft: { move: { amount: 898, received: 550 } },
  });
  const cleared = make({ liveBudgetMoves: [week] });
  expect(moveEffect(all, cleared, row(all, "Fun"), fun)).toMatchObject([
    {
      name: "Shop",
      lines: [
        { before: "£46.15 left", after: "£40.65 left" },
        { before: "£109.68 under", after: "£104.18 under", tone: "ok" },
      ],
    },
    {
      name: "Fun",
      lines: [
        { before: "£5.50 over", after: "£0.00 left", tone: "neutral" },
        { before: "£8.98 ahead", after: "£3.48 ahead", tone: "ahead" },
      ],
    },
  ]);
  expect(envelopeView(cleared, row(cleared, "Fun"))).toMatchObject({
    amount: "£0.00",
    status: "Covered",
    month: { text: "December: £5.50 covered", tone: "neutral" },
  });
  expect(envelopeView(cleared, row(cleared, "Shop")).amount).toBe("£40.65");
  // With the week cleared and nothing left in it to hold back, the rest of the gap can only
  // come from another envelope, a week's share at a time.
  expect(mover(cleared, row(cleared, "Fun"), start)).toMatchObject({
    self: false,
    from: "Shop",
    draft: { move: { amount: 116, received: 0 } },
  });
});
