import {
  canonicalCategory,
  formatGbp,
  pence,
  type BudgetPlan,
  type CategoryBudget,
  type CategoryBudgets,
  type CategoryRole,
} from "@wealth/domain";
import { entryRole, merchantKey, shiftMonth, type LedgerEntry } from "../analysis/ledgerModel";

export interface Category {
  readonly id: string;
  readonly name: string;
  readonly budgetCategory: string | null;
  readonly countsAs: CategoryRole;
}
// Where a payment can be sent: a category, under the name of the envelope it counts towards
// when it has one.
export interface Destination {
  readonly categoryId: string;
  readonly name: string;
}
const exact = (value: number) => formatGbp(pence(Math.abs(Math.round(value))));
const dated = (date: string) =>
  new Date(`${date}T00:00:00Z`).toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    timeZone: "UTC",
  });
const plural = (count: number, word: string) => `${count} ${word}${count === 1 ? "" : "s"}`;
const roleNotes: Record<CategoryRole, string> = {
  spending: "no envelope yet",
  saving: "counts as saved",
  ignored: "left out of every figure",
};

// The plan's monthly lines that add up to an envelope's budget.
export function linesFor(plan: Pick<BudgetPlan, "expenses">, row: Pick<CategoryBudget, "name">) {
  return plan.expenses.filter(
    (line) =>
      line.frequency !== "annual" && canonicalCategory(line.category, [row.name]) === row.name,
  );
}

/**
 * Everywhere a payment could go instead of `from`: every other envelope with the categories
 * that feed it, then the categories no envelope counts.
 */
export function moveTargets(
  all: CategoryBudgets,
  categories: readonly Category[],
  from: Pick<CategoryBudget, "name"> | null,
) {
  const named = new Map(categories.map((category) => [category.id, category]));
  const inEnvelope = new Set(all.budgets.flatMap((row) => row.categoryIds));
  return {
    envelopes: all.budgets
      .filter((row) => row.name !== from?.name && row.categoryIds.length > 0)
      .map((row) => ({
        row,
        categories: row.categoryIds.flatMap((id) => {
          const category = named.get(id);
          return category ? [{ categoryId: id, name: category.name }] : [];
        }),
      })),
    others: categories
      .filter((category) => !inEnvelope.has(category.id))
      .map((category) => ({
        categoryId: category.id,
        name: category.name,
        note: roleNotes[category.countsAs],
      })),
  };
}

// The categories that count towards an envelope, and the spending ones that could.
export function linkView(
  all: CategoryBudgets,
  categories: readonly Category[],
  row: CategoryBudget,
) {
  const linked = new Set(row.categoryIds);
  const home = new Map(
    all.budgets.flatMap((other) => other.categoryIds.map((id) => [id, other.name] as const)),
  );
  return {
    linked: categories.filter((category) => linked.has(category.id)),
    available: categories
      .filter((category) => category.countsAs === "spending" && !linked.has(category.id))
      .map((category) => ({
        id: category.id,
        name: category.name,
        note: home.has(category.id)
          ? `now counts towards ${home.get(category.id)}`
          : "no envelope yet",
      })),
  };
}

// A payment the bank gave no merchant for says nothing about where the next one belongs.
export const knownMerchant = (entry: Pick<LedgerEntry, "merchant">) =>
  !!merchantKey(entry.merchant) && merchantKey(entry.merchant) !== "unknown merchant";
const isSpend = (entry: LedgerEntry) =>
  entry.currency === "GBP" && entry.amount < 0 && entryRole(entry) === "spending";

// A choice the user made themselves, on the payment or by a rule for its merchant.
const byHand = (entry: LedgerEntry) => entry.status === "manual" || entry.status === "rule";

/**
 * What this month's budget is not counting yet: payments with no category, each with the place
 * the same merchant's payments usually go, and categories with spending but no envelope. With
 * them, the payments whose automatic category is worth a second look.
 */
