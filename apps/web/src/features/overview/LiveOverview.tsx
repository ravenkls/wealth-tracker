import { useMemo, useState } from "react";
import { countedAssets, selectedNetWorth, filterNetWorthPoints } from "./assetSelection";
import { Alert, Box, Button, Stack, Typography } from "@mui/material";
import { useTheme } from "@mui/material/styles";
import { Link } from "react-router";
import { formatGbp, formatMonth, month, pence } from "@wealth/domain";
import type { HistoryRange } from "@wealth/domain";
import { hasTransactionFeed, type AppData } from "../../lib/data";
import { Icon } from "../../components/Icon";
import { BigMoney, divided, sectionRule } from "../../components/open";
import { PageHeading } from "../../components/PageHeading";
import { RangeControl } from "../../components/charts/RangeControl";
import { PensionSwitch } from "../../components/PensionSwitch";
import { SwitchPill } from "../../components/SwitchPill";
import { usePensions } from "../../app/PensionProvider";
import { TimelineChart } from "../../components/charts/TimelineChart";
import { historyPoints } from "../../components/charts/chartData";
import { daysInMonth } from "../analysis/ledgerModel";
import { AssetSplit } from "./AssetSplit";
import { BudgetStrip } from "./BudgetStrip";
import { holdings, upcomingPayments } from "./dashboardModel";
import { rankInsights, spendingInsights, wealthInsights } from "./insights";
import { trendView, type TrendHorizon } from "./trend";
import { TrendNote } from "./TrendNote";
import { UpdatePrompt } from "./UpdatePrompt";
import { useGeneratedInsights } from "./useGeneratedInsights";
import { useSpending } from "./useSpending";
import type { Spending } from "./useSpending";
import { InsightFeed } from "./widgets/InsightFeed";
import {
  BudgetHealthWidget,
  CategoriesWidget,
  ComingUpWidget,
  LargestPaymentsWidget,
  PaceWidget,
} from "./widgets/SpendingWidgets";
import { GoalsWidget, HoldingsWidget, MoversWidget, SavingsWidget } from "./widgets/WealthWidgets";
import { SectionHeading, WidgetGrid, WidgetSkeleton } from "./widgets/Widget";

// Spending this month, from the imported transactions: how fast, on what, and what's next.
function SpendingSection({ spending }: { readonly spending: Spending }) {
  const { analysis, recurring, unusual, live, tracking } = spending;
  if (!spending.enabled)
    return (
      <Box
        component="section"
        aria-label="Spending"
        sx={{
          ...sectionRule,
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          flexWrap: "wrap",
          gap: 2,
        }}
      >
        <Box sx={{ minWidth: 0 }}>
          <Typography component="h2" sx={{ fontSize: 17, fontWeight: 650 }}>
            See this month’s spending here
          </Typography>
          <Typography color="text.secondary" sx={{ fontSize: 13, mt: 0.5 }}>
            Connect a bank to add spending pace, budget health and upcoming payments.
          </Typography>
        </Box>
        <Button component={Link} to="/accounts" variant="outlined">
          Connect a bank
        </Button>
      </Box>
    );
  const tiles = 2 + (tracking ? 1 : 0);
  return (
    <>
      {live && <BudgetStrip all={live.all} />}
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
        <Typography color="text.secondary" sx={{ fontSize: 13 }}>
          No transactions have been imported yet. Spending appears here once the first import
          finishes.
        </Typography>
      ) : !analysis || !recurring || !unusual ? (
        <WidgetGrid columns={{ medium: 2, wide: 3 }} at={{ medium: 560, wide: 900 }}>
          {["Spending pace", "Budget health", "Coming up"].map((title) => (
            <WidgetSkeleton key={title} title={title} />
          ))}
        </WidgetGrid>
      ) : (
        <>
          <WidgetGrid columns={{ medium: 2, wide: tiles }} at={{ medium: 560, wide: 900 }}>
            <PaceWidget analysis={analysis} />
            {tracking && <BudgetHealthWidget tracking={tracking} />}
            <ComingUpWidget recurring={recurring} asOf={analysis.window.asOf} />
          </WidgetGrid>
          <WidgetGrid
            columns={{ medium: 2, wide: 2 }}
            at={{ medium: 760, wide: 1080 }}
            sx={sectionRule}
          >
            <CategoriesWidget analysis={analysis} />
            <LargestPaymentsWidget analysis={analysis} unusual={unusual} recurring={recurring} />
          </WidgetGrid>
        </>
      )}
    </>
  );
}

