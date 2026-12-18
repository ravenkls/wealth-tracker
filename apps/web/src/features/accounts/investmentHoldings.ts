import { accountTypeKey, guessInvestmentType, investmentTypeLabels } from "@wealth/domain";
import type { InvestmentType, PublicConnection } from "@wealth/domain";
import {
  colors,
  distinctCategoryColors,
  otherColor,
  palette,
  uncategorisedColor,
} from "../../components/charts/chartData";

// A colour per type, never per holding, so any number of holdings reads with the same few colours.
// Checked in this order against both card surfaces.
export const typeColors: Record<InvestmentType, string> = {
  shares: colors.investments,
  bonds: palette[1]!,
  crypto: palette[6]!,
  commodities: palette[3]!,
  cash: colors.cash,
  other: uncategorisedColor,
};
/** The colour of everything too small to draw on its own. */
export const foldedColor = otherColor;

export type HoldingMode = "holding" | "type" | "account";
type Valued = Pick<PublicConnection, "id" | "name" | "valuation">;
export interface InvestmentBalance {
  readonly id: string;
  readonly name: string;
  readonly value: number;
}
interface Holder {
  readonly id: string;
  readonly name: string;
  // The name beside a holding, where the provider is already clear from the row.
  readonly short: string;
  readonly valuedAt?: string;
}
/** One holding in one account. The same fund in two accounts is two lots with one id. */
export interface HoldingLot {
  readonly id: string;
  readonly name: string;
  readonly value: number;
  readonly type: InvestmentType;
  /** Where a chosen type is saved. Waiting cash and unexplained value have nothing to choose. */
  readonly typeKey?: string;
  readonly account: Holder;
}
/**
 * Everything invested, as lots: positions and waiting cash in the broker accounts, and each
 * investment account kept as a single balance. A type comes from the user's choice, or else
 * from the name.
 */
export function holdingLots(
  connections: readonly Valued[],
  accounts: readonly InvestmentBalance[],
  chosen: Readonly<Record<string, InvestmentType>>,
): HoldingLot[] {
  const lots: HoldingLot[] = [];
  for (const { id, name, valuation } of connections) {
    const account: Holder = {
      id,
      name: "Trading 212 · " + name,
      short: name,
      valuedAt: valuation.fetchedAt,
    };
    let positions = 0;
    for (const position of valuation.positions) {
      positions += position.value;
      lots.push({
        id: position.ticker,
        name: position.name,
        value: position.value,
        type: chosen[position.ticker] ?? guessInvestmentType(position.name, "position"),
        typeKey: position.ticker,
        account,
      });
    }
    lots.push({
      id: "broker-cash",
      name: "Uninvested cash",
      value: valuation.cash,
      type: "cash",
      account,
    });
    // Preserve the account total without pretending an unallocated value is a known holding.
    lots.push({
      id: "difference",
      name: "Other account value",
      value: valuation.total - valuation.cash - positions,
      type: "other",
      account,
    });
  }
  for (const { id, name, value } of accounts) {
    const typeKey = accountTypeKey(id);
    lots.push({
      id: typeKey,
      name,
      value,
      type: chosen[typeKey] ?? guessInvestmentType(name, "account"),
      typeKey,
      account: { id, name, short: name },
    });
  }
  return lots.filter((lot) => lot.value > 0);
}

export interface HoldingRow {
  readonly id: string;
  readonly name: string;
  readonly value: number;
  readonly color: string;
  readonly detail: string;
  /** A type or an account, which opens into its holdings. */
  readonly group: boolean;
}
export interface HoldingsView {
  /** Everything invested, whatever is open. */
  readonly grand: number;
  readonly holdings: number;
  /** What the rows add up to: everything, or the one type or account that is open. */
  readonly total: number;
  readonly focus: {
    readonly id: string;
    readonly name: string;
    /** A name short enough for the middle of the ring. */
    readonly short: string;
    readonly valuedAt?: string;
  } | null;
  readonly rows: readonly HoldingRow[];
  readonly noun: "holding" | "type" | "account";
}
const count = (lots: readonly HoldingLot[]) => new Set(lots.map((lot) => lot.id)).size;
const plural = (amount: number, noun: string) => `${amount} ${noun}${amount === 1 ? "" : "s"}`;
const sum = (rows: readonly { readonly value: number }[]) =>
  rows.reduce((total, row) => total + row.value, 0);

