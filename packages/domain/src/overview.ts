export const netWorthAssets = ["cash", "investments", "pensions"] as const;
export type NetWorthAsset = (typeof netWorthAssets)[number];
export interface OverviewSettings {
  netWorthAssets: NetWorthAsset[];
  /** Whether regular payments still due this month come off the cash shown on Accounts. */
  subtractCommitted?: boolean;
}
/** Whether pensions count towards totals across the app. They do until someone turns them off. */
export const includesPensions = (
  settings: Pick<OverviewSettings, "netWorthAssets"> | null | undefined,
) => !settings || settings.netWorthAssets.includes("pensions");
/** Whether committed spending is taken off cash. It is not until someone turns it on. */
export const subtractsCommitted = (
  settings: Pick<OverviewSettings, "subtractCommitted"> | null | undefined,
) => settings?.subtractCommitted === true;
/** The stored setting for counting pensions or leaving them out. */
export const pensionSetting = (include: boolean): OverviewSettings => ({
  netWorthAssets: include ? [...netWorthAssets] : ["cash", "investments"],
});
