import { expect, it } from "vitest";
import { month, monthsAfter } from "@wealth/domain";
import { trendView } from "./trend";

const changes = [820, 1100, -340, 950, 1380, 1450, -620, 980, 1210, 2350, 760, -1180];
const later = [1040, 890, 1320, 640, 1240];
const totals = (() => {
  let total = 7032000;
  return [
    { month: month("2025-07"), total },
    ...[...changes, ...later].map((pounds, index) => ({
      month: monthsAfter(month("2025-07"), index + 1),
      total: (total += pounds * 100),
    })),
  ];
})();
const chart = totals
  .slice(-6)
  .map((value) => ({ label: value.month, detail: value.month, total: value.total }));

it("carries the chart on along the trend and says where it points", () => {
  const view = trendView(chart, totals, 12)!;
  expect(view.points).toHaveLength(18);
  expect(view.points[5]).toMatchObject({
    label: "2026-12",
    total: 8431000,
    trendLow: 8431000,
    trendHigh: 8431000,
  });
  expect(view.points.at(-1)).toMatchObject({
    label: "2027-12",
    detail: "December 2027 · trend",
    total: null,
    trendLow: 9310000,
    trendHigh: 9940000,
  });
  expect(view.marker).toEqual({ at: "2026-12", text: "Trend from here" });
  expect(view.heading).toBe("At the pace of the last 12 months, by December 2027");
  expect(view.range).toBe("£93,100 to £99,400");
  expect(view.milestone).toBe("£90,000 between May and August 2027.");
  expect(view.explain).toContain("(+£730 a month)");
  expect(view.horizons.map((option) => option.label)).toEqual(["6 months", "1 year"]);
});
it("fills a current month that has no record yet, and has nothing to say on too little history", () => {
  const unrecorded = [...chart, { label: "2027-01", detail: "January 2027", total: null }];
  const view = trendView(unrecorded, totals, 6)!;
  expect(view.points).toHaveLength(12);
  expect(view.points[6]).toMatchObject({ label: "2027-01", total: null, trendLow: 8500000 });
  expect(trendView(chart.slice(0, 3), totals.slice(0, 4), 6)).toBeNull();
});
