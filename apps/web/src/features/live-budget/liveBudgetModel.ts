import {
  budgetPosition,
  canonicalCategory,
  formatGbp,
  liveBudgetAt,
  pence,
  type BudgetBehaviour,
  type BudgetMove,
  type BudgetPlan,
  type BudgetSpan,
  type CategoryBudget,
  type CategoryBudgets,
} from "@wealth/domain";
import { formatPounds } from "../../lib/money";
import {
  analysisWindow,
  entryRole,
  fetchRange,
  HISTORY,
  shiftMonth,
  type LedgerEntry,
} from "../analysis/ledgerModel";

export type Tone = "ok" | "ahead" | "over" | "neutral";
export interface Term {
  label: string;
  value: string;
  total?: boolean;
}
export interface EnvelopeView {
  name: string;
  behaviour: BudgetBehaviour;
  linked: boolean;
  // The figure, the word after it, and the line under it on a tile.
  amount: string;
  suffix: string;
  status: string;
  detail: string;
  tone: Tone;
  over: boolean;
  // How full the envelope is, and where the level should be by tonight for one that is paced.
  level: number;
  pace: number | null;
  caption: string;
  terms: Term[];
  explain: string;
}

// The ledger reaches back two years at most.
const POT_HISTORY = 24;
export const behaviourLabels: Record<BudgetBehaviour, string> = {
  reset: "Resets",
  roll: "Rolls over",
  fixed: "Fixed bill",
};
const at = (date: string) => new Date(`${date}T00:00:00Z`);
const dated = (date: string, options: Intl.DateTimeFormatOptions) =>
  at(date).toLocaleDateString("en-GB", { ...options, timeZone: "UTC" });
export const monthName = (value: string) => dated(`${value}-01`, { month: "long" });
const dayNumber = (date: string) => Number(date.slice(8, 10));
const dayAfter = (date: string) =>
  new Date(at(date).getTime() + 86400000).toISOString().slice(0, 10);
// Whole pounds at a glance, but pence once an amount is under a pound so it never reads as £0.
const pounds = (value: number) =>
  value !== 0 && Math.abs(value) < 100 ? formatGbp(pence(value)) : formatPounds(value);
const exact = (value: number) => formatGbp(pence(Math.abs(value)));
const share = (part: number, whole: number) =>
  whole > 0 ? Math.max(0, Math.min(1, part / whole)) : 0;
const sameName = (a: string, b: string) => canonicalCategory(a, [b]) === b;

// The window Overview and Analysis already load, widened to reach the oldest pot's first month.
export function ledgerRange(today: string, plan: Pick<BudgetPlan, "liveBudgetRollovers"> | null) {
  const month = today.slice(0, 7);
  const shared = fetchRange(analysisWindow(month, HISTORY, today));
  const earliest = shiftMonth(month, -POT_HISTORY);
  const oldest = (plan?.liveBudgetRollovers ?? []).reduce<string>(
    (first, rollover) => (rollover.since < first ? rollover.since : first),
    shared.from.slice(0, 7),
  );
  return { from: `${oldest < earliest ? earliest : oldest}-01`, to: shared.to };
}

// "this week" or "this month", and the day everything that resets starts again.
export function periodWords(all: Pick<CategoryBudgets, "period" | "span">) {
  const next = dayAfter(all.span.to);
  const week = all.period === "week";
  return {
    unit: all.period,
    refillShort: week ? "Mon" : dated(next, { day: "numeric", month: "short" }),
    refillDay: week
      ? `Monday ${dated(next, { day: "numeric", month: "long" })}`
      : dated(next, { day: "numeric", month: "long" }),
    refillTitle: week
      ? "Refills Monday"
      : `Refills ${dated(next, { day: "numeric", month: "long" })}`,
  };
}

