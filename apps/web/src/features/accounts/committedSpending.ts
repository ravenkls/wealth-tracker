import { monthRange } from "../analysis/ledgerModel";
import { paymentsDue } from "../analysis/recurring";
import type { RecurringPayment } from "../analysis/recurring";

/**
 * Spending already committed for the rest of the month `asOf` falls in: every regular outgoing
 * that is still expected by the month's last day and has not left yet.
 */
export function committedSpending(recurring: readonly RecurringPayment[], asOf: string) {
  const month = asOf.slice(0, 7);
  const until = monthRange(month).to;
  const rows = paymentsDue(recurring, asOf, until);
  return {
    rows,
    until,
    total: rows.reduce((sum, row) => sum + row.amount, 0),
    /** Regular payments that have already left this month, so take no part in the total. */
    paid: recurring.filter(
      (payment) =>
        payment.direction === "out" && payment.status !== "lapsed" && payment.last >= `${month}-01`,
    ).length,
  };
}
export type CommittedSpending = ReturnType<typeof committedSpending>;
