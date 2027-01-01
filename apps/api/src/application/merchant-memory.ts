import { merchantName } from "./rules";
import type { StoredEnduteTransaction } from "../storage/endute-transactions";

type Row = Pick<StoredEnduteTransaction, "enrichment" | "counterparty" | "description" | "amount">;
type Direction = "in" | "out";
/** How one merchant's transactions in one direction have been categorised before. */
export interface Tally {
  // Category id to how many transactions: chosen by the user, by hand or by a rule.
  readonly byUser: Map<string, number>;
  // Settled some other way: by Gemini, or by an earlier answer from this memory.
  readonly auto: Map<string, number>;
}
export interface Precedent {
  categoryId: string;
  count: number;
  byUser: boolean;
}
export interface MerchantHistory {
  /** Earlier transactions from the same merchant in the same direction. */
  same: Precedent[];
  /** Where the merchant's payments go, supplied for money coming back from it. */
  payments: Precedent[];
}
// A new merchant is worth a look once this much is spent there in one go.
const LARGE = 50;

const normalise = (value: string) => value.trim().replace(/\s+/g, " ").toLowerCase();
const direction = (row: Row): Direction | null => {
  const amount = Number(row.amount);
  return amount > 0 ? "in" : amount < 0 ? "out" : null;
};
/**
 * What a transaction is remembered under: its merchant and direction. A transaction the bank
 * gave no merchant for is remembered by its description, and one with neither by nothing.
 */
function key(row: Row, side = direction(row)) {
  if (!side) return null;
  const merchant = normalise(merchantName(row));
  if (merchant !== "unknown merchant") return JSON.stringify([merchant, null, side]);
  const description = normalise(row.description);
  return description ? JSON.stringify([null, description, side]) : null;
}
const top = (counts: ReadonlyMap<string, number>) => [...counts].sort((a, b) => b[1] - a[1]);
const precedents = (tally: Tally | undefined, limit: number): Precedent[] =>
  tally
    ? [
        ...top(tally.byUser).map(([categoryId, count]) => ({ categoryId, count, byUser: true })),
        ...top(tally.auto).map(([categoryId, count]) => ({ categoryId, count, byUser: false })),
      ].slice(0, limit)
    : [];

/**
 * What earlier transactions say about where a merchant's next one belongs. It is evidence, not
 * a rule: only the user's own consistent choices are reused without asking Gemini.
 */
export class MerchantMemory {
  private readonly tallies = new Map<string, Tally>();
  // How many transactions there are from each merchant, categorised or not.
  private readonly seen = new Map<string, number>();
  /** Counts a transaction towards how well its merchant is known, whatever its category. */
  see(row: Row) {
    const id = key(row);
    if (id) this.seen.set(id, (this.seen.get(id) ?? 0) + 1);
  }
  add(row: Row, categoryId: string, byUser: boolean) {
    const id = key(row);
    if (!id) return;
    const tally = this.tallies.get(id) ?? { byUser: new Map(), auto: new Map() };
    this.tallies.set(id, tally);
    const counts = byUser ? tally.byUser : tally.auto;
    counts.set(categoryId, (counts.get(categoryId) ?? 0) + 1);
  }
  private tally(row: Row, side = direction(row)) {
    const id = key(row, side);
    return id ? this.tallies.get(id) : undefined;
  }
  /**
   * The category to reuse without asking: every choice the user has made for this merchant
   * agrees. One choice is an exception until it is repeated when the automatic history says
   * otherwise, or when the name is a person's, who is paid for a different thing each time.
   */
  settled(row: Row) {
    const tally = this.tally(row);
    if (!tally || tally.byUser.size !== 1) return null;
    const [categoryId, count] = [...tally.byUser][0]!;
    const against = [...tally.auto].some(([other]) => other !== categoryId);
    const shop = !!row.enrichment.merchant_name?.trim();
    return count >= 2 || (shop && !against) ? categoryId : null;
  }
  /** The category a new answer is checked against: the one this merchant clearly has. */
  usual(row: Row) {
    const tally = this.tally(row);
    if (!tally) return null;
    const [first, second] = top(tally.byUser.size ? tally.byUser : tally.auto);
    if (!first || first[1] === second?.[1]) return null;
    // One automatic answer is a guess, not a habit.
    return tally.byUser.size || first[1] >= 2 ? first[0] : null;
  }
  /**
   * Whether this is a first, large payment to a merchant: the one most worth a second look. The
   * payment itself has been seen, so a merchant seen once is a new one.
   */
  fresh(row: Row) {
    const id = key(row);
    return (
      !!id &&
      (this.seen.get(id) ?? 0) <= 1 &&
      !this.tally(row) &&
      direction(row) === "out" &&
      Number(row.amount) <= -LARGE
    );
  }
  /** What Gemini is shown alongside the transaction, or nothing when there is no history. */
  history(row: Row): MerchantHistory | undefined {
    const same = precedents(this.tally(row), 3);
    const payments = direction(row) === "in" ? precedents(this.tally(row, "out"), 2) : [];
    return same.length || payments.length ? { same, payments } : undefined;
  }
}
