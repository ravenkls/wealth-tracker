export type BalanceAsset = "cash" | "savings" | "investments" | "pensions";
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
  /** How much of this group debts take. */
  readonly owed: number;
}
const order: readonly BalanceAsset[] = ["cash", "savings", "investments", "pensions"];
// What debts are paid from, in the order they are drawn on. A pension cannot be spent on a debt.
const payable: readonly BalanceAsset[] = ["cash", "savings", "investments"];
const largestFirst = (a: BalanceRow, b: BalanceRow) => Math.abs(b.value) - Math.abs(a.value);

/**
 * What is held, by kind of account, and what is owed. Debts are paid from cash first, then from
 * cash savings, then from investments: each group's `owed` is the part of it they take, `covered`
 * is all they take and `shortfall` is any debt beyond the three.
 */
export function balanceComposition(rows: readonly BalanceRow[], includePensions: boolean) {
  const counted = rows.filter((row) => includePensions || row.asset !== "pensions");
  const positive = counted.filter((row) => row.value > 0);
  const held = positive.reduce((sum, row) => sum + row.value, 0);
  const debts = counted
    .filter((row) => row.value < 0)
    .sort(largestFirst)
    .map((row) => ({ ...row, value: -row.value }));
  const owed = debts.reduce((sum, row) => sum + row.value, 0);
  let unpaid = owed;
  const groups: BalanceGroup[] = order
    .map((asset) => {
      const members = positive.filter((row) => row.asset === asset).sort(largestFirst);
      const total = members.reduce((sum, row) => sum + row.value, 0);
      const taken = payable.includes(asset) ? Math.min(unpaid, total) : 0;
      unpaid -= taken;
      return { asset, rows: members, total, share: held > 0 ? total / held : 0, owed: taken };
    })
    .filter((group) => group.rows.length > 0);
  const cash = groups.find((group) => group.asset === "cash");
  return {
    groups,
    debts,
    held,
    owed,
    net: held - owed,
    cash: cash?.total ?? 0,
    covered: owed - unpaid,
    shortfall: unpaid,
    /** Everyday cash left once debts have taken their part of it. */
    cashAfterDebts: (cash?.total ?? 0) - (cash?.owed ?? 0),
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
