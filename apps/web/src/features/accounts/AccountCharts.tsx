import { accountAsset } from "@wealth/domain";
import { Alert, Box, Skeleton, Snackbar, Typography } from "@mui/material";
import { usePensions } from "../../app/PensionProvider";
import { PensionSwitch } from "../../components/PensionSwitch";
import { SwitchPill } from "../../components/SwitchPill";
import { BalanceStrip } from "./BalanceStrip";
import type { BalanceRow } from "./balanceComposition";
import type { ReactNode } from "react";
import { sectionRule } from "../../components/open";
import { HoldingsPanel } from "./HoldingsPanel";
import { holdingLots } from "./investmentHoldings";
import { hasTransactionFeed, type AppData } from "../../lib/data";
import { useCommittedSetting, useCommittedSpending } from "./useCommittedSpending";
// The Accounts page around its list of accounts: what is held, to scale, above it and how the
// investments divide below it.
export function AccountCharts({
  data,
  children,
}: {
  readonly data: AppData;
  readonly children: ReactNode;
}) {
  const pensions = usePensions();
  // Committed spending is read from imported transactions, so it is only known with a bank feed.
  const analysed = hasTransactionFeed(data);
  const setting = useCommittedSetting(data);
  const spending = useCommittedSpending(data, analysed);
  let missing = 0;
  const working: BalanceRow[] = data.accounts
    .filter((account) => !account.archived)
    .flatMap((account) => {
      const fallback = [...data.snapshots]
        .reverse()
        .flatMap((snapshot) => snapshot.balances)
        .find((row) => row.accountId === account.id)?.balance;
      const balance = account.workingBalance ?? fallback;
      if (balance === undefined) {
        missing++;
        return [];
      }
      return [
        {
          id: account.id,
          name: account.name + (account.workingBalance == null ? " (last recorded)" : ""),
          value: balance,
          asset: accountAsset(account.kind),
        },
      ];
    });
  // A connected broker account counts as held from its latest valuation.
  const active = data.connections.filter((item) => !item.disconnected);
  const balances: BalanceRow[] = [
    ...working,
    ...active.map((item) => ({
      id: "trading:" + item.id,
      name: "Trading 212 · " + item.name,
      value: item.valuation.total,
      asset: "investments" as const,
    })),
  ];
  const recorded = working.filter((row) => row.asset === "investments");
  // The switch has something to take off when there is a debt, or a feed to find bills in.
  const reducible = analysed || balances.some((row) => row.value < 0);
  const subtract = reducible && setting.on;
  return (
    <>
      <Box component="section" aria-label="Working balances">
        {spending.loading ? (
          // Committed spending changes the headline, the sum beside it and the bar, so none of
          // them is shown until it is known. The accounts underneath do not depend on it.
          <Box component="output" aria-busy sx={{ display: "block" }}>
            <Skeleton variant="text" width={170} sx={{ fontSize: 13 }} />
            <Skeleton
              variant="rounded"
              sx={{ mt: 1.25, width: { xs: 200, sm: 300 }, height: { xs: 42, sm: 64 } }}
            />
            <Skeleton
              variant="rounded"
              sx={{ mt: 3, height: { xs: 36, sm: 44 }, borderRadius: "12px" }}
            />
            <Skeleton variant="rounded" height={120} sx={{ mt: 3.5 }} />
            <Typography color="text.secondary" sx={{ fontSize: 12.5, mt: 1.5 }}>
              Working out what is committed this month…
            </Typography>
          </Box>
        ) : (
          <BalanceStrip
            rows={balances}
            includePensions={pensions.include}
            committed={spending.committed}
            subtract={subtract}
            empty="Enter account balances to compare them here."
            action={
              <Box sx={{ display: "flex", flexWrap: "wrap", gap: "0 24px" }}>
                {reducible && (
                  <SwitchPill label="Free cash only" checked={setting.on} onChange={setting.set} />
                )}
                <PensionSwitch />
              </Box>
            }
          />
        )}
        {analysed && !spending.loading && !spending.committed?.total && (
          <Typography color="text.secondary" sx={{ fontSize: 12.5, mt: 1.5 }}>
            {spending.failed
              ? "Committed spending could not be loaded, so it is not counted here."
              : "No regular payments are still due this month."}
          </Typography>
        )}
        {missing > 0 && (
          <Typography color="text.secondary" sx={{ fontSize: 12.5, mt: 1.5 }}>
            {missing} {missing === 1 ? "account has" : "accounts have"} no balance yet.
          </Typography>
        )}
      </Box>
      {children}
      <Box sx={sectionRule}>
        <HoldingsPanel
          lots={holdingLots(active, recorded, data.investmentTypes.types)}
          choices={data.investmentTypes}
        />
      </Box>
      <Snackbar
        open={setting.failed}
        autoHideDuration={8000}
        onClose={setting.dismiss}
        anchorOrigin={{ vertical: "bottom", horizontal: "center" }}
      >
        <Alert severity="warning" onClose={setting.dismiss}>
          That setting couldn’t be saved, so it has been put back.
        </Alert>
      </Snackbar>
    </>
  );
}
