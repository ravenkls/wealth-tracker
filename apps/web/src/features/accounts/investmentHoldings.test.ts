import { expect, it } from "vitest";
import { pence } from "@wealth/domain";
import { investmentHoldings } from "./investmentHoldings";

const broker = (cash: number, total: number, positions: [string, number][]) => ({
  valuation: {
    connectionId: "c",
    name: "Broker",
    accountType: "isa" as const,
    cash: pence(cash),
    total: pence(total),
    fetchedAt: "2026-12-13T00:00:00Z",
    positions: positions.map(([ticker, value]) => ({
      ticker,
      name: ticker + " fund",
      quantity: 1,
      value: pence(value),
    })),
  },
});
it("covers broker positions, waiting cash and investment accounts kept as one balance", () => {
  const rows = investmentHoldings(
    [
      broker(100, 1100, [["AAA", 1000]]),
      broker(50, 550, [
        ["AAA", 200],
        ["BBB", 300],
      ]),
    ],
    [
      { id: "coinbase", name: "Coinbase", value: 700 },
      { id: "empty", name: "Empty", value: 0 },
    ],
  );
  expect(rows.map((row) => [row.id, row.value])).toEqual([
    ["AAA", 1200],
    ["account:coinbase", 700],
    ["BBB", 300],
    ["broker-cash", 150],
  ]);
  expect(new Set(rows.map((row) => row.color)).size).toBe(rows.length);
  expect(rows.reduce((sum, row) => sum + row.value, 0)).toBe(1100 + 550 + 700);
});
it("keeps a broker total that its positions do not add up to", () => {
  const rows = investmentHoldings([broker(0, 1000, [["AAA", 900]])]);
  expect(rows.at(-1)).toMatchObject({ id: "difference", value: 100 });
});
it("shows investment accounts alone when no broker is connected", () => {
  expect(investmentHoldings([], [{ id: "a", name: "Coinbase", value: 500 }])).toEqual([
    expect.objectContaining({ id: "account:a", name: "Coinbase", value: 500 }),
  ]);
});
