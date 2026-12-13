import { accountAsset } from "@wealth/domain";
import { Box, MenuItem, TextField, Typography } from "@mui/material";
import { useState } from "react";
import { BreakdownChart } from "../../components/charts/BreakdownChart";
import { ChartFrame, chartGrid } from "../../components/charts/ChartFrame";
import { colors, distinctCategoryColors, otherColor } from "../../components/charts/chartData";
import type { AmountPoint } from "../../components/charts/chartData";
import type { AppData } from "../../lib/data";
const assetLabels = { cash: "Cash", investments: "Investments", pensions: "Pensions" };
export function AccountCharts({ data }: { readonly data: AppData }) {
  const [selected, setSelected] = useState("");
  const connection = data.connections.find((item) => item.id === selected) ?? data.connections[0];
  let missing = 0;
  const working: (AmountPoint & { asset: keyof typeof assetLabels })[] = data.accounts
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
          color: colors[accountAsset(account.kind)],
          asset: accountAsset(account.kind),
        },
      ];
    });
  working.sort((a, b) => Math.abs(b.value) - Math.abs(a.value));
  // Bars are coloured by what the account is, so say which colour is which.
  const key = [
    ...(["cash", "investments", "pensions"] as const)
      .filter((asset) => working.some((row) => row.asset === asset && row.value >= 0))
      .map((asset) => ({ name: assetLabels[asset], color: colors[asset] })),
    ...(working.some((row) => row.value < 0) ? [{ name: "Owed", color: colors.negative }] : []),
  ];
  const holdingColors = distinctCategoryColors(
    connection?.valuation.positions.map((position) => position.ticker) ?? [],
  );
  const holdings: AmountPoint[] = connection
    ? [
        ...connection.valuation.positions.map((position) => ({
          id: position.ticker,
          name: position.name + " (" + position.ticker + ")",
          value: position.value,
          color: holdingColors.get(position.ticker.toLowerCase())!,
        })),
        {
          id: "broker-cash",
          name: "Uninvested cash",
          value: connection.valuation.cash,
          color: colors.cash,
        },
      ]
    : [];
  // Preserve the account total without pretending an unallocated value is a known holding.
  if (connection) {
    const difference =
      connection.valuation.total - holdings.reduce((sum, row) => sum + row.value, 0);
    if (difference)
      holdings.push({
        id: "difference",
        name: "Other account value",
        value: difference,
        color: otherColor,
      });
  }
  return (
    <Box sx={chartGrid}>
      <ChartFrame title="Working balances" subtitle="Cash, debts and manually tracked assets">
        {working.length > 0 && key.length > 1 && (
          <Box sx={{ display: "flex", flexWrap: "wrap", columnGap: 2, rowGap: 0.5, mb: 2 }}>
            {key.map((item) => (
              <Box key={item.name} sx={{ display: "flex", alignItems: "center", gap: 0.75 }}>
                <Box
                  aria-hidden
                  sx={{ width: 8, height: 8, borderRadius: "50%", bgcolor: item.color }}
                />
                <Typography color="text.secondary" sx={{ fontSize: 12 }}>
                  {item.name}
                </Typography>
              </Box>
            ))}
          </Box>
        )}
        <BreakdownChart points={working} empty="Enter account balances to compare them here." />
        {missing > 0 && (
          <Typography color="text.secondary" sx={{ fontSize: 12, mt: 1 }}>
            {missing} {missing === 1 ? "account has" : "accounts have"} no balance yet.
          </Typography>
        )}
      </ChartFrame>
      <ChartFrame
        title="Investment holdings"
        subtitle={
          connection
            ? "Valued " + new Date(connection.valuation.fetchedAt).toLocaleString("en-GB")
            : "Trading 212 account allocation"
        }
        action={
          data.connections.length > 1 ? (
            <TextField
              size="small"
              select
              label="Account"
              value={connection?.id ?? ""}
              onChange={(event) => setSelected(event.target.value)}
            >
              {data.connections.map((item) => (
                <MenuItem key={item.id} value={item.id}>
                  {item.name}
                </MenuItem>
              ))}
            </TextField>
          ) : undefined
        }
      >
        <BreakdownChart
          kind="donut"
          points={holdings}
          empty={
            connection
              ? "No holdings or cash in this account."
              : "Connect Trading 212 to see holdings allocation."
          }
        />
      </ChartFrame>
    </Box>
  );
}
