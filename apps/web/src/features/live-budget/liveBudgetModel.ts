import {
  budgetPosition,
  canonicalCategory,
  formatGbp,
  liveBudgetAt,
  pence,
  potBalance,
  type BudgetBehaviour,
  type BudgetHold,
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
  merchantKey,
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
  // How full the envelope is, and where the level should be by tonight for one that is paced,
  // both as shares of the envelope at full size. `band` is the share set aside off the top.
  level: number;
  pace: number | null;
  band: number;
  // A line about the calendar month, for a weekly envelope that is off its pace or was changed.
  month: { text: string; tone: Tone } | null;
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
    band: 0,
    month: null,
  };
  if (row.behaviour === "roll") {
    const left = potBalance(row);
    // The pot before this month's spending: what the level is measured against.
    const total = left + row.spent;
    const cleared = row.cleared;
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
      }, ${pounds(row.spent)} spent in ${thisMonth}.${
        cleared ? ` Reset to £0 on ${dated(cleared.on, { day: "numeric", month: "long" })}.` : ""
      }`,
      terms: [
        {
          label: `Carried in from ${monthName(shiftMonth(all.month, -1))}`,
          value: `${row.carried < 0 ? "− " : ""}${exact(row.carried)}`,
        },
        { label: `${thisMonth}’s budget`, value: `+ ${exact(row.budget)}` },
        { label: `Spent in ${thisMonth}`, value: `− ${exact(row.spent)}` },
        ...(cleared
          ? [
              {
                label: `${cleared.amount < 0 ? "Cleared out" : "Written off"} on ${dated(
                  cleared.on,
                  { day: "numeric", month: "long" },
                )}`,
                value: `${cleared.amount < 0 ? "−" : "+"} ${exact(cleared.amount)}`,
              },
            ]
          : []),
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
  // The envelope before anything was given away or held back; what is left sits at the bottom.
  const full = allowance + row.given + row.held;
  const received = row.moved + row.given;
  const changed = [
    row.held > 0 ? `${exact(row.held)} held back` : "",
    row.taken > 0 ? `${exact(row.taken)} covered` : "",
    row.given > 0 ? `${exact(row.given)} lent out` : "",
  ].filter(Boolean);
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
    level: share(left, full),
    pace: (1 - elapsed) * share(allowance, full),
    band: share(row.given + row.held, full),
    month: !week
      ? null
      : changed.length
        ? { text: `${thisMonth}: ${changed.join(", ")}`, tone: "neutral" }
        : !row.monthly.offPace
          ? null
          : row.monthly.over > 0
            ? { text: `${thisMonth}: ${exact(row.monthly.over)} over`, tone: "over" }
            : { text: `${thisMonth}: ${exact(row.monthly.ahead)} ahead`, tone: "ahead" },
    caption: `${exact(spent)} spent of ${exact(allowance)} this ${words.unit}.`,
    terms: [
      week
        ? { label: `A week of ${exact(row.budget)} a month`, value: exact(row.share) }
        : { label: `${thisMonth}’s budget`, value: exact(row.share) },
      ...(received > 0
        ? [{ label: "Moved in from other envelopes", value: `+ ${exact(received)}` }]
        : []),
      ...(row.given > 0
        ? [{ label: "Set aside to cover others", value: `− ${exact(row.given)}` }]
        : []),
      ...(row.held > 0
        ? [{ label: `Held back for ${thisMonth}`, value: `− ${exact(row.held)}` }]
        : []),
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
// In weekly mode: which envelopes are running ahead for the month, and what has been set aside
// this week to catch it up. Nothing to say when every one is on pace and untouched.
export function monthNote(all: CategoryBudgets): { text: string; tone: Tone } | null {
  if (all.period !== "week") return null;
  const rows = everyday(all);
  const ahead = rows.filter((row) => row.monthly.offPace && row.held === 0).map((row) => row.name);
  const aside = rows.reduce((sum, row) => sum + row.share - row.allowance, 0);
  const set = aside > 0 ? `${exact(aside)} set aside this week` : "";
  const thisMonth = monthName(all.month);
  return ahead.length
    ? {
        text: `Ahead of pace for ${thisMonth}: ${ahead.join(", ")}${set ? ` · ${set}` : ""}`,
        tone: "ahead",
      }
    : set
      ? { text: `${set} to catch ${thisMonth} up`, tone: "ok" }
      : null;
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

// A weekly envelope against its calendar month: what is spent of the month's budget and where
// the pace is today, moved along by what other envelopes covered or were lent.
export function monthView(all: CategoryBudgets, row: CategoryBudget) {
  if (all.period !== "week" || row.behaviour !== "reset") return null;
  const { pace, covered, lent, ahead, over, offPace } = row.monthly;
  const net = covered - lent;
  const tone: Tone = over > 0 ? "over" : offPace ? "ahead" : "ok";
  return {
    title: `${monthName(all.month)} so far`,
    status:
      over > 0
        ? `${exact(over)} over budget`
        : offPace
          ? `${exact(ahead)} ahead of pace`
          : "On pace",
    tone,
    spent: share(row.spent, row.budget),
    pace: share(pace + net, row.budget),
    spentText: `${exact(row.spent)} of ${exact(row.budget)}`,
    paceText:
      net > 0
        ? `Pace ${exact(pace)} + ${exact(net)} covered`
        : net < 0
          ? `Pace ${exact(pace)} − ${exact(net)} lent out`
          : `Pace today ${exact(pace)}`,
  };
}
// Moving money into an envelope: where from, how much, and what that does.
// The choice so far: the envelope the money comes from (the envelope's own name to hold it
// back, nothing yet for the first on offer) and how much (nothing yet for the suggestion).
export interface MoverChoice {
  readonly from: string | null;
  readonly amount: number | null;
}
export type MoverDraft =
  | { readonly kind: "move"; readonly move: BudgetMove }
  | { readonly kind: "hold"; readonly hold: BudgetHold };
// How many envelopes to offer money from at once.
const SOURCES = 6;
const spare = (row: CategoryBudget) => row.allowance - row.periodSpent;
// What an envelope needs put right: its overspend this period and, in weekly mode, what its
// month is ahead by once that is worth a warning.
function shortfall(all: CategoryBudgets, row: CategoryBudget) {
  const over = Math.max(0, -spare(row));
  const gap = all.period === "week" && row.monthly.offPace ? Math.max(0, row.monthly.ahead) : 0;
  return { over, gap, need: Math.max(over, gap), perWeek: Math.ceil(gap / all.weeksLeft) };
}
// Where money for an envelope can come from. Holding back is taking it from the envelope
// itself: spending less on it this week, for as much of its month's gap as the week has left.
// Then every other everyday envelope with something to spare: the ones on pace for their own
// month before the ones that are not, and the fullest first.
function moverSources(all: CategoryBudgets, row: CategoryBudget) {
  if (row.behaviour !== "reset") return [];
  const { gap } = shortfall(all, row);
  const room = Math.max(0, spare(row));
  return [
    ...(gap > 0 && room > 0 && row.held === 0
      ? [
          {
            name: row.name,
            label: "This envelope",
            note: "Hold it back",
            categoryIds: row.categoryIds,
            max: Math.min(room, gap),
          },
        ]
      : []),
    ...everyday(all)
      .filter((other) => other.name !== row.name && spare(other) > 0)
      .sort((a, b) => Number(a.monthly.offPace) - Number(b.monthly.offPace) || spare(b) - spare(a))
      .map((other) => ({
        name: other.name,
        label: other.name,
        note: `${exact(spare(other))} spare`,
        categoryIds: other.categoryIds,
        max: spare(other),
      })),
  ].slice(0, SOURCES);
}
// The way in, while the mover is shut: nothing when there is nowhere to take money from.
export function moverOffer(all: CategoryBudgets, row: CategoryBudget) {
  if (!moverSources(all, row).length) return null;
  const { over, gap } = shortfall(all, row);
  const thisMonth = monthName(all.month);
  return {
    title: `Move money into ${row.name}`,
    reason:
      over > 0
        ? `${exact(over)} over ${all.period === "week" ? "this week" : `for ${thisMonth}`}. Cover it from another envelope.`
        : gap > 0
          ? `${exact(gap)} ahead of pace for ${thisMonth}. Catch it up.`
          : `Top it up from another envelope ${all.period === "week" ? "this week" : `in ${thisMonth}`}.`,
  };
}
// The mover itself, for one choice of source and amount. Money pays for what has already gone
// wrong before it becomes new spending room: first this period's overspend, then whatever the
// month is ahead by, and only then extra to spend. The slider runs from nothing to all the
// source can give, in whole pounds (smaller steps for small amounts), and catches on the
// amounts that finish one of those jobs.
export function mover(all: CategoryBudgets, row: CategoryBudget, choice: MoverChoice) {
  const sources = moverSources(all, row);
  const source = sources.find((item) => item.name === choice.from) ?? sources[0];
  if (!source) return null;
  const week = all.period === "week";
  const thisMonth = monthName(all.month);
  const when = week ? "this week" : `in ${thisMonth}`;
  const { over, gap, need, perWeek } = shortfall(all, row);
  const self = source.name === row.name;
  const max = source.max;
  const marks: { at: number; label: string }[] = [];
  if (self) {
    if (perWeek < max) marks.push({ at: perWeek, label: `Over ${all.weeksLeft} weeks` });
    marks.push({ at: max, label: max >= gap ? "All of the gap" : "All that’s left" });
  } else {
    if (over > 0 && over <= max)
      marks.push({ at: over, label: week ? "Clear this week" : `Clear ${thisMonth}` });
    if (over === 0 && gap > 0 && perWeek < Math.min(max, gap))
      marks.push({ at: perWeek, label: "A week’s share" });
    if (gap > over && gap <= max) marks.push({ at: gap, label: "Back on pace" });
    // Nothing to put right: a plain top-up, so offer a half as well as the lot.
    if (!marks.length && max >= 200) marks.push({ at: Math.round(max / 200) * 100, label: "Half" });
    if (!marks.some((mark) => mark.at === max)) marks.push({ at: max, label: "All spare" });
  }
  const amount = Math.max(
    0,
    Math.min(max, Math.round(choice.amount ?? (need > 0 ? marks[0]!.at : 0))),
  );
  // The track, in the stretches of what the money does.
  const cleared = self ? 0 : Math.min(over, max);
  const caught = self ? max : Math.min(need, max);
  const zones: { size: number; tone: Tone }[] = [
    { size: cleared, tone: "over" as const },
    { size: caught - cleared, tone: "ahead" as const },
    { size: max - caught, tone: "ok" as const },
  ].filter((zone) => zone.size > 0);
  const toneAt = (at: number): Tone => (at <= cleared ? "over" : at <= caught ? "ahead" : "ok");
  const step = max > 3000 ? 100 : max > 500 ? 50 : 10;
  const stops = [0, ...marks.map((mark) => mark.at), max];
  const left = need - amount;
  const verdict: { text: string; tone: Tone } =
    amount === 0
      ? { text: "Drag the slider, or pick an amount.", tone: "neutral" }
      : self
        ? amount >= gap
          ? { text: `Stick to it and that covers what ${thisMonth} is ahead by.`, tone: "ok" }
          : {
              text: `Stick to it and ${exact(gap - amount)} of what ${thisMonth} is ahead by is left${
                all.weeksLeft > 1 ? " for the weeks after" : ""
              }.`,
              tone: "ahead",
            }
        : amount < over
          ? {
              text: `${row.name} would still be ${exact(over - amount)} over ${when}.`,
              tone: "over",
            }
          : left > 0
            ? {
                text:
                  over > 0
                    ? `Clears this week. ${row.name} would still be ${exact(left)} ahead for ${thisMonth}.`
                    : `Takes ${exact(amount)} off what ${row.name} is ahead by for ${thisMonth}. ${exact(left)} still to make up.`,
                tone: "ahead",
              }
            : left < 0 || need === 0
              ? {
                  text:
                    need > 0
                      ? `Clears everything, and leaves ${exact(-left)} extra to spend on ${row.name} ${when}.`
                      : `${row.name} gets ${exact(amount)} more to spend ${when}.`,
                  tone: "ok",
                }
              : {
                  text: !week
                    ? `Clears ${thisMonth}’s overspend exactly.`
                    : gap === 0
                      ? "Clears this week’s overspend exactly."
                      : over > 0
                        ? `Clears this week and puts ${thisMonth} back on pace.`
                        : `Puts ${row.name} back on pace for ${thisMonth}.`,
                  tone: "ok",
                };
  const draft: MoverDraft | null =
    amount === 0
      ? null
      : self
        ? {
            kind: "hold",
            hold: { period: all.span.key, category: row.name, amount: pence(amount) },
          }
        : {
            kind: "move",
            move: {
              period: all.span.key,
              from: source.name,
              to: row.name,
              amount: pence(amount),
              // In a week, only what clears the overspend or goes past the month's gap can be
              // spent there; the part that pays for the month is not fresh spending room.
              ...(week
                ? {
                    received: pence(Math.min(amount, over) + Math.max(0, amount - need)),
                    month: all.month,
                  }
                : {}),
            },
          };
  return {
    note: `Only this ${all.period}’s money moves. Everything refills as normal on ${periodWords(all).refillDay}.`,
    sources: sources.map((item) => ({
      name: item.name,
      label: item.label,
      note: item.note,
      categoryIds: item.categoryIds,
      selected: item === source,
    })),
    from: source.name,
    self,
    amount,
    max,
    amountText: exact(amount),
    amountNote: self ? "held back this week" : `from ${source.name}`,
    maxText: exact(max),
    label: self
      ? `How much to hold back from ${row.name}`
      : `How much to move from ${source.name} into ${row.name}`,
    zones,
    marks: marks.map((mark) => ({
      ...mark,
      amount: exact(mark.at),
      tone: toneAt(mark.at),
      selected: mark.at === amount,
    })),
    // One step down and up from here, stopping at the amounts that finish a job.
    less: Math.max(0, (Math.ceil(amount / step) - 1) * step, ...stops.filter((at) => at < amount)),
    more: Math.min(
      max,
      (Math.floor(amount / step) + 1) * step,
      ...stops.filter((at) => at > amount),
    ),
    // Where a drag to `raw` lands.
    snap: (raw: number) =>
      stops.find((at) => Math.abs(raw - at) <= Math.max(step * 0.6, max * 0.012)) ??
      Math.max(0, Math.min(max, Math.round(raw / step) * step)),
    verdict,
    confirm: self ? `Hold back ${exact(amount)}` : `Move ${exact(amount)}`,
    draft,
  };
}
export type MoverView = NonNullable<ReturnType<typeof mover>>;
interface Reading {
  text: string;
  tone: Tone;
}
// What the choice does to each envelope it touches: before and after, for this period and,
// in weekly mode, against the month. `next` is every budget with the choice applied.
export function moveEffect(
  all: CategoryBudgets,
  next: CategoryBudgets,
  row: CategoryBudget,
  moving: MoverView,
) {
  const week = all.period === "week";
  const thisMonth = monthName(all.month);
  const { gap } = shortfall(all, row);
  const find = (budgets: CategoryBudgets, name: string) =>
    budgets.budgets.find((budget) => budget.name === name)!;
  const left = (budget: CategoryBudget): Reading => ({
    text: `${exact(spare(budget))} ${spare(budget) < 0 ? "over" : "left"}`,
    tone: spare(budget) < 0 ? "over" : "neutral",
  });
  const pace = ({ monthly }: CategoryBudget): Reading => ({
    text:
      monthly.ahead > 0
        ? `${exact(monthly.ahead)} ahead`
        : monthly.ahead < 0
          ? `${exact(monthly.ahead)} under`
          : "On pace",
    tone: monthly.offPace ? "ahead" : monthly.ahead > 0 ? "neutral" : "ok",
  });
  const block = (name: string, tag: string) => {
    const before = find(all, name);
    const after = find(next, name);
    const line = (label: string, read: (budget: CategoryBudget) => Reading) => ({
      label,
      before: read(before).text,
      after: read(after).text,
      tone: read(after).tone,
    });
    return {
      name,
      categoryIds: before.categoryIds,
      tag,
      lines: [line(week ? "This week" : thisMonth, left), ...(week ? [line(thisMonth, pace)] : [])],
    };
  };
  if (!moving.self)
    return [
      block(moving.from, `gives ${moving.amountText}`),
      block(row.name, `gets ${moving.amountText}`),
    ];
  // Holding back is a promise for the rest of the week: the month catches up once it is kept.
  const held = block(row.name, `holds back ${moving.amountText}`);
  const rest = gap - moving.amount;
  return [
    {
      ...held,
      lines: held.lines.map((line, index) =>
        index === 1
          ? {
              ...line,
              after: rest > 0 ? `${exact(rest)} to make up` : "Covered",
              tone: (rest > 0 ? "ahead" : "ok") as Tone,
            }
          : line,
      ),
    },
  ];
}
// What this envelope is holding back this week, as sentences that can be undone.
export function holdsFor(
  plan: Pick<BudgetPlan, "liveBudgetHolds">,
  all: CategoryBudgets,
  row: CategoryBudget,
) {
  if (all.period !== "week" || row.behaviour !== "reset") return [];
  const thisMonth = monthName(all.month);
  return (plan.liveBudgetHolds ?? [])
    .filter((hold) => hold.period === all.span.key && sameName(hold.category, row.name))
    .map((hold) => {
      const rest = row.monthly.ahead - hold.amount;
      return {
        hold,
        text: `${exact(hold.amount)} held back this week. ${
          rest > 0
            ? `${exact(rest)} of what ${thisMonth} is ahead by is left for the weeks after.`
            : `That covers what ${thisMonth} is ahead by.`
        }`,
      };
    });
}
// The moves that count in this period and that this envelope took part in, as sentences that
// can be undone. A month counts the moves made in its weeks.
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
        (all.period === "week" ? move.period : (move.month ?? move.period.slice(0, 7))) ===
          all.span.key &&
        (sameName(move.from, row.name) || sameName(move.to, row.name)) &&
        names.some((name) => sameName(move.from, name)) &&
        names.some((name) => sameName(move.to, name)),
    )
    .map((move) => ({
      move,
      text: sameName(move.to, row.name)
        ? `${exact(move.amount)} moved in from ${canonicalCategory(move.from, names)} this ${all.period}.`
        : `${exact(move.amount)} set aside this ${all.period} for ${canonicalCategory(move.to, names)}.`,
    }));
}
// The way to reset a pot to nothing, and this month's reset as a sentence that can be undone.
export function potReset(all: CategoryBudgets, row: CategoryBudget) {
  if (row.behaviour !== "roll") return { offer: null, done: null };
  const left = potBalance(row);
  const next = monthName(shiftMonth(all.month, 1));
  const cleared = row.cleared;
  return {
    offer:
      left === 0
        ? null
        : {
            title: "Reset pot to £0",
            reason: `${
              left < 0
                ? `Writes off the ${exact(left)} it is overdrawn.`
                : `Clears out the ${exact(left)} in it.`
            } It still gets ${pounds(row.budget)} on 1 ${next}.`,
          },
    done: cleared
      ? `Reset to £0 on ${dated(cleared.on, { day: "numeric", month: "long" })}: ${exact(cleared.amount)} ${
          cleared.amount < 0 ? "cleared out" : "of overspending written off"
        }.`
      : null,
  };
}
const spendingIn = (entries: readonly LedgerEntry[], row: CategoryBudget) => {
  const ids = new Set(row.categoryIds);
  return entries.filter(
    (entry) =>
      entry.currency === "GBP" &&
      entry.amount < 0 &&
      entryRole(entry) === "spending" &&
      !!entry.categoryId &&
      ids.has(entry.categoryId),
  );
};
const placeName = (entry: LedgerEntry) => entry.merchant || entry.description || "Payment";
// Where an envelope's money has gone most often over the past year, as one line, so the
// envelope says what it is for even in a period with nothing spent.
export function usualPlaces(
  entries: readonly LedgerEntry[],
  all: CategoryBudgets,
  row: CategoryBudget,
  today: string,
  limit = 3,
) {
  const from = `${shiftMonth(all.month, -HISTORY)}-01`;
  const places = new Map<string, { name: string; last: string; count: number; total: number }>();
  for (const entry of spendingIn(entries, row)) {
    if (entry.date < from || entry.date > today) continue;
    const name = placeName(entry);
    const key = merchantKey(name);
    const place = places.get(key) ?? { name, last: entry.date, count: 0, total: 0 };
    places.set(key, place);
    place.count++;
    place.total -= entry.amount;
    // The newest spelling of a name is the one shown.
    if (entry.date >= place.last) Object.assign(place, { name, last: entry.date });
  }
  const names = [...places.values()]
    .sort((a, b) => b.count - a.count || b.total - a.total)
    .slice(0, limit)
    .map((place) => place.name);
  return names.length
    ? `Usually goes on ${new Intl.ListFormat("en-GB", { type: "conjunction" }).format(names)}.`
    : null;
}
const newestFirst = (a: LedgerEntry, b: LedgerEntry) =>
  a.date < b.date ? 1 : a.date > b.date ? -1 : 0;
const listed = (mine: readonly LedgerEntry[], limit: number) => ({
  items: mine.slice(0, limit).map((entry) => ({
    key: entry.key,
    when: dated(entry.date, { weekday: "short", day: "numeric" }),
    what: placeName(entry),
    amount: exact(entry.amount),
  })),
  more: Math.max(0, mine.length - limit),
});
// What was spent from an envelope in its period, newest first.
export function spentList(
  entries: readonly LedgerEntry[],
  all: CategoryBudgets,
  row: CategoryBudget,
  today: string,
  limit = 6,
) {
  const from = row.behaviour === "reset" ? all.span.from : `${all.month}-01`;
  const mine = spendingIn(entries, row)
    .filter((entry) => entry.date >= from && entry.date <= today)
    .sort(newestFirst);
  return {
    title:
      row.behaviour === "reset" && all.period === "week"
        ? "Spent this week"
        : `Spent in ${monthName(all.month)}`,
    ...listed(mine, limit),
  };
}
// In weekly mode: what a weekly envelope spent this month before this week began, newest first.
// It is what the month's figure counts beyond the week on show. Nothing to list otherwise.
export function earlierList(
  entries: readonly LedgerEntry[],
  all: CategoryBudgets,
  row: CategoryBudget,
  limit = 8,
) {
  if (all.period !== "week" || row.behaviour !== "reset") return null;
  const mine = spendingIn(entries, row)
    .filter((entry) => entry.date >= `${all.month}-01` && entry.date < all.span.from)
    .sort(newestFirst);
  if (!mine.length) return null;
  return {
    title: `Earlier in ${monthName(all.month)}`,
    total: exact(mine.reduce((sum, entry) => sum + entry.amount, 0)),
    ...listed(mine, limit),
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
