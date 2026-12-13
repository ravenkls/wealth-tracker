import type { BudgetPlan } from "./models";

// What a transaction category means for spending figures. "saving" is money put away or
// invested: never spending, but still kept. "ignored" is money moving between the user's own
// accounts, which is neither spent nor saved.
export const categoryRoles = ["spending", "saving", "ignored"] as const;
export type CategoryRole = (typeof categoryRoles)[number];
export const categoryRoleLabels: Record<CategoryRole, string> = {
  spending: "Spending",
  saving: "Saving & investing",
  ignored: "Ignored",
};
export const categoryRole = (category: { countsAs?: CategoryRole | null }): CategoryRole =>
  category.countsAs ?? "spending";
// Only spending categories take part in budgets, whatever budget category they are linked to.
export const spendingCategories = <T extends { countsAs?: CategoryRole | null }>(
  categories: readonly T[],
) => categories.filter((category) => categoryRole(category) === "spending");

export function canonicalCategory(
  value: string | null | undefined,
  existing: readonly string[] = [],
) {
  const trimmed = value?.trim() ?? "";
  if (!trimmed) return null;
  return (
    existing.find(
      (name) => name.toLocaleLowerCase("en-GB") === trimmed.toLocaleLowerCase("en-GB"),
    ) ?? trimmed
  );
}

export function normalizeBudgetCategories(plan: BudgetPlan): BudgetPlan {
  const names: string[] = [];
  const normalize = (line: BudgetPlan["expenses"][number]) => {
    const category = canonicalCategory(line.category, names);
    if (category && !names.includes(category)) names.push(category);
    return { ...line, category };
  };
  return {
    ...plan,
    expenses: plan.expenses.map(normalize),
    savingsAllocations: plan.savingsAllocations.map(normalize),
  };
}
