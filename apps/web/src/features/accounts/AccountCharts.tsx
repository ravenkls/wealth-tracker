import { accountAsset } from "@wealth/domain";
import { Box, Typography } from "@mui/material";
import { usePensions } from "../../app/PensionProvider";
import { PensionSwitch } from "../../components/PensionSwitch";
import { BalanceStrip } from "./BalanceStrip";
import type { BalanceRow } from "./balanceComposition";
import { ChartFrame, chartGrid } from "../../components/charts/ChartFrame";
import { HoldingsPanel } from "./HoldingsPanel";
import { holdingLots } from "./investmentHoldings";
import type { AppData } from "../../lib/data";
export function AccountCharts({ data }: { readonly data: AppData }) {
  const pensions = usePensions();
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
        subtitle="What you hold and what you owe, to scale"
        action={<PensionSwitch />}
      >
        <BalanceStrip
          rows={balances}
          includePensions={pensions.include}
          empty="Enter account balances to compare them here."
        />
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
    </Box>
  );
}
