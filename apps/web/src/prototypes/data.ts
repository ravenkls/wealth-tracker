import { parseGbp, pence } from "@wealth/domain";
import type { Pence } from "@wealth/domain";

export type Group = "cash" | "debt" | "pension" | "investment";
export interface ProtoAccount {
  readonly id: string;
  readonly name: string;
  readonly group: Group;
  readonly last: Pence;
  readonly synced?: string;
}
export const groupLabels: Record<Group, string> = {
  cash: "Cash",
  debt: "Debts",
  investment: "Investments",
  pension: "Pensions",
};
export const month = "December";
export const lastMonth = "November";
export const lastShort = "Nov";

export const manual: readonly ProtoAccount[] = [
  { id: "bills", name: "Monzo · Bills", group: "cash", last: parseGbp("189.50") },
  { id: "holiday", name: "Monzo · Holiday", group: "cash", last: parseGbp("640.00") },
  {
    id: "emergency",
    name: "Monzo · Emergency fund – Cash ISA",
    group: "cash",
    last: parseGbp("3879.26"),
  },
  { id: "card", name: "Credit card", group: "debt", last: parseGbp("-812.40") },
  { id: "lisa", name: "Stocks & Shares LISA", group: "investment", last: parseGbp("4123.36") },
  { id: "isa", name: "Stocks & Shares ISA", group: "investment", last: parseGbp("7716.63") },
  { id: "pension", name: "Workplace pension", group: "pension", last: parseGbp("16032.00") },
];
export const synced: readonly ProtoAccount[] = [
  {
    id: "monzo",
    name: "Monzo · Current",
    group: "cash",
    last: parseGbp("1204.33"),
    synced: "Monzo",
  },
  {
    id: "invest",
    name: "Trading 212 · Invest",
    group: "investment",
    last: parseGbp("22380.55"),
    synced: "Trading 212",
  },
];
export const groupOrder: readonly Group[] = ["cash", "debt", "investment", "pension"];
export const history = [
  41120, 42480, 43950, 43600, 45800, 47100, 48450, 49800, 51500, 52860, 53912, 55353,
];
export const historyLabels = ["Jan", "Mar", "May", "Jul", "Sep", "Nov"];

export interface Entry {
  readonly text: string;
  readonly negative: boolean;
  readonly done: boolean;
}
export type Entries = Record<string, Entry>;

export function initialEntries(): Entries {
  return Object.fromEntries(
    manual.map((account) => [
      account.id,
      {
        text: (Math.abs(account.last) / 100).toFixed(2),
        negative: account.last < 0,
        done: false,
      },
    ]),
  );
}
export function entryValue(entry: Entry | undefined): Pence | null {
  if (!entry) return null;
  try {
    const value = parseGbp(entry.text.replace(/[,\s£]/g, ""));
    return pence(entry.negative && value !== 0 ? -value : value);
  } catch {
    return null;
  }
}
export function total(entries: Entries): Pence {
  return pence(
    manual.reduce((sum, account) => sum + (entryValue(entries[account.id]) ?? account.last), 0) +
      synced.reduce((sum, account) => sum + account.last, 0),
  );
}
export const lastTotal = pence(
  [...manual, ...synced].reduce((sum, account) => sum + account.last, 0),
);

/** Formats a partly typed amount with thousands separators, keeping what was typed. */
export function typing(text: string) {
  const [whole = "", fraction] = text.split(".");
  const grouped = (whole || "0").replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  return fraction === undefined ? grouped : `${grouped}.${fraction}`;
}
export function pressKey(text: string, key: string, fresh: boolean) {
  const current = fresh && key !== "back" ? "" : text;
  if (key === "back") return fresh ? "" : current.slice(0, -1);
  if (key === ".") return current.includes(".") ? current : `${current || "0"}.`;
  let next = current;
  for (const digit of key) {
    const [whole = "", fraction] = next.split(".");
    if (fraction !== undefined ? fraction.length >= 2 : whole.length >= 11) break;
    next = next === "0" ? digit : next + digit;
  }
  return next;
}
