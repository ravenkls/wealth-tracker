import { monthDistance, monthsAfter, type MonthlyValue } from "./history";
import type { Month } from "./month";
import { pence, type Pence } from "./money";

// The trend is read from the last year of month-to-month changes, and needs half a year of them.
const WINDOW = 12;
const FEWEST = 6;
// A milestone further off than this says nothing useful.
const FURTHEST = 120;

export interface NetWorthTrend {
  // The latest recorded month, where the range starts.
  from: MonthlyValue;
  // How many monthly changes it was read from.
  changes: number;
  // Pence a month: the lower quartile, the median and the upper quartile of those changes.
  slow: number;
  middle: number;
  fast: number;
  // The furthest ahead it can be drawn: no further than the history behind it.
  reach: number;
  points: { month: Month; low: Pence; middle: Pence; high: Pence }[];
  // The next round figure, and the months the better and the slower pace reach it. A pace
  // that never gets there has no month.
  milestone: { amount: Pence; earliest: Month; latest: Month | null } | null;
}

function quantile(sorted: readonly number[], share: number) {
  const index = (sorted.length - 1) * share;
  const below = Math.floor(index);
  const above = Math.min(below + 1, sorted.length - 1);
  return sorted[below]! + (sorted[above]! - sorted[below]!) * (index - below);
}

/**
 * Where recorded net worth points if the months ahead go like the recent ones: a range from a
 * run of the slower months to a run of the better ones. No growth rate or income is assumed,
 * and the median keeps one unusual month from moving the middle. Null until six monthly
 * changes are recorded.
 */
export function netWorthTrend(
  values: readonly MonthlyValue[],
  horizon: number,
): NetWorthTrend | null {
  const sorted = [...values].sort((a, b) => a.month.localeCompare(b.month));
  const from = sorted.at(-1);
  if (!from) return null;
  // A gap between records counts as that many months of the same change.
  const monthly: number[] = [];
  for (let index = 1; index < sorted.length; index++) {
    const gap = monthDistance(sorted[index - 1]!.month, sorted[index]!.month);
    const change = (sorted[index]!.total - sorted[index - 1]!.total) / gap;
    for (let step = 0; step < gap; step++) monthly.push(change);
  }
  const recent = monthly.slice(-WINDOW).sort((a, b) => a - b);
  if (recent.length < FEWEST) return null;
  const slow = quantile(recent, 0.25);
  const middle = quantile(recent, 0.5);
  const fast = quantile(recent, 0.75);
  const reach = monthly.length;
  const ahead = Math.max(0, Math.min(Math.floor(horizon), reach));
  const at = (pace: number, months: number) => pence(Math.round(from.total + pace * months));
  const points = Array.from({ length: ahead }, (_, index) => ({
    month: monthsAfter(from.month, index + 1),
    low: at(slow, index + 1),
    middle: at(middle, index + 1),
    high: at(fast, index + 1),
  }));
  return {
    from,
    changes: recent.length,
    slow,
    middle,
    fast,
    reach,
    points,
    milestone: milestone(from, slow, fast),
  };
}

function milestone(from: MonthlyValue, slow: number, fast: number) {
  // Under £1,000 there is no round figure worth naming.
  if (from.total < 100000 || fast <= 0) return null;
  const step = 10 ** Math.floor(Math.log10(from.total));
  const amount = (Math.floor(from.total / step) + 1) * step;
  const months = (pace: number) => Math.ceil((amount - from.total) / pace);
  if (months(fast) > FURTHEST) return null;
  return {
    amount: pence(amount),
    earliest: monthsAfter(from.month, months(fast)),
    latest: slow > 0 && months(slow) <= FURTHEST ? monthsAfter(from.month, months(slow)) : null,
  };
}
