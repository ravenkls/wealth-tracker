import { expect, it } from "vitest";
import { Evidence, quotedFigures } from "./insights-figures";

it("finds the pound amounts and percentages a sentence states", () => {
  expect(
    quotedFigures("Up £1,234.50 (18%) to £12k, about 2.5 per cent of £3m, over 3 months in 2026."),
  ).toEqual([
    { text: "£1,234.50", kind: "money", value: 1234.5, step: 0.01 },
    { text: "£12k", kind: "money", value: 12000, step: 1000 },
    { text: "£3m", kind: "money", value: 3000000, step: 1000000 },
    { text: "18%", kind: "percent", value: 18, step: 1 },
    { text: "2.5 per cent", kind: "percent", value: 2.5, step: 0.1 },
  ]);
  expect(quotedFigures("Eating out rose 12 percentage points")).toEqual([]);
});

it("accepts a figure that a number shown to the model rounds or truncates to", () => {
  const evidence = new Evidence();
  evidence.add({
    rows: [
      ["Groceries", -123456, 0.1849],
      ["Rent", 95000, 31.2],
    ],
    nested: { n: 4 },
  });
  // Pence shown as pounds, rounded or cut short, with either sign.
  expect(evidence.unsupported("£1,235 on groceries, or £1,234.56 exactly, roughly £1.2k")).toEqual(
    [],
  );
  expect(evidence.unsupported("Rent is £950")).toEqual([]);
  // A share may have come back as a fraction or already as a percentage.
  expect(evidence.unsupported("18% of spending, and 31.2% of income")).toEqual([]);
  expect(evidence.unsupported("18.5% of spending")).toEqual([]);
});

it("names the figures nothing supports", () => {
  const evidence = new Evidence();
  evidence.add([[-123456, 0.1849]]);
  expect(evidence.unsupported("Groceries cost £1,300, up 25% and £1,234 the month before")).toEqual(
    ["£1,300", "25%"],
  );
  expect(evidence.unsupported("No figures here, just 3 months of data")).toEqual([]);
});