export function sortView(
  entries: readonly LedgerEntry[],
  all: CategoryBudgets,
  categories: readonly Category[],
  today: string,
) {
  const named = new Map(categories.map((category) => [category.id, category]));
  const envelope = new Map(
    all.budgets.flatMap((row) => row.categoryIds.map((id) => [id, row] as const)),
  );
  // How often each merchant's payments have gone to each category.
  const habits = new Map<string, Map<string, number>>();
  for (const entry of entries) {
    if (!isSpend(entry) || !knownMerchant(entry)) continue;
    if (!entry.categoryId || !named.has(entry.categoryId)) continue;
    const key = merchantKey(entry.merchant);
    const counts = habits.get(key) ?? new Map<string, number>();
    habits.set(key, counts);
    counts.set(entry.categoryId, (counts.get(entry.categoryId) ?? 0) + 1);
  }
  const usual = (entry: LedgerEntry) => {
    const counts = knownMerchant(entry) ? habits.get(merchantKey(entry.merchant)) : undefined;
    const top = counts && [...counts].sort((a, b) => b[1] - a[1])[0];
    if (!top) return null;
    const row = envelope.get(top[0]);
    return { categoryId: top[0], name: row?.name ?? named.get(top[0])!.name, row: row ?? null };
  };
  const loose = entries
    .filter(
      (entry) =>
        isSpend(entry) &&
        !entry.categoryId &&
        entry.date.startsWith(all.month) &&
        entry.date <= today,
    )
    .sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));
  const payments = loose.map((entry) => {
    const suggestion = usual(entry);
    return {
      entry,
      what: (knownMerchant(entry) ? entry.merchant : entry.description) || "Payment",
      amount: exact(entry.amount),
      suggestion,
      note: `${dated(entry.date)} · ${
        suggestion
          ? `usually ${suggestion.name}`
          : entry.status === "pending"
            ? "waiting to be categorised"
            : "no category"
      }`,
    };
  });
  const place = (categoryId: string) => {
    const row = envelope.get(categoryId) ?? null;
    return { categoryId, name: row?.name ?? named.get(categoryId)!.name, row };
  };
  // Where else the merchant's payments have gone, the user's own choices first.
  const elsewhere = (entry: LedgerEntry) => {
    if (!knownMerchant(entry)) return null;
    const key = merchantKey(entry.merchant);
    const counts = new Map<string, number>();
    for (const other of entries) {
      if (other.key === entry.key || !isSpend(other) || merchantKey(other.merchant) !== key)
        continue;
      if (!other.categoryId || other.categoryId === entry.categoryId) continue;
      if (!named.has(other.categoryId)) continue;
      counts.set(
        other.categoryId,
        (counts.get(other.categoryId) ?? 0) + (byHand(other) ? 1000 : 1),
      );
    }
    const top = [...counts].sort((a, b) => b[1] - a[1])[0];
    return top ? place(top[0]) : null;
  };
  const checks = entries
    .filter(
      (entry) =>
        isSpend(entry) &&
        !!entry.review &&
        entry.status === "complete" &&
        !!entry.categoryId &&
        named.has(entry.categoryId) &&
        entry.date.startsWith(all.month) &&
        entry.date <= today,
    )
    .sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0))
    .map((entry) => {
      const current = place(entry.categoryId!);
      const suggestion = elsewhere(entry);
      return {
        entry,
        what: (knownMerchant(entry) ? entry.merchant : entry.description) || "Payment",
        amount: exact(entry.amount),
        current,
        suggestion,
        note: `${dated(entry.date)} · put in ${current.name}${
          entry.review === "differs"
            ? suggestion
              ? `, usually ${suggestion.name}`
              : ", not where it usually goes"
            : entry.review === "new"
              ? " · first payment here"
              : " as a best guess"
        }`,
      };
    });
  const unbudgeted = all.unbudgeted
    .filter((category) => category.spent > 0)
    .map((category) => ({
      id: category.id,
      name: category.name,
      spent: `${exact(category.spent)} spent in ${new Date(`${all.month}-01T00:00:00Z`).toLocaleDateString("en-GB", { month: "long", timeZone: "UTC" })}`,
    }));
  const looseTotal = loose.reduce((sum, entry) => sum - entry.amount, 0);
  const total = looseTotal + all.unbudgeted.reduce((sum, row) => sum + Math.max(0, row.spent), 0);
  const count = payments.length + unbudgeted.length + checks.length;
  const parts = [
    payments.length ? `${plural(payments.length, "payment")} with no category` : null,
    unbudgeted.length
      ? `${plural(unbudgeted.length, "category").replace("categorys", "categories")} with no envelope`
      : null,
    checks.length ? `${plural(checks.length, "payment")} to check` : null,
    // Payments to check are already counted, so on their own there is no total to give.
    total > 0 || !checks.length ? `${exact(total)} not counted yet` : null,
  ].filter(Boolean);
  return {
    count,
    payments,
    checks,
    unbudgeted,
    line: parts.join(" · "),
    caption: payments.length
      ? `${exact(looseTotal)} across ${plural(payments.length, "payment")} has no category, so no envelope is counting it.`
      : checks.length
        ? `Every payment this month has a category. ${plural(checks.length, "automatic choice")} could do with a look.`
        : "Every payment this month has a category.",
  };
}
export type SortView = ReturnType<typeof sortView>;

// What a category has cost in a usual month: the average of up to `count` finished months
// before `month`, as far back as the loaded transactions go.
export function monthlyAverage(
  entries: readonly LedgerEntry[],
  categoryId: string,
  month: string,
  count: number,
) {
  const first = entries.reduce(
    (oldest, entry) => (entry.date < oldest ? entry.date : oldest),
    month,
  );
  const months = Array.from({ length: count }, (_, index) =>
    shiftMonth(month, -(index + 1)),
  ).filter((value) => value >= first.slice(0, 7));
  const totals = new Map(months.map((value) => [value, 0]));
  for (const entry of entries) {
    const key = entry.date.slice(0, 7);
    if (entry.categoryId === categoryId && entry.currency === "GBP" && totals.has(key))
      totals.set(key, totals.get(key)! - entry.amount);
  }
  const sum = [...totals.values()].reduce((a, b) => a + b, 0);
  return { months: months.length, average: months.length ? Math.max(0, sum / months.length) : 0 };
}
