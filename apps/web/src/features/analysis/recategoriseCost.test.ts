import { expect, it } from "vitest";
import { recategoriseCostLines, type RecategoriseEstimate } from "./recategoriseCost";

const estimate = (extra: Partial<RecategoriseEstimate> = {}): RecategoriseEstimate => ({
  model: "gemini-3.8-flash",
  configured: true,
  transactions: 1840,
  remembered: 212,
  kept: 31,
  more: false,
  cost: { low: 0.412, high: 0.958 },
  ...extra,
});

it("says what would be sent, what it costs and what is left alone", () => {
  expect(recategoriseCostLines(estimate())).toEqual([
    "1,840 transactions would be sent to Gemini (gemini-3.8-flash). That should cost roughly $0.41 to $0.96.",
    "212 transactions would follow choices you have already made for the same merchant, and cost nothing.",
    "31 transactions categorised by hand would stay as they are.",
  ]);
});

it("rounds small and equal costs to something readable", () => {
  expect(recategoriseCostLines(estimate({ cost: { low: 0.001, high: 0.004 } }))[0]).toContain(
    "less than $0.01",
  );
  expect(recategoriseCostLines(estimate({ cost: { low: 0.118, high: 0.121 } }))[0]).toContain(
    "about $0.12",
  );
  expect(recategoriseCostLines(estimate({ cost: { low: 0.002, high: 0.03 } }))[0]).toContain(
    "roughly $0.01 to $0.03",
  );
});

it("admits what it does not know", () => {
  expect(recategoriseCostLines(estimate({ cost: null, model: "gemini-9" }))[0]).toBe(
    "1,840 transactions would be sent to Gemini (gemini-9). The price of gemini-9 is not known here, so there is no estimate.",
  );
  expect(recategoriseCostLines(estimate({ more: true, transactions: 6000 }))).toEqual(
    expect.arrayContaining([
      expect.stringContaining("6,000+ transactions would be sent"),
      "Your history goes back further than was counted, so the real figures are higher.",
    ]),
  );
  expect(
    recategoriseCostLines(estimate({ transactions: 0, remembered: 1, kept: 0, cost: null })),
  ).toEqual([
    "Nothing would be sent to Gemini.",
    "1 transaction would follow choices you have already made for the same merchant, and cost nothing.",
  ]);
  expect(recategoriseCostLines(estimate({ configured: false }))).toEqual([
    "Automatic categorisation is unavailable, so nothing is sent.",
  ]);
});
