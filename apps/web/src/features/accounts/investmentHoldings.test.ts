import { expect, it } from "vitest";
import { pence } from "@wealth/domain";
import { holdingLots, holdingsView, typeColors, typedHoldings } from "./investmentHoldings";

const broker = (
  id: string,
  cash: number,
  total: number,
  positions: [ticker: string, name: string, value: number][],
) => ({
  id,
  name: id.toUpperCase(),
  valuation: {
    connectionId: id,
    name: "Broker",
    accountType: "isa" as const,
    cash: pence(cash),
    total: pence(total),
    fetchedAt: "2026-12-13T00:00:00Z",
    positions: positions.map(([ticker, name, value]) => ({
      ticker,
      name,
      quantity: 1,
      value: pence(value),
    })),
  },
});
const lots = holdingLots(
  [
    broker("isa", 100, 1500, [
      ["AAA", "World shares", 1000],
      ["GLD", "Physical Gold", 400],
    ]),
    broker("invest", 50, 550, [
      ["AAA", "World shares", 200],
      ["BND", "Global Aggregate Bond", 300],
    ]),
  ],
  [
    { id: "c1", name: "Coinbase", value: 700 },
    { id: "empty", name: "Empty", value: 0 },
  ],
  {},
);
const pairs = (rows: readonly { id: string; value: number }[]) =>
  rows.map((row) => [row.id, row.value]);

it("adds the same holding across accounts and keeps every total", () => {
  const view = holdingsView(lots, "holding");
  expect(pairs(view.rows)).toEqual([
    ["AAA", 1200],
    ["account:c1", 700],
    ["GLD", 400],
    ["BND", 300],
    ["broker-cash", 150],
  ]);
  expect(view.grand).toBe(1500 + 550 + 700);
  expect(view.total).toBe(view.grand);
  expect(view.holdings).toBe(5);
  expect(view.rows[0]).toMatchObject({
    detail: "Shares & funds · 2 accounts",
    color: typeColors.shares,
    group: false,
  });
  expect(view.rows[1]).toMatchObject({ name: "Coinbase", detail: "Crypto" });
  expect(view.rows[2]).toMatchObject({
    detail: "Commodities · ISA",
    color: typeColors.commodities,
  });
});
it("groups by a type guessed from each name and opens one type", () => {
  const types = holdingsView(lots, "type");
  expect(types.noun).toBe("type");
  expect(types.rows.map((row) => [row.id, row.value, row.detail])).toEqual([
    ["shares", 1200, "1 holding"],
    ["crypto", 700, "1 holding"],
    ["commodities", 400, "1 holding"],
    ["bonds", 300, "1 holding"],
    ["cash", 150, "1 holding"],
  ]);
  expect(types.rows.every((row) => row.group)).toBe(true);
  const shares = holdingsView(lots, "type", "shares");
  expect(shares.focus).toEqual({ id: "shares", name: "Shares & funds", short: "Shares & funds" });
  expect(shares.total).toBe(1200);
  expect(shares.grand).toBe(2750);
  expect(shares.rows).toEqual([expect.objectContaining({ id: "AAA", detail: "2 accounts" })]);
});
it("groups by account and opens one, keeping its own share of a holding", () => {
  const accounts = holdingsView(lots, "account");
  expect(accounts.rows.map((row) => [row.name, row.value, row.detail])).toEqual([
    ["Trading 212 · ISA", 1500, "3 holdings"],
    ["Coinbase", 700, "1 holding"],
    ["Trading 212 · INVEST", 550, "3 holdings"],
  ]);
  expect(new Set(accounts.rows.map((row) => row.color)).size).toBe(3);
  expect(holdingsView(lots, "type", "crypto").rows[0]).toMatchObject({ detail: "One balance" });
  const invest = holdingsView(lots, "account", "invest");
  expect(invest.focus).toMatchObject({
    name: "Trading 212 · INVEST",
    short: "INVEST",
    valuedAt: "2026-12-13T00:00:00Z",
  });
  expect(invest.rows.map((row) => [row.id, row.value, row.detail])).toEqual([
    ["BND", 300, "Bonds"],
    ["AAA", 200, "Shares & funds"],
    ["broker-cash", 50, "Cash"],
  ]);
});
it("falls back to every group when the open one is gone", () => {
  const view = holdingsView(lots, "type", "property");
  expect(view.focus).toBeNull();
  expect(view.rows).toHaveLength(5);
});
it("uses a chosen type in place of the guess", () => {
  const chosen = holdingLots(
    [broker("isa", 0, 1000, [["AAA", "World shares", 1000]])],
    [{ id: "c1", name: "Coinbase", value: 700 }],
    { AAA: "bonds", "account:c1": "other" },
  );
  expect(pairs(holdingsView(chosen, "type").rows)).toEqual([
    ["bonds", 1000],
    ["other", 700],
  ]);
});
it("keeps a broker total that its positions do not add up to", () => {
  const view = holdingsView(
    holdingLots([broker("isa", 0, 1000, [["AAA", "World shares", 900]])], [], {}),
    "holding",
  );
  expect(view.rows.at(-1)).toMatchObject({ id: "difference", value: 100, detail: "Other · ISA" });
});
it("lists what can be given a type, once each, with its guess", () => {
  expect(typedHoldings(lots)).toEqual([
    {
      key: "AAA",
      name: "World shares",
      value: 1200,
      guess: "shares",
      held: "Trading 212 · ISA, Trading 212 · INVEST",
    },
    {
      key: "account:c1",
      name: "Coinbase",
      value: 700,
      guess: "crypto",
      held: "Recorded as one balance",
    },
    {
      key: "GLD",
      name: "Physical Gold",
      value: 400,
      guess: "commodities",
      held: "Trading 212 · ISA",
    },
    {
      key: "BND",
      name: "Global Aggregate Bond",
      value: 300,
      guess: "bonds",
      held: "Trading 212 · INVEST",
    },
  ]);
});
