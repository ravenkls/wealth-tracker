import { describe, expect, it } from "vitest";
import { balanceComposition, foldRows } from "./balanceComposition";
import type { BalanceRow } from "./balanceComposition";

const rows: BalanceRow[] = [
  { id: "pension", name: "Pension", value: 1_600_000, asset: "pensions" },
  { id: "pot", name: "Pot", value: 50_000, asset: "cash" },
  { id: "isa", name: "Cash ISA", value: 250_000, asset: "cash" },
  { id: "shares", name: "Shares", value: 100_000, asset: "investments" },
  { id: "card", name: "Card", value: -180_000, asset: "cash" },
  { id: "overdraft", name: "Current", value: -20_000, asset: "cash" },
  { id: "spare", name: "Spare pot", value: 0, asset: "cash" },
];

describe("balanceComposition", () => {
  it("groups what is held, largest first, and measures debts against cash", () => {
    const result = balanceComposition(rows, true);
    expect(result.groups.map((group) => [group.asset, group.total])).toEqual([
      ["cash", 300_000],
      ["investments", 100_000],
      ["pensions", 1_600_000],
    ]);
    expect(result.groups[0]!.rows.map((row) => row.id)).toEqual(["isa", "pot"]);
    expect(result.held).toBe(2_000_000);
    expect(result.groups[2]!.share).toBe(0.8);
    expect(result.debts.map((row) => [row.id, row.value])).toEqual([
      ["card", 180_000],
      ["overdraft", 20_000],
    ]);
    expect(result.owed).toBe(200_000);
    expect(result.net).toBe(1_800_000);
    expect(result.covered).toBe(200_000);
    expect(result.shortfall).toBe(0);
    expect(result.cashAfterDebts).toBe(100_000);
    expect(result.empty).toBe(1);
    expect(result.hiddenPensions).toBe(0);
  });

  it("leaves pensions out of every figure when they are excluded", () => {
    const result = balanceComposition(rows, false);
    expect(result.groups.map((group) => group.asset)).toEqual(["cash", "investments"]);
    expect(result.held).toBe(400_000);
    expect(result.net).toBe(200_000);
    expect(result.groups[0]!.share).toBe(0.75);
    expect(result.hiddenPensions).toBe(1_600_000);
  });

  it("reports the debt that cash cannot cover", () => {
    const result = balanceComposition(
      [
        { id: "cash", name: "Cash", value: 50_000, asset: "cash" },
        { id: "card", name: "Card", value: -80_000, asset: "cash" },
      ],
      true,
    );
    expect(result.covered).toBe(50_000);
    expect(result.shortfall).toBe(30_000);
    expect(result.cashAfterDebts).toBe(0);
    expect(result.net).toBe(-30_000);
  });

  const spread = (owed: number): BalanceRow[] => [
    { id: "pension", name: "Pension", value: 900_000, asset: "pensions" },
    { id: "shares", name: "Shares", value: 400_000, asset: "investments" },
    { id: "saver", name: "Saver", value: 200_000, asset: "savings" },
    { id: "current", name: "Current", value: 100_000, asset: "cash" },
    { id: "card", name: "Card", value: -owed, asset: "cash" },
  ];
  const taken = (owed: number) => {
    const result = balanceComposition(spread(owed), true);
    return [...result.groups.map((group) => group.owed), result.shortfall];
  };

  it("keeps cash savings apart from cash, between it and investments", () => {
    const result = balanceComposition(spread(0), true);
    expect(result.groups.map((group) => [group.asset, group.total])).toEqual([
      ["cash", 100_000],
      ["savings", 200_000],
      ["investments", 400_000],
      ["pensions", 900_000],
    ]);
    expect(result.cash).toBe(100_000);
  });

  it("takes debts from cash, then cash savings, then investments, and never pensions", () => {
    expect(taken(60_000)).toEqual([60_000, 0, 0, 0, 0]);
    expect(taken(100_000)).toEqual([100_000, 0, 0, 0, 0]);
    expect(taken(250_000)).toEqual([100_000, 150_000, 0, 0, 0]);
    expect(taken(500_000)).toEqual([100_000, 200_000, 200_000, 0, 0]);
    expect(taken(800_000)).toEqual([100_000, 200_000, 400_000, 0, 100_000]);
    const result = balanceComposition(spread(250_000), true);
    expect(result.covered).toBe(250_000);
    expect(result.cashAfterDebts).toBe(0);
    expect(result.net).toBe(1_350_000);
  });

  it("starts on cash savings when there is no everyday cash", () => {
    const result = balanceComposition(
      spread(50_000).filter((row) => row.id !== "current"),
      true,
    );
    expect(result.groups.map((group) => [group.asset, group.owed])).toEqual([
      ["savings", 50_000],
      ["investments", 0],
      ["pensions", 0],
    ]);
  });

  it("has nothing to draw when no account holds anything", () => {
    const result = balanceComposition([{ id: "a", name: "A", value: 0, asset: "cash" }], true);
    expect(result.groups).toEqual([]);
    expect(result.held).toBe(0);
  });
});

describe("foldRows", () => {
  const many = [5, 4, 3, 2, 1].map((value) => ({ id: String(value), name: String(value), value }));
  it("keeps a short list whole", () => {
    expect(foldRows(many, 5)).toEqual({ shown: many, folded: [] });
  });
  it("folds the tail into the last place of a long list", () => {
    const { shown, folded } = foldRows(many, 3);
    expect(shown.map((row) => row.value)).toEqual([5, 4]);
    expect(folded.map((row) => row.value)).toEqual([3, 2, 1]);
  });
});
