import { useState } from "react";
import type { ReactNode } from "react";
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
  LinearProgress,
  Paper,
  Stack,
  ToggleButton,
  ToggleButtonGroup,
  Typography,
} from "@mui/material";
import { Link } from "react-router";
import { formatGbp, formatMonth, pence } from "@wealth/domain";
import type { HistoryRange, Pence } from "@wealth/domain";
import type { AppData } from "../../lib/data";
import { api } from "../../lib/api";
import { PageHeading } from "../../components/PageHeading";
import { TimelineChart } from "../../components/charts/TimelineChart";
import { colors, historyPoints } from "../../components/charts/chartData";
import { AccountGroups } from "./AccountGroups";
import { AssetSplit } from "./AssetSplit";
import { OverviewCharts } from "./OverviewCharts";
import { UpdatePrompt } from "./UpdatePrompt";
import { ReserveCoverage } from "../reserves/ReserveCoverage";
import { formatSignedGbp } from "../../lib/money";
const rate = (value: number | null | undefined) =>
  value === null || value === undefined ? "—" : `${(value * 100).toFixed(1)}%`;
const money = (value: Pence | null | undefined) =>
  value === null || value === undefined ? "—" : formatGbp(value);
function Stat({ label, value }: { readonly label: string; readonly value: string }) {
  return (
    <Box sx={{ display: "flex", justifyContent: "space-between", gap: 2, py: 1 }}>
      <Typography color="text.secondary" sx={{ fontSize: 13 }}>
        {label}
      </Typography>
      <Typography sx={{ fontSize: 14, textAlign: "right", flexShrink: 0, whiteSpace: "nowrap" }}>
        {value}
      </Typography>
    </Box>
  );
}
// Goals sit side by side on a wide card and stack on a phone, with a rule between neighbours.
const goalBlock = {
  minWidth: 0,
  "&:not(:first-of-type)": {
    borderColor: "divider",
    borderTop: { xs: 1, md: 0 },
    borderLeft: { md: 1 },
    mt: { xs: 3, md: 0 },
    pt: { xs: 3, md: 0 },
    pl: { md: 4 },
  },
};
function Card({ title, children }: { readonly title?: string; readonly children: ReactNode }) {
  return (
    <Paper variant="outlined" component="section" sx={{ p: { xs: 2, sm: 3 }, minWidth: 0 }}>
      {title && (
        <Typography component="h2" sx={{ fontSize: 17, fontWeight: 550, mb: 1.5 }}>
          {title}
        </Typography>
      )}
      {children}
    </Paper>
  );
}
function Goal({
  label,
  value,
  target,
  arrival,
}: {
  readonly label: string;
  readonly value: Pence;
  readonly target: Pence;
  readonly arrival?: { reached: boolean; month: string | null } | null;
}) {
  return (
    <Box sx={goalBlock}>
      <Typography component="h3" sx={{ fontSize: 15, mb: 1.5 }}>
        {label}
      </Typography>
      <Typography sx={{ fontSize: 22 }}>
        {formatGbp(value)}{" "}
        <Box component="span" sx={{ fontSize: 13, color: "text.secondary" }}>
          / {formatGbp(target)}
        </Box>
      </Typography>
      <LinearProgress
        variant="determinate"
        value={target <= 0 ? 100 : Math.max(0, Math.min(100, (value / target) * 100))}
        aria-label={`${label} progress`}
        sx={{ my: 2 }}
      />
      <Typography color="text.secondary" sx={{ fontSize: 12 }}>
        {value >= target
          ? "Goal reached"
          : arrival?.month
            ? `Projected arrival: ${formatMonth(arrival.month as Parameters<typeof formatMonth>[0])}`
            : "No arrival estimate at the current saving rate."}
      </Typography>
    </Box>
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
  const visibleAssets = selectedAssets(assets);
  const totalLabel = assets.length === allAssets.length ? "Net worth" : "Selected net worth";
  const latest = data.snapshots.at(-1),
    previous = data.snapshots.at(-2);
  const summary = data.budgetSummary,
    projections = data.projections,
    plan = data.budget?.plan;
  const metric = data.metrics.at(-1)?.result;
  const currentTotal = latest ? selectedNetWorth(latest, assets) : pence(0);
  const previousTotal = previous ? selectedNetWorth(previous, assets) : pence(0);
  const changed = pence(currentTotal - previousTotal);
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
  const goalCount = [
    plan?.cashGoal !== null && plan?.cashGoal !== undefined,
    plan?.endOfYearGoal !== null && plan?.endOfYearGoal !== undefined,
    !!projections?.deposit,
  ].filter(Boolean).length;
  const goals = plan && goalCount > 0;
  return (
    <>
      <PageHeading title="Overview">
        <Typography color="text.secondary" sx={{ fontSize: 13 }}>
          {latest ? `Recorded ${formatMonth(latest.month)}` : formatMonth(data.currentMonth)}
        </Typography>
      </PageHeading>
      {saveAssets.isError && (
        <Alert severity="warning" sx={{ mb: 2 }}>
          Your asset selection couldn’t be saved. It will reset when you reload.
        </Alert>
      )}
      {!latest ? (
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
      ) : (
        <>
          <Paper variant="outlined" sx={{ px: { xs: 2, sm: 3.75 }, pt: { xs: 2.5, sm: 3.5 } }}>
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
              <Box sx={{ display: { xs: "none", sm: "flex" }, alignItems: "center", gap: 1.5 }}>
                {controls}
              </Box>
            </Box>
            <TimelineChart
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
          <UpdatePrompt data={data} onRecord={onRecord} />
          <AccountGroups latest={latest} previous={previous} assets={assets} />
          <Box sx={{ mt: 4 }}>
            <OverviewCharts
              data={data}
              range={range}
              extra={
                plan ? (
                  <ReserveCoverage plan={plan} snapshots={data.snapshots} settingsLink />
                ) : null
              }
            />
          </Box>
          <Box
            sx={{
              display: "grid",
              gridTemplateColumns: { xs: "minmax(0,1fr)", md: "repeat(2,minmax(0,1fr))" },
              gap: 3,
              alignItems: "start",
            }}
          >
            <Card title="Savings & spending">
              {metric?.status === "complete" ? (
                <>
                  <Typography color="text.secondary" sx={{ fontSize: 12, mb: 1 }}>
                    {new Date(metric.start).toLocaleDateString("en-GB", {
                      timeZone: "Europe/London",
                    })}{" "}
                    –{" "}
                    {new Date(metric.end).toLocaleDateString("en-GB", {
                      timeZone: "Europe/London",
                    })}
                  </Typography>
                  <Stat
                    label={
                      latest.historicalSavings?.assumedMonthlyIncome != null
                        ? "Assumed income + investment income"
                        : "Confirmed income + investment income"
                    }
                    value={formatGbp(metric.income)}
                  />
                  <Stat label="Saved, excluding pensions" value={formatGbp(metric.saved)} />
                  <Stat label="Inferred spending" value={formatGbp(metric.spending)} />
                  <Stat label="Savings rate" value={rate(metric.rate)} />
                </>
              ) : (
                <Typography color="text.secondary" sx={{ fontSize: 13 }}>
                  {metric?.reason ?? "Record two balance readings to calculate savings."}
                </Typography>
              )}
              {projections &&
                (projections.yearSaved !== null ||
                  projections.recentRate !== null ||
                  projections.averageSpending !== null) && (
                  <Box sx={{ borderTop: 1, borderColor: "divider", mt: 2, pt: 1 }}>
                    <Stat
                      label={`${data.currentMonth.slice(0, 4)} recorded savings`}
                      value={money(projections.yearSaved)}
                    />
                    <Stat label="Savings rate this year" value={rate(projections.yearRate)} />
                    <Stat label="Last three intervals" value={rate(projections.recentRate)} />
                    {projections.recentRate !== null && projections.previousRate !== null && (
                      <Stat
                        label="Change from previous three"
                        value={`${((projections.recentRate - projections.previousRate) * 100).toFixed(1)} percentage points`}
                      />
                    )}
                    <Stat
                      label="Inferred monthly spending: last six months"
                      value={money(projections.averageSpending)}
                    />
                    {summary && projections.averageSpending !== null && (
                      <Stat
                        label="Inferred spending versus plan"
                        value={formatSignedGbp(
                          pence(projections.averageSpending - summary.spending),
                        )}
                      />
                    )}
                  </Box>
                )}
            </Card>
            <Card title="Monthly budget">
              {summary ? (
                <>
                  <Stat label="Income" value={formatGbp(summary.income)} />
                  <Stat label="Planned spending" value={formatGbp(summary.spending)} />
                  <Stat
                    label="Available to save"
                    value={formatGbp(pence(summary.income - summary.spending))}
                  />
                  <Stat label="Surplus to cash" value={money(summary.cashAllocation)} />
                  <Stat
                    label="Surplus to investments"
                    value={money(summary.investmentAllocation)}
                  />
                  <Stat label="Emergency target" value={money(summary.emergency)} />
                </>
              ) : (
                <Button component={Link} to="/budget" variant="outlined">
                  Set up your budget
                </Button>
              )}
              {projections && projections.eligibleIntervals > 0 && (
                <Box sx={{ borderTop: 1, borderColor: "divider", mt: 2, pt: 2 }}>
                  <Typography component="h3" sx={{ fontSize: 15, mb: 0.5 }}>
                    Projection basis
                  </Typography>
                  <Stat label="Cash saved per month" value={money(projections.monthlyCash)} />
                  <Stat label="Total saved per month" value={money(projections.monthlySaved)} />
                  <Typography color="text.secondary" sx={{ fontSize: 12, mt: 1 }}>
                    {`${projections.eligibleIntervals} complete intervals covering ${Math.round(projections.coveredDays)} days, as of ${formatMonth(projections.asOf)}.`}
                  </Typography>
                </Box>
              )}
            </Card>
            {goals && (
              <Box sx={{ gridColumn: { md: "1 / -1" } }}>
                <Card title="Goals">
                  <Box
                    sx={{
                      display: "grid",
                      gridTemplateColumns: {
                        xs: "minmax(0,1fr)",
                        md: `repeat(${goalCount},minmax(0,1fr))`,
                      },
                      columnGap: 4,
                    }}
                  >
                    {plan.cashGoal !== null && plan.cashGoal !== undefined && (
                      <Goal
                        label="Cash savings goal"
                        value={latest.cash}
                        target={plan.cashGoal}
                        arrival={projections?.cashGoal ?? null}
                      />
                    )}
                    {plan.endOfYearGoal !== null && plan.endOfYearGoal !== undefined && (
                      <Box sx={goalBlock}>
                        <Typography component="h3" sx={{ fontSize: 15, mb: 1 }}>
                          Year-end cash: {data.currentMonth.slice(0, 4)}
                        </Typography>
                        <Stat label="Goal" value={formatGbp(plan.endOfYearGoal)} />
                        <Stat
                          label="Projected balance"
                          value={money(projections?.projectedYearEndCash)}
                        />
                        <Stat
                          label="Monthly cash saving needed"
                          value={money(
                            projections?.yearEndMonthlyGap === null ||
                              projections?.yearEndMonthlyGap === undefined
                              ? null
                              : pence(Math.max(0, projections.yearEndMonthlyGap)),
                          )}
                        />
                      </Box>
                    )}
                    {projections?.deposit && (
                      <Goal
                        label="House deposit"
                        value={projections.deposit.eligible}
                        target={projections.deposit.target}
                        arrival={projections.deposit.arrival}
                      />
                    )}
                  </Box>
                </Card>
              </Box>
            )}
          </Box>
        </>
      )}
    </>
  );
}
