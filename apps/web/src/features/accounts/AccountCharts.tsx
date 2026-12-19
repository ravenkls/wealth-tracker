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
import type { AppData } from "../../lib/data";
import { useCommittedSetting, useCommittedSpending } from "./useCommittedSpending";
export function AccountCharts({ data }: { readonly data: AppData }) {
  const pensions = usePensions();
  // Committed spending is read from imported transactions, so it is only offered with a bank feed.
  const analysed = data.bankConnections.some((connection) => connection.provider === "endute");
  const setting = useCommittedSetting(data);
  const subtract = analysed && setting.on;
  const spending = useCommittedSpending(data, subtract);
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
            ? "What you hold, owe and have committed, to scale"
            : "What you hold and what you owe, to scale"
        }
        action={
          <Box sx={{ display: "flex", flexWrap: "wrap", gap: 1 }}>
            {analysed && (
              <SwitchPill label="Subtract committed" checked={setting.on} onChange={setting.set} />
            )}
            <PensionSwitch />
          </Box>
        }
      >
        <BalanceStrip
          rows={balances}
          includePensions={pensions.include}
          committed={spending.committed}
          empty="Enter account balances to compare them here."
        />
        {subtract && !spending.committed?.total && (
          <Typography color="text.secondary" sx={{ fontSize: 12, mt: 1 }}>
            {spending.loading
              ? "Working out what is committed this month…"
              : spending.failed
                ? "Committed spending could not be loaded, so it has not been subtracted."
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
          Your committed spending setting couldn’t be saved, so it has been put back.
        </Alert>
      </Snackbar>
    </Box>
  );
}
