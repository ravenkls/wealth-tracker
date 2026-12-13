export const netWorthAssets = ["cash", "investments", "pensions"] as const;
export type NetWorthAsset = (typeof netWorthAssets)[number];
export interface OverviewSettings {
  netWorthAssets: NetWorthAsset[];
}
/** Whether pensions count towards totals across the app. They do until someone turns them off. */
export const includesPensions = (
  settings: Pick<OverviewSettings, "netWorthAssets"> | null | undefined,
) => !settings || settings.netWorthAssets.includes("pensions");
/** The stored setting for counting pensions or leaving them out. */
export const pensionSetting = (include: boolean): OverviewSettings => ({
  netWorthAssets: include ? [...netWorthAssets] : ["cash", "investments"],
});
