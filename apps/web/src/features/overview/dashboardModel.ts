import { accountAsset, pence } from "@wealth/domain";
import type { ManualAccountKind, Month, Pence, Snapshot } from "@wealth/domain";
import { merchantKey, shiftMonth } from "../analysis/ledgerModel";
import type { Analysis, LedgerEntry, unusualTransactions } from "../analysis/ledgerModel";
import type { RecurringPayment } from "../analysis/recurring";
import { selectedNetWorth } from "./assetSelection";
import type { AssetKind } from "./assetSelection";

const DAY = 86400000;
const addDays = (date: string, days: number) =>
  new Date(Date.parse(`${date}T00:00:00Z`) + days * DAY).toISOString().slice(0, 10);

export interface Mover {
  id: string;
  name: string;
  kind: ManualAccountKind;
  value: Pence;
  change: Pence;
  // Recorded for the first time, or missing from the latest snapshot.
  note: "new" | "gone" | null;
}
// Every account whose recorded balance changed between two snapshots, biggest movement first.
export function accountMovers(
  latest: Snapshot,
  previous: Snapshot | undefined,
  assets: readonly AssetKind[],
) {
  if (!previous || latest.source === "historical" || previous.source === "historical")
    return { movers: [] as Mover[], unchanged: 0 };
  const rows = (snapshot: Snapshot) => [
    ...snapshot.balances.map((row) => ({
      id: row.accountId,
      name: row.name,
      kind: row.kind,
      value: row.balance,
    })),
    ...snapshot.investments.map((row) => ({
      id: row.connectionId,
      name: row.name,
      kind: "investment" as const,
      value: row.total,
    })),
  ];
  const before = new Map(rows(previous).map((row) => [row.id, row]));
  const now = rows(latest);
  const seen = new Set(now.map((row) => row.id));
  const all: Mover[] = [
    ...now.map((row) => {
      const prior = before.get(row.id);
      return {
        ...row,
        change: pence(row.value - (prior?.value ?? 0)),
        note: prior ? null : ("new" as const),
      };
    }),
    ...[...before.values()]
      .filter((row) => !seen.has(row.id))
      .map((row) => ({
        ...row,
        value: pence(0),
        change: pence(-row.value),
        note: "gone" as const,
      })),
  ].filter((row) => assets.includes(accountAsset(row.kind)));
  const movers = all
    .filter((row) => row.change !== 0)
    .sort((a, b) => Math.abs(b.change) - Math.abs(a.change));
  return { movers, unchanged: all.length - movers.length };
}

// Everything held as investments: positions in connected accounts with how each unit price has
// moved, cash waiting in those accounts, and investment accounts recorded as a single balance.
export function holdings(latest: Snapshot, previous: Snapshot | undefined) {
  const positions = (snapshot: Snapshot | undefined) => {
    const merged = new Map<string, { name: string; quantity: number; value: number }>();
    for (const account of snapshot?.investments ?? [])
      for (const position of account.positions) {
        const held = merged.get(position.ticker) ?? { name: position.name, quantity: 0, value: 0 };
        held.quantity += position.quantity;
        held.value += position.value;
        merged.set(position.ticker, held);
      }
    return merged;
  };
  const before = positions(previous);
  const priced = [...positions(latest)].map(([ticker, position]) => {
    const prior = before.get(ticker);
    const comparable = !!prior && prior.quantity > 0 && prior.value > 0 && position.quantity > 0;
    return {
      ticker,
      name: position.name,
      kind: "position" as const,
      value: position.value,
      priceChange: comparable
        ? position.value / position.quantity / (prior.value / prior.quantity) - 1
        : null,
      priorValue: comparable ? prior.value : 0,
    };
  });
  // A balance typed in by hand has no units, so a change in it can't be told apart from a deposit.
  const unpriced = (ticker: string, name: string, kind: "cash" | "account", value: number) => ({
    ticker,
    name,
    kind,
    value,
    priceChange: null,
    priorValue: 0,
  });
  const cash = latest.investments.reduce((sum, account) => sum + account.cash, 0);
  const all = [
    ...priced,
    unpriced("cash", "Uninvested cash", "cash", cash),
    ...latest.balances
      .filter((balance) => balance.kind === "investment")
      .map((balance) =>
        unpriced(`account:${balance.accountId}`, balance.name, "account", balance.balance),
      ),
  ].filter((row) => row.value > 0);
  const total = all.reduce((sum, row) => sum + row.value, 0);
  const rows = all
    .map((row) => ({ ...row, share: total > 0 ? row.value / total : 0 }))
    .sort((a, b) => b.value - a.value);
  // Weighted by what was held last time, so buying or selling since doesn't count as a price move.
  const weight = rows.reduce((sum, row) => sum + row.priorValue, 0);
  return {
    rows,
    total,
    priceMove: weight
      ? rows.reduce((sum, row) => sum + row.priorValue * (row.priceChange ?? 0), 0) / weight
      : null,
    // Named so the widget can say which part of the total has no price movement.
    unpriced: rows.filter((row) => row.kind === "account").map((row) => row.name),
  };
}
export type Holdings = ReturnType<typeof holdings>;

