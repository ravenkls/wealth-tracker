import {
  budgetPosition,
  formatGbp,
  liveBudgetAt,
  pence,
  type BudgetBehaviour,
  type BudgetPlan,
  type CategoryBudget,
  type CategoryBudgets,
} from "@wealth/domain";
import { formatPounds } from "../../lib/money";
import { analysisWindow, fetchRange, HISTORY, shiftMonth } from "../analysis/ledgerModel";

export type Period = "week" | "month";
export type Lens = "now" | Period;
export type Tone = "ok" | "ahead" | "over" | "neutral";
export interface Term {
  label: string;
  value: string;
  total?: boolean;
}
export interface RowView {
  name: string;
  behaviour: BudgetBehaviour;
  linked: boolean;
  caption: string;
  spentLabel: string;
  headline: string;
  status: string;
  tone: Tone;
  // Shares of the bar: how much is spent, where today sits and how much was carried in.
  fill: number;
  marker: number | null;
  carriedShare: number;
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
export const monthName = (value: string) =>
  new Date(`${value}-01T00:00:00Z`).toLocaleDateString("en-GB", {
    month: "long",
    timeZone: "UTC",
  });
// Whole pounds at a glance, but pence once an amount is under a pound so it never reads as £0.
const pounds = (value: number) =>
  value !== 0 && Math.abs(value) < 100 ? formatGbp(pence(value)) : formatPounds(value);
const exact = (value: number) => formatGbp(pence(Math.abs(value)));
const share = (part: number, whole: number) =>
  whole > 0 ? Math.max(0, Math.min(1, part / whole)) : 1;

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

export function rowView(all: CategoryBudgets, row: CategoryBudget, period: Period): RowView {
  const thisMonth = monthName(all.month);
  const next = monthName(shiftMonth(all.month, 1));
  const base = {
    name: row.name,
    behaviour: row.behaviour,
    linked: row.categoryIds.length > 0,
    marker: null,
    carriedShare: 0,
  };
  if (row.behaviour === "roll") {
    const total = row.budget + row.carried;
    const left = total - row.spent;
    return {
      ...base,
      caption: `${pounds(row.budget)} a month · ${
        row.carried < 0
          ? `${pounds(-row.carried)} overspent before ${thisMonth}`
          : `${pounds(row.carried)} carried in`
      }`,
      spentLabel: `${pounds(row.spent)} spent in ${thisMonth}`,
      headline: pounds(Math.abs(left)),
      status: left < 0 ? "overdrawn" : "in the pot",
      tone: left < 0 ? "over" : "neutral",
      fill: share(row.spent, total),
      carriedShare: row.carried > 0 ? share(row.carried, total) : 0,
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
      caption: `${pounds(row.budget)} a month`,
      spentLabel: `${pounds(row.spent)} of ${pounds(row.budget)} paid`,
      headline: due > 0 ? pounds(due) : due < 0 ? `${pounds(-due)} over` : "Paid",
      status: due > 0 ? "still to come" : due < 0 ? "more than budgeted" : `for ${thisMonth}`,
      tone: due < 0 ? "over" : "neutral",
      fill: share(row.spent, row.budget),
      terms: [
        { label: `${thisMonth}’s bills`, value: exact(row.budget) },
        { label: "Paid so far", value: `− ${exact(row.spent)}` },
        { label: due < 0 ? "Over" : "Still to come", value: exact(due), total: true },
      ],
      explain:
        "Checked off as it is paid. A fixed bill is never paced by week and stays out of what is left to spend.",
    };
  }
  const { allowance, spent, left, elapsed, status } = budgetPosition(all, row, period);
  const week = period === "week";
  const earlier = row.weekAllowance - row.weekShare;
  return {
    ...base,
    caption: week
      ? `${pounds(row.weekShare)} a week${
          earlier === 0
            ? ""
            : ` · ${earlier > 0 ? "+" : "−"}${pounds(Math.abs(earlier))} from earlier weeks`
        }`
      : `${pounds(row.budget)} a month`,
    spentLabel: `${pounds(spent)} spent of ${pounds(Math.max(0, allowance))}`,
    headline: left < 0 ? `${pounds(-left)} over` : `${pounds(left)} left`,
    status:
      status === "over"
        ? week
          ? "over this week"
          : "over budget"
        : status === "ahead"
          ? "ahead of pace"
          : "on pace",
    tone: status === "over" ? "over" : status === "ahead" ? "ahead" : "ok",
    fill: share(spent, allowance),
    marker: elapsed,
    terms: week
      ? [
          { label: `This week’s share of ${exact(row.budget)}`, value: exact(row.weekShare) },
          ...(earlier === 0
            ? []
            : [
                {
                  label: earlier > 0 ? "Unspent in earlier weeks" : "Overspent in earlier weeks",
                  value: `${earlier > 0 ? "+" : "−"} ${exact(earlier)}`,
                },
              ]),
          { label: "Spent this week", value: `− ${exact(spent)}` },
          {
            label: left < 0 ? "Over this week" : "Left this week",
            value: exact(left),
            total: true,
          },
        ]
      : [
          { label: `${thisMonth}’s budget`, value: exact(row.budget) },
          { label: "Spent so far", value: `− ${exact(spent)}` },
          { label: left < 0 ? "Over budget" : "Left this month", value: exact(left), total: true },
        ],
    explain: `Starts fresh at ${pounds(row.budget)} on 1 ${next}. Anything unspent stays in your account and an overspend is forgotten.`,
  };
}

const everyday = (all: CategoryBudgets) => all.budgets.filter((row) => row.behaviour === "reset");
const list = (names: readonly string[]) =>
  names.length > 1 ? `${names.slice(0, -1).join(", ")} and ${names.at(-1)}` : (names[0] ?? "");
// What is left across the budgets that reset, after the ones that went over.
export function summary(all: CategoryBudgets, period: Period) {
  const positions = everyday(all).map((row) => ({
    name: row.name,
    left: budgetPosition(all, row, period).left,
  }));
  const over = positions.filter((position) => position.left < 0).map((position) => position.name);
  const count = positions.length;
  return {
    left: positions.reduce((sum, position) => sum + position.left, 0),
    note: !count
      ? "No budgets reset each month yet"
      : `across ${count} everyday ${count === 1 ? "budget" : "budgets"}${
          over.length ? `, after ${list(over)} went over` : ", all within budget"
        }`,
  };
}
// The days of this week, or the weeks of this month, with how far through them today is.
export function periodStrip(all: CategoryBudgets, period: Period) {
  const span = all.weeks[all.week]!;
  const month = monthName(all.month);
  const left = (period === "week" ? span.to : all.days) - all.day;
  const [year, number] = all.month.split("-").map(Number);
  const weekday = (day: number) =>
    new Date(Date.UTC(year!, number! - 1, day)).toLocaleDateString("en-GB", {
      weekday: "short",
      timeZone: "UTC",
    });
  return {
    label:
      period === "week"
        ? `Week ${all.week + 1} · ${span.from}–${span.to} ${month}`
        : `${month} · day ${all.day} of ${all.days}`,
    remaining: left === 0 ? "last day" : `${left} ${left === 1 ? "day" : "days"} after today`,
    steps:
      period === "week"
        ? Array.from({ length: span.to - span.from + 1 }, (_, index) => span.from + index).map(
            (day) => ({
              label: weekday(day),
              size: 1,
              state: day < all.day ? "past" : day === all.day ? "current" : "future",
            }),
          )
        : all.weeks.map((week, index) => ({
            label: `W${index + 1} · ${week.from}–${week.to}`,
            size: week.to - week.from + 1,
            state: index < all.week ? "past" : index === all.week ? "current" : "future",
          })),
  };
}
// One week of an everyday budget against its share, for the strip inside an open row.
export function weekViews(all: CategoryBudgets, row: CategoryBudget) {
  return row.weeks.map((week, index) => {
    const future = index > all.week;
    return {
      label: `W${index + 1} · ${week.from}–${week.to}`,
      current: index === all.week,
      text: future
        ? `${pounds(week.share)} share`
        : `${pounds(week.spent)} of ${pounds(week.share)}`,
      fill: future ? 0 : share(week.spent, week.share),
      over: week.spent > week.share,
    };
  });
}

const wait = (milliseconds: number) => {
  const minutes = Math.max(1, Math.ceil(milliseconds / 60000));
  const days = Math.floor(minutes / 1440);
  const hours = Math.floor((minutes % 1440) / 60);
  return days ? `${days}d ${hours}h` : hours ? `${hours}h ${minutes % 60}m` : `${minutes}m`;
};
// What an everyday budget has accrued and not spent at this instant, as it ticks up.
export function nowView(row: CategoryBudget, start: number, end: number, now: number) {
  const { available, resumesAt } = liveBudgetAt(
    row,
    start,
    end,
    Math.min(Math.max(now, start), end),
  );
  return {
    available: Math.max(0, available),
    status:
      resumesAt === null
        ? "available now"
        : resumesAt >= end
          ? `over until ${new Date(end).toLocaleDateString("en-GB", { month: "long" })}`
          : `spend again in ${wait(resumesAt - now)}`,
    tone: (resumesAt === null ? "ok" : resumesAt >= end ? "over" : "ahead") as Tone,
    fill: share(row.spent, row.budget),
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
export const nowTotal = (all: CategoryBudgets, start: number, end: number, now: number) =>
  everyday(all).reduce((sum, row) => sum + nowView(row, start, end, now).available, 0);
