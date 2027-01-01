import Decimal from "decimal.js";
import type { CategoryRole } from "@wealth/domain";
import type { StoredEnduteTransaction } from "../storage/endute-transactions";
import { merchantName } from "./rules";

type LedgerSource = StoredEnduteTransaction & {
  excluded: boolean;
  customCategory: string | null;
  countsAs?: CategoryRole;
  classification: { categoryId: string | null; version: number } | null;
  categorisationStatus: string;
  review?: "unsure" | "differs" | "new" | null;
};
export interface LedgerEntry {
  key: string;
  accountId: string;
  id: string;
  version: number;
  status: string;
  date: string;
  amount: number;
  currency: string;
  categoryId: string | null;
  category: string | null;
  // How the entry's category treats it; uncategorised entries are spending.
  countsAs: CategoryRole;
  merchant: string;
  description: string;
  account: string;
  // Why an automatic category is worth a second look, when it is.
  review?: "unsure" | "differs" | "new";
}
// Amounts are signed hundredths of a currency unit, including currencies with other display precision.
export function ledgerEntries(rows: readonly LedgerSource[]): LedgerEntry[] {
  return (
    rows
      // Sandbox accounts and user-excluded rows must not inflate a user's financial analysis.
      .filter((row) => !row.sandbox && !row.excluded)
      .map((row) => ({
        key: `${row.accountId}#${row.id}`,
        accountId: row.accountId,
        id: row.id,
        version: row.classification?.version ?? 0,
        status: row.categorisationStatus,
        date: row.booking_date,
        amount: new Decimal(row.amount).times(100).toNumber(),
        currency: row.currency,
        categoryId: row.classification?.categoryId ?? null,
        category: row.customCategory,
        countsAs: row.countsAs ?? "spending",
        merchant: merchantName(row),
        description: row.description,
        account: row.accountName,
        ...(row.review ? { review: row.review } : {}),
      }))
  );
}
