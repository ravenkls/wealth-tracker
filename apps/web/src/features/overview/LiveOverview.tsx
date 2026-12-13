import { useMemo, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { AssetFilter } from "./AssetFilter";
import {
  allAssets,
  selectedAssets,
  selectedNetWorth,
  filterNetWorthPoints,
} from "./assetSelection";
import type { AssetKind } from "./assetSelection";
import {
  Alert,
  Box,
  Button,
  Paper,
  Stack,
  ToggleButton,
  ToggleButtonGroup,
  Typography,
} from "@mui/material";
import { Link } from "react-router";
import { formatGbp, formatMonth, pence } from "@wealth/domain";
import type { HistoryRange } from "@wealth/domain";
import type { AppData } from "../../lib/data";
import { api } from "../../lib/api";
import { Icon } from "../../components/Icon";
import { PageHeading } from "../../components/PageHeading";
import { TimelineChart } from "../../components/charts/TimelineChart";
import { colors, historyPoints } from "../../components/charts/chartData";
import { daysInMonth } from "../analysis/ledgerModel";
import { AssetSplit } from "./AssetSplit";
import { holdings, upcomingPayments } from "./dashboardModel";
import { rankInsights, spendingInsights, wealthInsights } from "./insights";
import { UpdatePrompt } from "./UpdatePrompt";
import { useSpending } from "./useSpending";
import type { Spending } from "./useSpending";
import { InsightFeed } from "./widgets/InsightFeed";
import {
  BudgetHealthWidget,
  CategoriesWidget,
  ComingUpWidget,
  LargestPaymentsWidget,
  LeftToSpendWidget,
  PaceWidget,
} from "./widgets/SpendingWidgets";
import { GoalsWidget, HoldingsWidget, MoversWidget, SavingsWidget } from "./widgets/WealthWidgets";
import { SectionHeading, WidgetGrid, WidgetSkeleton } from "./widgets/Widget";
import { formatSignedGbp } from "../../lib/money";

// Spending this month, from the imported transactions: how fast, on what, and what's next.
function SpendingSection({ spending }: { readonly spending: Spending }) {
  const { analysis, recurring, unusual, live, tracking } = spending;
  if (!spending.enabled)
    return (
      <Paper
        variant="outlined"
        component="section"
        aria-label="Spending"
        sx={{
          mt: 4,
          p: { xs: 2, sm: 2.5 },
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          flexWrap: "wrap",
          gap: 2,
        }}
      >
        <Box sx={{ minWidth: 0 }}>
          <Typography component="h2" sx={{ fontSize: 15, fontWeight: 600 }}>
            See this month’s spending here
          </Typography>
          <Typography color="text.secondary" sx={{ fontSize: 13, mt: 0.5 }}>
            Connect a bank to add spending pace, budget health and upcoming payments.
          </Typography>
        </Box>
        <Button component={Link} to="/accounts" variant="outlined">
          Connect a bank
        </Button>
      </Paper>
    );
  const tiles = 2 + (live ? 1 : 0) + (tracking ? 1 : 0);
  return (
    <>
      <SectionHeading
        title="This month"
        {...(analysis
          ? {
              detail: analysis.partial
                ? `Day ${analysis.elapsed} of ${daysInMonth(analysis.window.month)}`
                : formatMonth(analysis.window.month as Parameters<typeof formatMonth>[0]),
            }
          : {})}
        to="/analysis"
        action="Open analysis"
      />
      {spending.error ? (
        <Alert severity="error" action={<Button onClick={spending.retry}>Retry</Button>}>
          Spending couldn’t be loaded. {spending.error}
        </Alert>
      ) : spending.empty ? (
        <Paper variant="outlined" sx={{ p: { xs: 2, sm: 2.5 } }}>
          <Typography color="text.secondary" sx={{ fontSize: 13 }}>
            No transactions have been imported yet. Spending appears here once the first import
            finishes.
          </Typography>
        </Paper>
      ) : !analysis || !recurring || !unusual ? (
        <WidgetGrid columns={{ medium: 2, wide: 4 }}>
          {["Spending pace", "Left to spend", "Budget health", "Coming up"].map((title) => (
            <WidgetSkeleton key={title} title={title} />
          ))}
        </WidgetGrid>
      ) : (
        <>
          <WidgetGrid columns={{ medium: 2, wide: tiles }}>
            <PaceWidget analysis={analysis} />
            {live && <LeftToSpendWidget live={live} month={analysis.window.month} />}
            {tracking && <BudgetHealthWidget tracking={tracking} />}
            <ComingUpWidget recurring={recurring} asOf={analysis.window.asOf} />
          </WidgetGrid>
          <WidgetGrid columns={{ medium: 2, wide: 2 }} at={{ medium: 760, wide: 1080 }}>
            <CategoriesWidget analysis={analysis} />
            <LargestPaymentsWidget analysis={analysis} unusual={unusual} recurring={recurring} />
          </WidgetGrid>
        </>
      )}
    </>
  );
}

export function LiveOverview({
  data,
  onRecord,
}: {
  readonly data: AppData;
  readonly onRecord: () => void;
}) {
  const [range, setRange] = useState<HistoryRange>("1Y");
  const client = useQueryClient();
  const [assets, setAssets] = useState<AssetKind[]>(
    () => data.overview?.netWorthAssets ?? allAssets,
  );
  // A shared scope runs saves in order, so the last selection is the one stored.
  const saveAssets = useMutation({
    scope: { id: "overview-settings" },
    mutationFn: (netWorthAssets: AssetKind[]) => api.overview.save.mutate({ netWorthAssets }),
    onSuccess: (overview) =>
      client.setQueryData<AppData>(["wealth"], (previous) => previous && { ...previous, overview }),
  });
  const spending = useSpending(
    data,
    data.bankConnections.some((connection) => connection.provider === "endute"),
  );
  const visibleAssets = selectedAssets(assets);
  const totalLabel = assets.length === allAssets.length ? "Net worth" : "Selected net worth";
  const latest = data.snapshots.at(-1),
    previous = data.snapshots.at(-2);
  const plan = data.budget?.plan ?? null;
  const currentTotal = latest ? selectedNetWorth(latest, assets) : pence(0);
  const previousTotal = previous ? selectedNetWorth(previous, assets) : pence(0);
  const changed = pence(currentTotal - previousTotal);
  const insights = useMemo(
    () =>
      rankInsights([
        ...wealthInsights({
          snapshots: data.snapshots,
          assets,
          plan,
          projections: data.projections,
          plannedSavingsRate: data.budgetSummary?.plannedSavingsRate ?? null,
        }),
        ...(spending.analysis && spending.highlights && spending.recurring
          ? spendingInsights({
              highlights: spending.highlights,
              tracking: spending.tracking,
              upcoming: upcomingPayments(spending.recurring, spending.analysis.window.asOf, 7),
            })
          : []),
      ]),
    [
      data.snapshots,
      data.projections,
      data.budgetSummary,
      assets,
      plan,
      spending.analysis,
      spending.highlights,
      spending.recurring,
      spending.tracking,
    ],
  );
  const controls = latest && (
    <>
      <ToggleButtonGroup
        size="small"
        exclusive
        value={range}
        onChange={(_, value: HistoryRange | null) => value && setRange(value)}
        aria-label="Chart range"
      >
        {(["6M", "YTD", "1Y", "All"] as const).map((value) => (
          <ToggleButton value={value} key={value}>
            {value}
          </ToggleButton>
        ))}
      </ToggleButtonGroup>
      <AssetFilter
        value={assets}
        onChange={(value) => {
          setAssets(value);
          saveAssets.mutate(value);
        }}
      />
    </>
  );
  const recorded = latest?.month === data.currentMonth;
  const wealthTiles =
    2 + (previous ? 1 : 0) + (latest && holdings(latest, previous).rows.length ? 1 : 0);
  return (
    <>
      <PageHeading title="Overview">
        {latest && recorded ? (
          <Button
            size="small"
            onClick={onRecord}
            startIcon={<Icon name="check" size={16} width={2} />}
            sx={{ color: "text.secondary", mr: -1 }}
          >
            Recorded{" "}
            {new Date(latest.capturedAt ?? latest.updatedAt).toLocaleDateString("en-GB", {
              day: "numeric",
              month: "short",
              timeZone: "Europe/London",
            })}{" "}
            · Update
          </Button>
        ) : (
          <Typography color="text.secondary" sx={{ fontSize: 13 }}>
            {latest ? `Recorded ${formatMonth(latest.month)}` : formatMonth(data.currentMonth)}
          </Typography>
        )}
      </PageHeading>
      {saveAssets.isError && (
        <Alert severity="warning" sx={{ mb: 2 }}>
          Your asset selection couldn’t be saved. It will reset when you reload.
        </Alert>
      )}
      {!latest ? (
        <>
          <Paper variant="outlined" sx={{ p: { xs: 3, sm: 5 } }}>
            <Typography component="h2" sx={{ fontSize: 22, mb: 1 }}>
              Record your starting point
            </Typography>
            <Typography color="text.secondary" sx={{ mb: 3 }}>
              Add your accounts, then save this month’s balances.
            </Typography>
            <Stack direction="row" spacing={2}>
              <Button component={Link} to="/accounts" variant="outlined">
                Add accounts
              </Button>
              <Button variant="contained" onClick={onRecord}>
                Record snapshot
              </Button>
            </Stack>
          </Paper>
          <SpendingSection spending={spending} />
        </>
      ) : (
        <>
          <UpdatePrompt data={data} onRecord={onRecord} />
          <Box
            sx={{
              display: "grid",
              gap: 2.5,
              gridTemplateColumns: {
                xs: "minmax(0,1fr)",
                lg: "minmax(0,1.7fr) minmax(300px,1fr)",
              },
            }}
          >
            <Paper
              variant="outlined"
              sx={{ px: { xs: 2, sm: 3.75 }, pt: { xs: 2.5, sm: 3.5 }, minWidth: 0 }}
            >
              <Box
                sx={{
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "start",
                  gap: 2,
                  mb: { xs: 2, sm: 3 },
                }}
              >
                <Box sx={{ minWidth: 0 }}>
                  <Typography component="h2" color="text.secondary" sx={{ fontSize: 14 }}>
                    {totalLabel}
                  </Typography>
                  <Typography
                    sx={{
                      fontSize: { xs: 40, sm: 46 },
                      lineHeight: 1.15,
                      letterSpacing: "-1.6px",
                      fontWeight: 600,
                      mt: 0.75,
                      fontVariantNumeric: "tabular-nums",
                    }}
                  >
                    {formatGbp(currentTotal)}
                  </Typography>
                  {previous && (
                    <Box
                      sx={{
                        display: "flex",
                        alignItems: "center",
                        flexWrap: "wrap",
                        gap: 1,
                        mt: 1.25,
                      }}
                    >
                      <Box
                        component="span"
                        sx={{
                          px: 1.1,
                          py: 0.35,
                          borderRadius: 999,
                          fontSize: 12.5,
                          fontWeight: 600,
                          whiteSpace: "nowrap",
                          color: changed >= 0 ? "success.main" : "error.main",
                          bgcolor: changed >= 0 ? "var(--app-pos-soft)" : "var(--app-neg-soft)",
                        }}
                      >
                        {formatSignedGbp(changed)}
                        {previousTotal > 0
                          ? ` · ${Math.abs((changed / previousTotal) * 100).toFixed(1)}%`
                          : ""}
                      </Box>
                      <Typography color="text.secondary" sx={{ fontSize: 12.5 }}>
                        since {formatMonth(previous.month)}
                      </Typography>
                    </Box>
                  )}
                </Box>
                <Box
                  sx={{
                    display: { xs: "none", sm: "flex" },
                    alignItems: "center",
                    flexWrap: "wrap",
                    justifyContent: "flex-end",
                    gap: 1.5,
                  }}
                >
                  {controls}
                </Box>
              </Box>
              <TimelineChart
                height={200}
                points={filterNetWorthPoints(
                  historyPoints(data.snapshots, range, data.currentMonth),
                  assets,
                )}
                series={[
                  ...visibleAssets.map((asset) => ({
                    key: asset.key,
                    name: asset.label,
                    color: colors[asset.key],
                    type: "bar" as const,
                    stack: "assets",
                  })),
                  { key: "total", name: totalLabel, color: colors.total, type: "line" },
                ]}
              />
              {/* On a phone the range and asset choice sit under the chart they change. */}
              <Box
                sx={{
                  display: { xs: "flex", sm: "none" },
                  alignItems: "center",
                  flexWrap: "wrap",
                  gap: 1.5,
                  mt: 2,
                }}
              >
                {controls}
              </Box>
              <AssetSplit latest={latest} previous={previous} assets={assets} />
            </Paper>
            <InsightFeed insights={insights} loading={spending.loading} />
          </Box>
          <SpendingSection spending={spending} />
          <SectionHeading
            title="Your wealth"
            detail={`Recorded ${formatMonth(latest.month)}`}
            to="/history"
            action="History"
          />
          <WidgetGrid columns={{ medium: 2, wide: wealthTiles }}>
            {previous && <MoversWidget latest={latest} previous={previous} assets={assets} />}
            {wealthTiles - (previous ? 1 : 0) > 2 && (
              <HoldingsWidget latest={latest} previous={previous} />
            )}
            <GoalsWidget plan={plan} data={data} latest={latest} />
            <SavingsWidget data={data} />
          </WidgetGrid>
        </>
      )}
    </>
  );
}