const trendKey = "wealth-net-worth-trend";

export function LiveOverview({
  data,
  onRecord,
}: {
  readonly data: AppData;
  readonly onRecord: () => void;
}) {
  const [range, setRange] = useState<HistoryRange>("1Y");
  const pensions = usePensions();
  const includePensions = pensions.include;
  const assets = countedAssets(includePensions);
  const spending = useSpending(data, hasTransactionFeed(data));
  const accent = useTheme().palette.primary.main;
  const totalLabel = pensions.include ? "Net worth" : "Net worth excluding pensions";
  const latest = data.snapshots.at(-1),
    previous = data.snapshots.at(-2);
  const plan = data.budget?.plan ?? null;
  const currentTotal = latest ? selectedNetWorth(latest, assets) : pence(0);
  const previousTotal = previous ? selectedNetWorth(previous, assets) : pence(0);
  const changed = pence(currentTotal - previousTotal);
  const generated = useGeneratedInsights();
  // The fixed checks stand in until Gemini has written something.
  const checked = useMemo(
    () =>
      rankInsights([
        ...wealthInsights({
          snapshots: data.snapshots,
          assets: countedAssets(includePensions),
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
      includePensions,
      plan,
      spending.analysis,
      spending.highlights,
      spending.recurring,
      spending.tracking,
    ],
  );
  // The chart carries on along the trend unless it has been switched off on this device.
  const [trendOn, setTrendOn] = useState(() => localStorage.getItem(trendKey) !== "off");
  const [horizon, setHorizon] = useState<TrendHorizon>(12);
  const { points, trend } = useMemo(() => {
    const within = (span: HistoryRange) =>
      filterNetWorthPoints(
        historyPoints(data.snapshots, span, data.currentMonth),
        countedAssets(includePensions),
      );
    const points = within(range);
    const totals = within("All").flatMap((point) =>
      typeof point.total === "number" ? [{ month: month(point.label), total: point.total }] : [],
    );
    // A horizon the history cannot support falls back to the longest it can.
    const reach = trendView(points, totals, 6)?.horizons.at(-1)?.months ?? 6;
    return { points, trend: trendView(points, totals, horizon <= reach ? horizon : reach) };
  }, [data.snapshots, data.currentMonth, includePensions, range, horizon]);
  const shown = trendOn ? trend : null;
  const controls = latest && (
    <>
      <RangeControl value={range} onChange={setRange} />
      <PensionSwitch />
      {trend && (
        <SwitchPill
          label="Trend"
          checked={trendOn}
          onChange={(next) => {
            localStorage.setItem(trendKey, next ? "on" : "off");
            setTrendOn(next);
          }}
        />
      )}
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
        ) : latest ? (
          <UpdatePrompt data={data} onRecord={onRecord} />
        ) : (
          <Typography color="text.secondary" sx={{ fontSize: 13 }}>
            {formatMonth(data.currentMonth)}
          </Typography>
        )}
      </PageHeading>
      {!latest ? (
        <>
          <Box component="section" aria-label="Getting started" sx={{ maxWidth: 560 }}>
            <Typography
              component="h2"
              sx={{ fontSize: { xs: 28, sm: 34 }, fontWeight: 600, letterSpacing: "-1px", mb: 1 }}
            >
              Record your starting point
            </Typography>
            <Typography color="text.secondary" sx={{ fontSize: 15, mb: 3 }}>
              Add your accounts, then save this month’s balances.
            </Typography>
            <Stack direction="row" spacing={1.5}>
              <Button variant="contained" onClick={onRecord}>
                Record snapshot
              </Button>
              <Button component={Link} to="/accounts" variant="outlined">
                Add accounts
              </Button>
            </Stack>
          </Box>
          <SpendingSection spending={spending} />
        </>
      ) : (
        <>
          <Box
            sx={divided(
              [{ from: 1200, columns: 2, template: "minmax(0,1.85fr) minmax(300px,1fr)" }],
              { gapX: 80, gapY: 64 },
            )}
          >
            <Box component="section" aria-label={totalLabel} sx={{ minWidth: 0 }}>
              <Box
                sx={{
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "start",
                  flexWrap: "wrap",
                  gap: 2,
                  mb: { xs: 2, sm: 3 },
                }}
              >
                <Box sx={{ minWidth: 0, display: "grid", gap: 1.25 }}>
                  <Typography component="h2" color="text.secondary" sx={{ fontSize: 13 }}>
                    {totalLabel}
                  </Typography>
                  <BigMoney value={formatGbp(currentTotal)} size={76} />
                  {previous && (
                    <Typography
                      component="div"
                      sx={{
                        display: "flex",
                        alignItems: "center",
                        flexWrap: "wrap",
                        columnGap: 1,
                        fontSize: 14,
                      }}
                    >
                      <Box
                        component="span"
                        sx={{
                          fontWeight: 650,
                          whiteSpace: "nowrap",
                          color:
                            changed === 0
                              ? "text.secondary"
                              : changed > 0
                                ? "success.main"
                                : "error.main",
                        }}
                      >
                        {changed === 0 ? "→" : changed > 0 ? "▲" : "▼"}{" "}
                        {formatGbp(pence(Math.abs(changed)))}
                        {previousTotal > 0
                          ? ` · ${Math.abs((changed / previousTotal) * 100).toFixed(1)}%`
                          : ""}
                      </Box>
                      <Box component="span" sx={{ color: "text.secondary" }}>
                        {changed === 0 ? "no change " : changed > 0 ? "up " : "down "}
                        since {formatMonth(previous.month)}
                      </Box>
                    </Typography>
                  )}
                </Box>
                <Box
                  sx={{
                    display: { xs: "none", sm: "flex" },
                    alignItems: "center",
                    flexWrap: "wrap",
                    justifyContent: "flex-end",
                    gap: "4px 20px",
                  }}
                >
                  {controls}
                </Box>
              </Box>
              {/* On a phone the chart runs to the edges of the screen. */}
              <Box sx={{ mx: { xs: -1, sm: 0 } }}>
                <TimelineChart
                  height={250}
                  zoom
                  axis="right"
                  showLegend={false}
                  points={shown?.points ?? points}
                  series={[{ key: "total", name: totalLabel, color: accent, type: "area" }]}
                  band={
                    shown
                      ? {
                          low: "trendLow",
                          high: "trendHigh",
                          middle: "trendMiddle",
                          name: "Trend range",
                          color: accent,
                        }
                      : undefined
                  }
                  marker={shown?.marker ?? undefined}
                />
              </Box>
              {/* On a phone the range and pensions choice sit under the chart they change. */}
              <Box
                sx={{
                  display: { xs: "flex", sm: "none" },
                  alignItems: "center",
                  justifyContent: "space-between",
                  flexWrap: "wrap",
                  gap: 1.5,
                  mt: 1.5,
                }}
              >
                {controls}
              </Box>
              {shown && (
                <TrendNote
                  view={shown}
                  horizon={shown.horizons.some((option) => option.months === horizon) ? horizon : 6}
                  onHorizon={setHorizon}
                />
              )}
              <AssetSplit latest={latest} previous={previous} assets={assets} />
            </Box>
            <InsightFeed
              insights={generated.insights ?? checked}
              loading={!generated.insights && spending.loading}
              generated={generated}
            />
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
