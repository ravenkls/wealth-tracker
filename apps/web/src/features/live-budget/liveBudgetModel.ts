import {
  budgetPosition,
  canonicalCategory,
  formatGbp,
  liveBudgetAt,
  pence,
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
        ...(all.period === "week" ? { month: all.month } : {}),
      } satisfies BudgetMove,
    }));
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
// Two ways to get a weekly envelope's month back on pace: spend less on it this week, by a
// share of the gap for each week left or by all of it, or have another envelope pay this
// week's share. Offered while it is not over this week and nothing is held back: an overspend
// this week is covered first, for exactly what it is over by.
export function catchUp(all: CategoryBudgets, row: CategoryBudget) {
  if (all.period !== "week" || row.behaviour !== "reset") return null;
  if (!row.monthly.offPace || row.held > 0 || row.periodSpent > row.allowance) return null;
  const thisMonth = monthName(all.month);
  const gap = Math.max(0, row.monthly.ahead);
  const room = row.allowance - row.periodSpent;
  // One week's share of the gap. Another envelope is never asked for more than this at once,
  // so covering a month cannot empty it for a gap that has weeks left to close.
  const part = Math.ceil(gap / all.weeksLeft);
  const gentle = Math.min(room, part);
  const whole = Math.min(room, gap);
  const hold = (amount: number, note: string) => ({
    label: `Hold back ${exact(amount)}`,
    note,
    hold: { period: all.span.key, category: row.name, amount: pence(amount) } satisfies BudgetHold,
  });
  return {
    title: `Get ${thisMonth} back on pace`,
    intro: "Either way only this week’s envelopes change, and you can undo it.",
    coverTitle:
      part < gap
        ? `Or cover this week’s ${exact(part)} from another envelope`
        : "Or cover it from another envelope",
    holdTitle: `Spend less on ${row.name} this week`,
    holds: [
      ...(gentle > 0 && gentle < whole
        ? [hold(gentle, `Spread over the ${all.weeksLeft} weeks left in ${thisMonth}`)]
        : []),
      ...(whole > 0
        ? [hold(whole, whole < gap ? "Everything left this week" : "All of it this week")]
        : []),
    ],
    lenders: everyday(all)
      .map((other) => ({ row: other, spare: other.allowance - other.periodSpent }))
      // An envelope that is itself ahead for the month has nothing to lend.
      .filter(
        (other) => other.row.name !== row.name && other.spare > 0 && !other.row.monthly.offPace,
      )
      .sort((a, b) => b.spare - a.spare)
      .slice(0, 3)
      .map((other) => {
        const amount = Math.min(part, other.spare);
        return {
          name: other.row.name,
          categoryIds: other.row.categoryIds,
          take: exact(amount),
          note: `of ${exact(other.spare)} spare`,
          label: `Cover ${exact(amount)} from ${other.row.name}`,
          move: {
            period: all.span.key,
            from: other.row.name,
            to: row.name,
            amount: pence(amount),
            // It pays for the month. None of it is fresh spending room this week.
            received: pence(0),
            month: all.month,
          } satisfies BudgetMove,
        };
      }),
  };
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
        ? `${exact(move.amount)} covered by ${canonicalCategory(move.from, names)} this ${all.period}.`
        : `${exact(move.amount)} set aside this ${all.period} to cover ${canonicalCategory(move.to, names)}.`,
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
