import { monthRange } from "../analysis/ledgerModel";
import { paymentsDue } from "../analysis/recurring";
import type { RecurringPayment } from "../analysis/recurring";

/**
 * Spending already committed for the rest of the month `asOf` falls in: every regular outgoing
 * expected from that day to the month's last. A payment counts until its date has passed, not
 * until it is seen in the transactions.
 */
export function committedSpending(recurring: readonly RecurringPayment[], asOf: string) {
  const until = monthRange(asOf.slice(0, 7)).to;
  const rows = paymentsDue(recurring, asOf, until);
  return {
    rows,
    until,
    total: rows.reduce((sum, row) => sum + row.amount, 0),
  };
}
export type CommittedSpending = ReturnType<typeof committedSpending>;
