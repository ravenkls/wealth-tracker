import type { PublicConnection } from "@wealth/domain";
import { distinctCategoryColors, otherColor } from "../../components/charts/chartData";
import type { AmountPoint } from "../../components/charts/chartData";

// Coloured with the holdings, so waiting cash never shares a colour with one of them.
const cashKey = "uninvested cash";
type Valued = Pick<PublicConnection, "valuation">;
export interface InvestmentBalance {
  readonly id: string;
  readonly name: string;
  readonly value: number;
}
/**
 * How investments are split: positions in the given broker accounts (the same holding in two
 * accounts is one slice), cash waiting in them, and investment accounts kept as a single balance.
 */
export function investmentHoldings(
  connections: readonly Valued[],
  accounts: readonly InvestmentBalance[] = [],
): AmountPoint[] {
  const positions = new Map<string, { name: string; value: number }>();
  let cash = 0,
    total = 0;
  for (const { valuation } of connections) {
    cash += valuation.cash;
    total += valuation.total;
    for (const position of valuation.positions) {
      const held = positions.get(position.ticker);
      if (held) held.value += position.value;
      else
        positions.set(position.ticker, {
          name: position.name + " (" + position.ticker + ")",
          value: position.value,
        });
    }
  }
  const held = accounts.filter((account) => account.value > 0);
  const assigned = distinctCategoryColors([
    ...positions.keys(),
    ...held.map((account) => account.id),
    cashKey,
  ]);
  const rows: AmountPoint[] = [
    ...[...positions].map(([ticker, position]) => ({
      id: ticker,
      name: position.name,
      value: position.value,
      color: assigned.get(ticker.toLowerCase())!,
    })),
    ...held.map((account) => ({
      id: "account:" + account.id,
      name: account.name,
      value: account.value,
      color: assigned.get(account.id.toLowerCase())!,
    })),
  ].sort((a, b) => b.value - a.value);
  if (connections.length)
    rows.push({
      id: "broker-cash",
      name: "Uninvested cash",
      value: cash,
      color: assigned.get(cashKey)!,
    });
  // Preserve the account total without pretending an unallocated value is a known holding.
  const difference =
    total - cash - [...positions.values()].reduce((sum, position) => sum + position.value, 0);
  if (difference)
    rows.push({
      id: "difference",
      name: "Other account value",
      value: difference,
      color: otherColor,
    });
  return rows;
}