/**
 * The rows for one way of splitting the lots, largest first: every holding, or the types or
 * accounts, or the holdings inside the one type or account that is open.
 */
export function holdingsView(
  lots: readonly HoldingLot[],
  mode: HoldingMode,
  focusId: string | null = null,
): HoldingsView {
  const key = (lot: HoldingLot) => (mode === "account" ? lot.account.id : lot.type);
  const accountColors = distinctCategoryColors(lots.map((lot) => lot.account.id));
  const opened = mode === "holding" ? undefined : lots.find((lot) => key(lot) === focusId);
  const within = opened ? lots.filter((lot) => key(lot) === focusId) : lots;
  const groups = new Map<string, HoldingLot[]>();
  for (const lot of within) {
    const id = mode === "holding" || opened ? lot.id : key(lot);
    groups.set(id, [...(groups.get(id) ?? []), lot]);
  }
  const rows = [...groups].map(([id, members]): HoldingRow => {
    const first = members[0]!;
    const value = sum(members);
    if (mode !== "holding" && !opened)
      return {
        id,
        name: mode === "account" ? first.account.name : investmentTypeLabels[first.type],
        value,
        color:
          mode === "account"
            ? accountColors.get(first.account.id.toLowerCase())!
            : typeColors[first.type],
        detail: plural(count(members), "holding"),
        group: true,
      };
    const held = new Set(members.map((lot) => lot.account.id)).size;
    // An account kept as one balance is the holding itself, so naming it again says nothing.
    const whole = id === accountTypeKey(first.account.id);
    const account = (label: "name" | "short") =>
      held > 1 ? plural(held, "account") : whole ? "One balance" : first.account[label];
    return {
      id,
      name: first.name,
      value,
      color: typeColors[first.type],
      detail:
        mode === "holding"
          ? investmentTypeLabels[first.type] + (whole ? "" : " · " + account("short"))
          : mode === "type"
            ? account("name")
            : investmentTypeLabels[first.type],
      group: false,
    };
  });
  rows.sort((a, b) => b.value - a.value || a.name.localeCompare(b.name));
  const first = opened;
  return {
    grand: sum(lots),
    holdings: count(lots),
    total: sum(rows),
    focus: first
      ? mode === "account"
        ? {
            id: first.account.id,
            name: first.account.name,
            short: first.account.short,
            ...(first.account.valuedAt ? { valuedAt: first.account.valuedAt } : {}),
          }
        : {
            id: first.type,
            name: investmentTypeLabels[first.type],
            short: investmentTypeLabels[first.type],
          }
      : null,
    rows,
    noun: mode === "holding" || opened ? "holding" : mode,
  };
}

/** The holdings whose type can be set, one entry however many accounts hold it. */
export function typedHoldings(lots: readonly HoldingLot[]) {
  const seen = new Map<
    string,
    { key: string; name: string; value: number; accounts: Set<string> }
  >();
  for (const lot of lots) {
    if (!lot.typeKey) continue;
    const entry = seen.get(lot.typeKey) ?? {
      key: lot.typeKey,
      name: lot.name,
      value: 0,
      accounts: new Set<string>(),
    };
    entry.value += lot.value;
    entry.accounts.add(lot.account.name);
    seen.set(lot.typeKey, entry);
  }
  return [...seen.values()]
    .sort((a, b) => b.value - a.value || a.name.localeCompare(b.name))
    .map((entry) => ({
      key: entry.key,
      name: entry.name,
      value: entry.value,
      // An account kept as one balance is its own holding, so its name is already shown.
      held: entry.key.startsWith("account:")
        ? "Recorded as one balance"
        : [...entry.accounts].join(", "),
      guess: guessInvestmentType(
        entry.name,
        entry.key.startsWith("account:") ? "account" : "position",
      ),
    }));
}
