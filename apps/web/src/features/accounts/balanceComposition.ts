export type BalanceAsset = "cash" | "investments" | "pensions";
export interface BalanceRow {
  readonly id: string;
  readonly name: string;
  /** Pence. Negative for money owed. */
  readonly value: number;
  readonly asset: BalanceAsset;
}
export interface BalanceGroup {
  readonly asset: BalanceAsset;
  readonly rows: readonly BalanceRow[];
  readonly total: number;
  /** This group's part of everything held, from 0 to 1. */
  readonly share: number;
}
const order: readonly BalanceAsset[] = ["cash", "investments", "pensions"];
const largestFirst = (a: BalanceRow, b: BalanceRow) => Math.abs(b.value) - Math.abs(a.value);

/**
 * What is held, by kind of account, and what is owed. Debts are paid from cash, so they are
 * measured against it: `covered` is the part of cash already spoken for and `shortfall` is any
 * debt beyond the cash there is. `committed` is spending still to leave, in pence, which comes
 * off the cash that debts leave: `committedCovered` is the part of it that cash can meet.
 * `freeHeld` is what is held once both have been paid from cash, and `netAfterCommitted` the
 * same after any debt that cash could not meet.
 */
export function balanceComposition(
  rows: readonly BalanceRow[],
  includePensions: boolean,
  committed = 0,
) {
  const counted = rows.filter((row) => includePensions || row.asset !== "pensions");
  const positive = counted.filter((row) => row.value > 0);
  const held = positive.reduce((sum, row) => sum + row.value, 0);
  const groups: BalanceGroup[] = order
    .map((asset) => {
      const members = positive.filter((row) => row.asset === asset).sort(largestFirst);
      const total = members.reduce((sum, row) => sum + row.value, 0);
      return { asset, rows: members, total, share: held > 0 ? total / held : 0 };
    })
    .filter((group) => group.rows.length > 0);
  const debts = counted
    .filter((row) => row.value < 0)
    .sort(largestFirst)
    .map((row) => ({ ...row, value: -row.value }));
  const owed = debts.reduce((sum, row) => sum + row.value, 0);
  const cash = groups.find((group) => group.asset === "cash")?.total ?? 0;
  const covered = Math.min(owed, cash);
  return {
    groups,
    debts,
    held,
    owed,
    net: held - owed,
    cash,
    covered,
    shortfall: owed - covered,
    cashAfterDebts: cash - owed,
    committed,
    committedCovered: Math.min(committed, Math.max(cash - owed, 0)),
    freeCash: cash - owed - committed,
    freeHeld: held - cash + Math.max(cash - owed - committed, 0),
    netAfterCommitted: held - owed - committed,
    /** Pension balances left out because pensions are excluded app-wide. */
    hiddenPensions: includePensions
      ? 0
      : rows.reduce((sum, row) => sum + (row.asset === "pensions" ? row.value : 0), 0),
    /** Accounts with nothing in them, which have no room on the bar. */
    empty: counted.filter((row) => row.value === 0).length,
  };
}
export type BalanceComposition = ReturnType<typeof balanceComposition>;

/** The first `limit` rows, with any others folded into one closing row so a list stays short. */
export function foldRows<
  T extends { readonly id: string; readonly name: string; readonly value: number },
>(rows: readonly T[], limit: number) {
  if (rows.length <= limit) return { shown: rows, folded: [] as readonly T[] };
  return { shown: rows.slice(0, limit - 1), folded: rows.slice(limit - 1) };
}
