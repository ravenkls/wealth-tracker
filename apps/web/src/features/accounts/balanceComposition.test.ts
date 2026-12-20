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
    expect(result.cashAfterDebts).toBe(-30_000);
    expect(result.net).toBe(-30_000);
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

describe("committed spending", () => {
  it("comes off the cash that debts leave", () => {
    const result = balanceComposition(rows, true, 40_000);
    expect(result.cashAfterDebts).toBe(100_000);
    expect(result.committed).toBe(40_000);
    expect(result.committedCovered).toBe(40_000);
    expect(result.freeCash).toBe(60_000);
    // Net worth is untouched: a bill that has not left yet is not a debt.
    expect(result.net).toBe(1_800_000);
  });

  it("is only drawn as far as there is cash to meet it", () => {
    expect(balanceComposition(rows, true, 150_000)).toMatchObject({
      committedCovered: 100_000,
      freeCash: -50_000,
    });
    const overdrawn = balanceComposition(
      rows.map((row) => (row.id === "card" ? { ...row, value: -400_000 } : row)),
      true,
      40_000,
    );
    expect(overdrawn).toMatchObject({ covered: 300_000, committedCovered: 0, freeCash: -160_000 });
  });

  it("changes nothing when there is none", () => {
    expect(balanceComposition(rows, true)).toMatchObject({
      committed: 0,
      committedCovered: 0,
      freeCash: 100_000,
    });
  });

  it("leaves what is held once debts and committed spending are paid from cash", () => {
    const result = balanceComposition(rows, true, 40_000);
    // Everything but cash is untouched, and cash is down to what is free.
    expect(result.freeHeld).toBe(result.held - result.cash + 60_000);
    expect(result.netAfterCommitted).toBe(result.net - 40_000);
    expect(result.freeHeld).toBe(result.netAfterCommitted);
  });

  it("has no cash left to hold when more is owed and committed than there is", () => {
    const result = balanceComposition(rows, true, 150_000);
    expect(result.freeHeld).toBe(result.held - result.cash);
    // The shortfall still counts against what everything comes to.
    expect(result.netAfterCommitted).toBe(result.freeHeld - 50_000);
  });
});