export function envelopeView(all: CategoryBudgets, row: CategoryBudget): EnvelopeView {
  const thisMonth = monthName(all.month);
  const next = monthName(shiftMonth(all.month, 1));
  const base = {
    name: row.name,
    behaviour: row.behaviour,
    linked: row.categoryIds.length > 0,
    pace: null,
  };
  if (row.behaviour === "roll") {
    const total = row.budget + row.carried;
    const left = total - row.spent;
    return {
      ...base,
      amount: exact(left),
      suffix: left < 0 ? "overdrawn" : "in the pot",
      status: left < 0 ? "Owed" : "Pot",
      detail: `rolls into ${next}`,
      tone: left < 0 ? "over" : "neutral",
      over: left < 0,
      level: share(left, total),
      caption: `${pounds(row.budget)} a month. ${
        row.carried < 0
          ? `${pounds(-row.carried)} overspent before ${thisMonth}`
          : `${pounds(row.carried)} carried in`
      }, ${pounds(row.spent)} spent in ${thisMonth}.`,
      terms: [
        {
          label: `Carried in from ${monthName(shiftMonth(all.month, -1))}`,
          value: `${row.carried < 0 ? "− " : ""}${exact(row.carried)}`,
        },
        { label: `${thisMonth}’s budget`, value: `+ ${exact(row.budget)}` },
        { label: `Spent in ${thisMonth}`, value: `− ${exact(row.spent)}` },
        { label: left < 0 ? "Overdrawn" : "In the pot now", value: exact(left), total: true },
      ],
      explain: `Whatever is in the pot on ${all.days} ${thisMonth} carries into ${next}, and an overspend carries too. As things stand ${
        left < 0 ? `${pounds(-left)} is owed` : `${pounds(left)} rolls on`
      }, plus ${pounds(row.budget)} on 1 ${next}.`,
    };
  }
  if (row.behaviour === "fixed") {
    const due = row.budget - row.spent;
    return {
      ...base,
      amount: due === 0 ? "Paid" : exact(due),
      suffix: due > 0 ? "to come" : due < 0 ? "over" : "",
      status: "Bill",
      detail: `${pounds(row.spent)} of ${pounds(row.budget)} paid`,
      tone: due < 0 ? "over" : "neutral",
      over: due < 0,
      // A bill fills up as it is paid.
      level: share(row.spent, row.budget),
      caption: `${exact(row.spent)} of ${exact(row.budget)} paid for ${thisMonth}.`,
      terms: [
        { label: `${thisMonth}’s bills`, value: exact(row.budget) },
        { label: "Paid so far", value: `− ${exact(row.spent)}` },
        { label: due < 0 ? "Over" : "Still to come", value: exact(due), total: true },
      ],
      explain:
        "Checked off as it is paid. A fixed bill is never paced and stays out of what is left to spend.",
    };
  }
  const { allowance, spent, left, elapsed, status } = budgetPosition(all, row);
  const words = periodWords(all);
  const week = all.period === "week";
  const covered = left === 0 && row.moved > 0;
  return {
    ...base,
    amount: exact(left),
    suffix: left < 0 ? "over" : "left",
    status:
      left < 0
        ? `Refills ${words.refillShort}`
        : covered
          ? "Covered"
          : spent === 0
            ? "Untouched"
            : status === "ahead"
              ? "Ahead of pace"
              : "On pace",
    detail: `of ${exact(allowance)}`,
    tone: left < 0 ? "over" : covered ? "neutral" : status === "ahead" ? "ahead" : "ok",
    over: left < 0,
    level: share(left, allowance),
    pace: 1 - elapsed,
    caption: `${exact(spent)} spent of ${exact(allowance)} this ${words.unit}.`,
    terms: [
      week
        ? { label: `A week of ${exact(row.budget)} a month`, value: exact(row.share) }
        : { label: `${thisMonth}’s budget`, value: exact(row.share) },
      ...(row.moved === 0
        ? []
        : [
            {
              label: row.moved > 0 ? "Moved in from other envelopes" : "Moved out to cover others",
              value: `${row.moved > 0 ? "+" : "−"} ${exact(row.moved)}`,
            },
          ]),
      { label: `Spent this ${words.unit}`, value: `− ${exact(spent)}` },
      {
        label: left < 0 ? `Over this ${words.unit}` : `Left this ${words.unit}`,
        value: exact(left),
        total: true,
      },
    ],
    explain: week
      ? `Refills to ${exact(row.share)} on ${words.refillDay}, whatever happens this week. Nothing is carried over: unspent money stays in your account and an overspend is forgotten.`
      : `Refills to ${exact(row.share)} on ${words.refillDay}. Anything unspent stays in your account and an overspend is forgotten.`,
  };
}