// Regular payments expected within `days` of `asOf`, soonest first. Overdue ones lead.
export function upcomingPayments(
  recurring: readonly RecurringPayment[],
  asOf: string,
  days: number,
) {
  const until = addDays(asOf, days);
  const rows = recurring
    .filter((payment) => payment.status !== "lapsed" && payment.next <= until)
    .sort((a, b) => a.next.localeCompare(b.next));
  const total = (direction: RecurringPayment["direction"]) =>
    rows
      .filter((payment) => payment.direction === direction)
      .reduce((sum, payment) => sum + payment.amount, 0);
  return { rows, until, moneyOut: total("out"), moneyIn: total("in") };
}

// What the regular outgoings that are still running add up to.
export function regularOutgoings(recurring: readonly RecurringPayment[], asOf: string) {
  const active = recurring.filter(
    (payment) => payment.direction === "out" && payment.status !== "lapsed",
  );
  const recent = addDays(asOf, -45);
  return {
    count: active.length,
    monthly: active.reduce((sum, payment) => sum + payment.monthly, 0),
    priceRises: active.filter(
      (payment) =>
        payment.priceChange &&
        payment.priceChange.to > payment.priceChange.from &&
        payment.last >= recent,
    ).length,
  };
}

export interface LargePayment {
  entry: LedgerEntry;
  // The usual size of a payment in this category, when this one stands out against it.
  typical: number | null;
}
export function largestPayments(
  analysis: Analysis,
  unusual: ReturnType<typeof unusualTransactions>,
  recurring: readonly RecurringPayment[],
  limit: number,
): LargePayment[] {
  // Rent dwarfs the other bills every month; a payment that always lands isn't out of character.
  const regular = new Set(
    recurring
      .filter((payment) => payment.direction === "out")
      .flatMap((payment) =>
        payment.occurrences.map((item) => `${merchantKey(payment.merchant)}@${item.date}`),
      ),
  );
  const typical = new Map(
    unusual
      .filter((item) => !regular.has(`${merchantKey(item.entry.merchant)}@${item.entry.date}`))
      .map((item) => [item.entry.key, item.typical]),
  );
  return analysis.monthEntries
    .filter((entry) => entry.amount < 0)
    .sort((a, b) => a.amount - b.amount)
    .slice(0, limit)
    .map((entry) => ({ entry, typical: typical.get(entry.key) ?? null }));
}

// How the selected net worth has been trending across recorded months.
export function netWorthStory(snapshots: readonly Snapshot[], assets: readonly AssetKind[]) {
  const totals = snapshots.map((snapshot) => ({
    month: snapshot.month,
    total: selectedNetWorth(snapshot, assets),
  }));
  const latest = totals.at(-1);
  if (!latest) return null;
  let streak = 0;
  let direction = 0;
  for (let index = totals.length - 1; index > 0; index--) {
    const step = Math.sign(totals[index]!.total - totals[index - 1]!.total);
    if (!step || (direction && step !== direction)) break;
    direction = step;
    streak++;
  }
  const earlier = totals.slice(0, -1);
  const peak = earlier.reduce<(typeof totals)[number] | null>(
    (best, point) => (!best || point.total > best.total ? point : best),
    null,
  );
  const yearAgo =
    totals.find((point) => point.month === (shiftMonth(latest.month, -12) as Month)) ?? null;
  return {
    latest,
    readings: totals.length,
    streak,
    direction,
    // The reading the current run started from.
    streakFrom: streak ? totals[totals.length - 1 - streak]! : null,
    peak,
    isHigh: earlier.length >= 2 && !!peak && latest.total > peak.total,
    yearAgo,
  };
}
export type NetWorthStory = NonNullable<ReturnType<typeof netWorthStory>>;

// Money owed across debt accounts in a snapshot, as a positive amount.
export function debtOwed(snapshot: Snapshot | undefined) {
  const debts = snapshot?.balances.filter((row) => row.kind === "debt" && row.balance < 0) ?? [];
  return {
    accounts: debts.length,
    owed: debts.reduce((sum, row) => sum - row.balance, 0),
  };
}
