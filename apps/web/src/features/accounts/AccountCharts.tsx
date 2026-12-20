import { accountAsset } from "@wealth/domain";
import { Alert, Box, Snackbar, Typography } from "@mui/material";
import { usePensions } from "../../app/PensionProvider";
import { PensionSwitch } from "../../components/PensionSwitch";
import { SwitchPill } from "../../components/SwitchPill";
import { BalanceStrip } from "./BalanceStrip";
import type { BalanceRow } from "./balanceComposition";
import { ChartFrame, chartGrid } from "../../components/charts/ChartFrame";
import { HoldingsPanel } from "./HoldingsPanel";
import { holdingLots } from "./investmentHoldings";
import { hasTransactionFeed, type AppData } from "../../lib/data";
import { useCommittedSetting, useCommittedSpending } from "./useCommittedSpending";
export function AccountCharts({ data }: { readonly data: AppData }) {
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
    // The balances bar reads better wide, so it takes the larger share beside the holdings.
    <Box
      sx={{
        ...chartGrid,
        gridTemplateColumns: { xs: "minmax(0,1fr)", lg: "minmax(0,1.3fr) minmax(0,1fr)" },
      }}
    >
      <ChartFrame
        title="Working balances"
        subtitle={
          subtract
            ? "What you hold once debts and committed spending are paid, to scale"
            : analysed
              ? "What you hold, owe and have committed, to scale"
              : "What you hold and what you owe, to scale"
        }
        action={
          <Box sx={{ display: "flex", flexWrap: "wrap", gap: 1 }}>
            {reducible && (
              <SwitchPill label="Free cash only" checked={setting.on} onChange={setting.set} />
            )}
            <PensionSwitch />
          </Box>
        }
      >
        <BalanceStrip
          rows={balances}
          includePensions={pensions.include}
          committed={spending.committed}
          subtract={subtract}
          empty="Enter account balances to compare them here."
        />
        {analysed && !spending.committed?.total && (
          <Typography color="text.secondary" sx={{ fontSize: 12, mt: 1 }}>
            {spending.loading
              ? "Working out what is committed this month…"
              : spending.failed
                ? "Committed spending could not be loaded, so it is not counted here."
                : "No regular payments are still due this month."}
          </Typography>
        )}
        {missing > 0 && (
          <Typography color="text.secondary" sx={{ fontSize: 12, mt: 1 }}>
            {missing} {missing === 1 ? "account has" : "accounts have"} no balance yet.
          </Typography>
        )}
      </ChartFrame>
      <HoldingsPanel
        lots={holdingLots(active, recorded, data.investmentTypes.types)}
        choices={data.investmentTypes}
      />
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
    </Box>
  );
}