const everyday = (all: CategoryBudgets) => all.budgets.filter((row) => row.behaviour === "reset");
// What is left across the budgets that reset, after the ones that went over.
export function summary(all: CategoryBudgets) {
  const rows = everyday(all);
  const total = rows.reduce((sum, row) => sum + row.allowance, 0);
  const left = rows.reduce((sum, row) => sum + row.allowance - row.periodSpent, 0);
  return {
    count: rows.length,
    label: `${left < 0 ? "Over" : "Left"} this ${all.period}`,
    value: exact(left),
    over: left < 0,
    of: `of ${exact(total)}`,
  };
}
// The days of this week, or the weeks of this month, with how far through them today is.
export function periodSteps(all: CategoryBudgets) {
  const state = (from: number, to: number, now: number) =>
    to < now ? "past" : from <= now ? "current" : "future";
  return all.period === "week"
    ? Array.from({ length: all.span.days }, (_, index) => ({
        label: new Date(at(all.span.from).getTime() + index * 86400000).toLocaleDateString(
          "en-GB",
          { weekday: "short", timeZone: "UTC" },
        ),
        size: 1,
        state: state(index + 1, index + 1, all.span.day),
      }))
    : all.weeks.map((week) => ({
        label: week.from === week.to ? `${week.from}` : `${week.from}–${week.to}`,
        size: week.to - week.from + 1,
        state: state(week.from, week.to, all.day),
      }));
}
// The first and last instants of a period, in local time.
export function spanBounds(span: Pick<BudgetSpan, "from" | "to">) {
  const local = (date: string, add: number) => {
    const [year, month, day] = date.split("-").map(Number);
    return new Date(year!, month! - 1, day! + add).getTime();
  };
  return { start: local(span.from, 0), end: local(span.to, 1) };
}
const wait = (milliseconds: number) => {
  const minutes = Math.max(1, Math.ceil(milliseconds / 60000));
  const days = Math.floor(minutes / 1440);
  const hours = Math.floor((minutes % 1440) / 60);
  return days ? `${days}d ${hours}h` : hours ? `${hours}h ${minutes % 60}m` : `${minutes}m`;
};
const plural = (count: number, word: string) => `${count} ${word}${count === 1 ? "" : "s"}`;
// How long until everything that resets starts again.
export function countdown(all: Pick<CategoryBudgets, "span">, now: number) {
  const minutes = Math.max(1, Math.ceil((spanBounds(all.span).end - now) / 60000));
  const days = Math.floor(minutes / 1440);
  const hours = Math.floor((minutes % 1440) / 60);
  return days
    ? `in ${plural(days, "day")}${hours ? ` ${plural(hours, "hour")}` : ""}`
    : hours
      ? `in ${plural(hours, "hour")}`
      : `in ${plural(minutes, "minute")}`;
}
// What an everyday budget has accrued and not spent at this instant, as it ticks up.
export function nowView(all: CategoryBudgets, row: CategoryBudget, now: number) {
  const { start, end } = spanBounds(all.span);
  const { available, resumesAt } = liveBudgetAt(
    { budget: row.allowance, spent: row.periodSpent },
    start,
    end,
    Math.min(Math.max(now, start), end),
  );
  return {
    available: Math.max(0, available),
    resumesAt,
    status:
      resumesAt === null
        ? `${exact(Math.floor(Math.max(0, available)))} free right now`
        : resumesAt >= end
          ? `Nothing free until it refills ${periodWords(all).refillShort}`
          : `Ahead of pace: free again in ${wait(resumesAt - now)}`,
  };
}
// Across every everyday budget: what is free now, or when the first of them frees up.
export function freeNow(all: CategoryBudgets, now: number) {
  const views = everyday(all).map((row) => ({ name: row.name, ...nowView(all, row, now) }));
  const available = views.reduce((sum, view) => sum + view.available, 0);
  const { end } = spanBounds(all.span);
  const soonest = views
    .filter((view) => view.resumesAt !== null && view.resumesAt < end)
    .sort((a, b) => a.resumesAt! - b.resumesAt!)[0];
  return {
    available,
    waiting: soonest ? `${soonest.name} frees up in ${wait(soonest.resumesAt! - now)}` : null,
  };
}
// Pounds and pence, then the digits that are too small to spend but show the figure moving.
export function tickingParts(value: number) {
  const text = (Math.max(0, value) / 100).toFixed(5);
  return [
    `£${Number(text.slice(0, -3)).toLocaleString("en-GB", { minimumFractionDigits: 2 })}`,
    text.slice(-3),
  ] as const;
}

