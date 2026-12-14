import type { ManualAccount } from "./models";

export const manualAccountKinds = ["cash", "savings", "debt", "investment", "pension"] as const;
export type ManualAccountKind = (typeof manualAccountKinds)[number];

export const accountKindLabels: Record<ManualAccountKind, string> = {
  cash: "Cash",
  savings: "Cash savings",
  debt: "Debt",
  investment: "Investment",
  pension: "Pension",
};

export function isCashAccount(kind: ManualAccountKind) {
  return kind === "cash" || kind === "savings" || kind === "debt";
}

/** Cash that is held rather than owed: everyday cash, or cash set aside as savings. */
export function holdsCash(kind: ManualAccountKind): kind is "cash" | "savings" {
  return kind === "cash" || kind === "savings";
}

/**
 * The kind a bank-synced account takes on a refresh. The bank says whether it is owed; whether
 * cash counts as savings is the user's choice, so it is kept.
 */
export function syncedAccountKind(
  current: ManualAccountKind | undefined,
  provider: "cash" | "debt" | null | undefined,
): ManualAccountKind {
  return provider === "debt" ? "debt" : current === "savings" ? "savings" : "cash";
}

export function accountAsset(kind: ManualAccountKind): "cash" | "investments" | "pensions" {
  return kind === "investment" ? "investments" : kind === "pension" ? "pensions" : "cash";
}

export function hasManualBalance(account: Pick<ManualAccount, "automation">) {
  return !account.automation || !!account.automation.unsynced;
}
