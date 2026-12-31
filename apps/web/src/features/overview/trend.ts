import { formatGbp, formatMonth, netWorthTrend, pence, type Month } from "@wealth/domain";
import type { TimePoint } from "../../components/charts/chartData";

export const trendHorizons = [6, 12, 24] as const;
export type TrendHorizon = (typeof trendHorizons)[number];
const horizonLabels: Record<TrendHorizon, string> = { 6: "6 months", 12: "1 year", 24: "2 years" };
// A range is a rough thing: to the nearest hundred pounds, so it does not read as exact.
const rough = (value: number) => Math.round(value / 10000) * 10000;
const pounds = (value: number) => formatGbp(pence(value)).replace(/\.00$/, "");
// A monthly pace, to the nearest ten pounds.
const signed = (value: number) =>
  `${value < 0 ? "−" : "+"}${pounds(Math.round(Math.abs(value) / 1000) * 1000)}`;
const monthOnly = (value: Month) => formatMonth(value).split(" ")[0]!;

/**
 * The net worth chart's points carried on along the trend, and the words under it. `points` are
 * the recorded ones already on the chart; `totals` is every recorded month, whatever the range.
 */
export function trendView(
  points: readonly TimePoint[],
  totals: readonly { month: Month; total: number }[],
  horizon: TrendHorizon,
) {
  const all = totals.map((value) => ({ month: value.month, total: pence(value.total) }));
  const trend = netWorthTrend(all, horizon);
  if (!trend) return null;
  const ahead = new Map<string, Partial<TimePoint>>(
    trend.points.map((point) => [
      point.month,
      { trendLow: rough(point.low), trendHigh: rough(point.high), trendMiddle: point.middle },
    ]),
  );
  // The range leaves from the last recorded value.
  ahead.set(trend.from.month, {
    trendLow: trend.from.total,
    trendHigh: trend.from.total,
    trendMiddle: trend.from.total,
  });
  const onChart = new Set(points.map((point) => point.label));
  const end = trend.points.at(-1);
  const options = trendHorizons.filter((months) => months <= trend.reach || months === 6);
  const { milestone } = trend;
  return {
    points: [
      ...points.map((point) => ({ ...point, ...ahead.get(point.label) }) as TimePoint),
      ...trend.points
        .filter((point) => !onChart.has(point.month))
        .map(
          (point) =>
            ({
              label: point.month,
              detail: `${formatMonth(point.month)} · trend`,
              total: null,
              ...ahead.get(point.month),
            }) as TimePoint,
        ),
    ],
    marker: onChart.has(trend.from.month)
      ? { at: trend.from.month, text: "Trend from here" }
      : null,
    horizons: options.map((months) => ({ months, label: horizonLabels[months] })),
    heading: end
      ? `At the pace of the last ${trend.changes} months, by ${formatMonth(end.month)}`
      : null,
    range: end ? `${pounds(rough(end.low))} to ${pounds(rough(end.high))}` : null,
    milestone: !milestone
      ? null
      : !milestone.latest
        ? `${pounds(milestone.amount)} from ${formatMonth(milestone.earliest)} at the better pace; not at the slower one.`
        : milestone.earliest === milestone.latest
          ? `${pounds(milestone.amount)} around ${formatMonth(milestone.earliest)}.`
          : `${pounds(milestone.amount)} between ${
              milestone.earliest.slice(0, 4) === milestone.latest.slice(0, 4)
                ? monthOnly(milestone.earliest)
                : formatMonth(milestone.earliest)
            } and ${formatMonth(milestone.latest)}.`,
    explain: `The range runs from a stretch of your slower months (${signed(trend.slow)} a month) to a stretch of your better ones (${signed(trend.fast)} a month), taken from the last ${trend.changes} recorded months. It is a trend, not a prediction: no growth rate, pay rise or one-off is assumed.`,
  };
}
export type TrendView = NonNullable<ReturnType<typeof trendView>>;
