import { describe, expect, it } from "vitest";
import type { LedgerEntry } from "../analysis/ledgerModel";
import { recurringPayments } from "../analysis/recurring";
import { committedSpending } from "./committedSpending";

let sequence = 0;
function entry(date: string, amount: number, merchant: string): LedgerEntry {
  return {
    key: `k${sequence}`,
    accountId: "account",
    id: `id${sequence++}`,
    version: 0,
    status: "complete",
    date,
    amount,
    currency: "GBP",
    categoryId: "bills",
    category: "Bills",
    countsAs: "spending",
    merchant,
    description: "DD",
    account: "Current",
  };
}
const paid = (merchant: string, amount: number, dates: readonly string[]) =>
  dates.map((date) => entry(date, amount, merchant));

describe("committedSpending", () => {
  const asOf = "2026-12-19";
  const recurring = recurringPayments(
    [
      // Paid on the 1st, so next due on 1 January: outside the month.
      ...paid("Landlord", -95000, ["2026-09-01", "2026-10-01", "2026-11-01", "2026-12-01"]),
      ...paid("Energy", -11840, ["2026-09-21", "2026-10-21", "2026-11-21"]),
      // Expected two days ago and not seen yet: its date has passed, so it no longer counts.
      ...paid("Netflix", -1299, ["2026-09-17", "2026-10-17", "2026-11-17"]),
      // Expected today.
      ...paid("Water", -3100, ["2026-09-19", "2026-10-19", "2026-11-19"]),
      ...paid("Milk", -500, ["2026-11-23", "2026-11-30", "2026-12-07", "2026-12-14"]),
      ...paid("Old Gym", -2000, ["2026-05-05", "2026-06-05", "2026-07-05"]),
      ...paid("Employer", 300000, ["2026-09-28", "2026-10-28", "2026-11-28"]),
    ],
    asOf,
  );
  const committed = committedSpending(recurring, asOf);

  it("lists every regular outgoing expected from today to the end of the month", () => {
    expect(committed.until).toBe("2026-12-31");
    expect(committed.rows.map((row) => [row.date, row.merchant, row.amount])).toEqual([
      ["2026-12-19", "Water", 3100],
      ["2026-12-21", "Energy", 11840],
      ["2026-12-21", "Milk", 500],
      ["2026-12-28", "Milk", 500],
    ]);
    expect(committed.total).toBe(15940);
  });

  it("leaves out dates that have passed, what has stopped and what comes in", () => {
    const merchants = committed.rows.map((row) => row.merchant);
    for (const absent of ["Landlord", "Netflix", "Old Gym", "Employer"])
      expect(merchants).not.toContain(absent);
  });

  it("drops a payment the day after it was expected, seen or not", () => {
    expect(committedSpending(recurring, "2026-12-20").rows.map((row) => row.merchant)).toEqual([
      "Energy",
      "Milk",
      "Milk",
    ]);
  });

  it("has nothing left once the month's payments have all gone", () => {
    const late = recurringPayments(
      paid("Energy", -11840, ["2026-10-21", "2026-11-21", "2026-12-21"]),
      "2026-12-28",
    );
    expect(committedSpending(late, "2026-12-28")).toMatchObject({ rows: [], total: 0 });
  });
});
