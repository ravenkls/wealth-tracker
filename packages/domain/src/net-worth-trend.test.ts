import { expect, it } from "vitest";
import { monthsAfter } from "./history";
import { month } from "./month";
import { pence } from "./money";
import { netWorthTrend } from "./net-worth-trend";

const series = (start: string, first: number, changes: readonly number[]) => {
  let total = first;
  return [
    { month: month(start), total: pence(first) },
    ...changes.map((change, index) => ({
      month: monthsAfter(month(start), index + 1),
      total: pence((total += change)),
    })),
  ];
};
// Pounds a month over 2026, after five earlier months.
const year = [1450, -620, 980, 1210, 2350, 760, -1180, 1040, 890, 1320, 640, 1240];
const recorded = series(
  "2025-07",
  7032000,
  [820, 1100, -340, 950, 1380, ...year].map((pounds) => pounds * 100),
);

it("draws a range from the slower to the better of the last twelve monthly changes", () => {
  const trend = netWorthTrend(recorded, 12)!;
  expect(trend.from).toEqual({ month: "2026-12", total: 8431000 });
  expect(trend.changes).toBe(12);
  expect([trend.slow, trend.middle, trend.fast]).toEqual([73000, 101000, 126000]);
  expect(trend.points).toHaveLength(12);
  expect(trend.points[0]).toEqual({
    month: "2027-01",
    low: 8504000,
    middle: 8532000,
    high: 8557000,
  });
  expect(trend.points.at(-1)).toEqual({
    month: "2027-12",
    low: 9307000,
    middle: 9643000,
    high: 9943000,
  });
});
it("is not moved by one unusual month", () => {
  const windfall = year.map((pounds) => (pounds === 2350 ? 50000 : pounds) * 100);
  const trend = netWorthTrend(series("2025-12", 7000000, windfall), 12)!;
  expect(trend.middle).toBe(101000);
});
it("names the next round figure and when each pace reaches it", () => {
  expect(netWorthTrend(recorded, 12)!.milestone).toEqual({
    amount: 9000000,
    earliest: "2027-05",
    latest: "2027-08",
  });
  const falling = netWorthTrend(series("2026-01", 5000000, Array(8).fill(-10000)), 6)!;
  expect(falling.milestone).toBeNull();
  const mixed = netWorthTrend(
    series("2026-01", 5000000, [-20000, -20000, -20000, 30000, 30000, 30000, 30000, 30000]),
    6,
  )!;
  expect(mixed.slow).toBeLessThan(0);
  expect(mixed.milestone).toMatchObject({ amount: 6000000, latest: null });
});
it("waits for six monthly changes and reaches no further ahead than the history behind it", () => {
  expect(netWorthTrend([], 12)).toBeNull();
  expect(netWorthTrend(series("2026-01", 100000, [1000, 1000, 1000, 1000, 1000]), 12)).toBeNull();
  const short = netWorthTrend(series("2026-01", 100000, Array(7).fill(1000)), 24)!;
  expect(short.reach).toBe(7);
  expect(short.points).toHaveLength(7);
});
it("spreads the change across a gap between records", () => {
  const gapped = [
    { month: month("2026-01"), total: pence(100000) },
    { month: month("2026-07"), total: pence(160000) },
  ];
  const trend = netWorthTrend(gapped, 3)!;
  expect([trend.slow, trend.middle, trend.fast]).toEqual([10000, 10000, 10000]);
  expect(trend.points.map((point) => point.middle)).toEqual([170000, 180000, 190000]);
});