// The envelopes with enough to spare to cover an overspent one, fullest first.
export function donors(all: CategoryBudgets, row: CategoryBudget) {
  const need = row.periodSpent - row.allowance;
  if (row.behaviour !== "reset" || need <= 0) return [];
  return everyday(all)
    .map((other) => ({ row: other, spare: other.allowance - other.periodSpent }))
    .filter((other) => other.row.name !== row.name && other.spare > 0)
    .sort((a, b) => b.spare - a.spare)
    .slice(0, 3)
    .map((other) => ({
      name: other.row.name,
      categoryIds: other.row.categoryIds,
      spare: `${exact(other.spare)} spare`,
      label:
        other.spare >= need
          ? `Cover ${exact(need)} from ${other.row.name}`
          : `Move ${exact(other.spare)} from ${other.row.name}`,
      move: {
        period: all.span.key,
        from: other.row.name,
        to: row.name,
        amount: pence(Math.min(other.spare, need)),
      } satisfies BudgetMove,
    }));
}
// The moves in this period that this envelope took part in, as sentences that can be undone.
export function movesFor(
  plan: Pick<BudgetPlan, "liveBudgetMoves">,
  all: CategoryBudgets,
  row: CategoryBudget,
) {
  if (row.behaviour !== "reset") return [];
  const names = everyday(all).map((other) => other.name);
  return (plan.liveBudgetMoves ?? [])
    .filter(
      (move) =>
        move.period === all.span.key &&
        (sameName(move.from, row.name) || sameName(move.to, row.name)) &&
        names.some((name) => sameName(move.from, name)) &&
        names.some((name) => sameName(move.to, name)),
    )
    .map((move) => ({
      move,
      text: sameName(move.to, row.name)
        ? `${exact(move.amount)} moved in from ${canonicalCategory(move.from, names)} for this ${all.period}.`
        : `${exact(move.amount)} moved out to ${canonicalCategory(move.to, names)} for this ${all.period}.`,
    }));
}
// What was spent from an envelope in its period, newest first.
export function spentList(
  entries: readonly LedgerEntry[],
  all: CategoryBudgets,
  row: CategoryBudget,
  today: string,
  limit = 6,
) {
  const from = row.behaviour === "reset" ? all.span.from : `${all.month}-01`;
  const ids = new Set(row.categoryIds);
  const mine = entries
    .filter(
      (entry) =>
        entry.currency === "GBP" &&
        entry.amount < 0 &&
        entryRole(entry) === "spending" &&
        !!entry.categoryId &&
        ids.has(entry.categoryId) &&
        entry.date >= from &&
        entry.date <= today,
    )
    .sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));
  return {
    title:
      row.behaviour === "reset" && all.period === "week"
        ? "Spent this week"
        : `Spent in ${monthName(all.month)}`,
    items: mine.slice(0, limit).map((entry) => ({
      key: entry.key,
      when: dated(entry.date, { weekday: "short", day: "numeric" }),
      what: entry.merchant || entry.description || "Payment",
      amount: exact(entry.amount),
    })),
    more: Math.max(0, mine.length - limit),
  };
}
// Whether each earlier week or month stayed inside its budget.
export function historyView(all: CategoryBudgets, row: CategoryBudget) {
  const week = all.period === "week";
  const cells = row.history.map((past) => {
    const kept = past.spent <= past.allowance;
    const short = { day: "numeric", month: "short" } as const;
    const when = !week
      ? dated(past.from, { month: "long" })
      : `${past.from.slice(0, 7) === past.to.slice(0, 7) ? dayNumber(past.from) : dated(past.from, short)}–${dated(past.to, short)}`;
    return {
      key: past.key,
      kept,
      label: `${when}: ${exact(past.spent)} of ${exact(past.allowance)}, ${
        kept ? "kept" : `${exact(past.spent - past.allowance)} over`
      }`,
    };
  });
  return {
    title: `Last ${plural(cells.length, all.period)}`,
    kept: `Kept ${cells.filter((cell) => cell.kept).length} of ${cells.length}`,
    cells,
  };
}
