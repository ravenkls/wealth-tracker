import { Box, Button, Tooltip as Hint, Typography } from "@mui/material";
import { Link } from "react-router";
import { Bar, BarChart, Cell, ReferenceLine, ResponsiveContainer, Tooltip, XAxis } from "recharts";
import { emergencyCoverage, formatMonth } from "@wealth/domain";
import type { BudgetPlan, Month, Pence, Snapshot } from "@wealth/domain";
import { tooltipStyle } from "../../../components/charts/ChartFrame";
import { colors, otherColor, palette } from "../../../components/charts/chartData";
import type { AppData } from "../../../lib/data";
import { formatPounds, formatSignedPounds } from "../../../lib/money";
import { accountMovers, holdings } from "../dashboardModel";
import type { AssetKind } from "../assetSelection";
import { Caption, Change, Figure, Meter, stack, Widget } from "./Widget";

const shortMonth = (value: Month) => formatMonth(value).split(" ")[0]!;
const rate = (value: number) => `${(value * 100).toFixed(1)}%`;
const row = { display: "flex", alignItems: "center", gap: 1.25, minWidth: 0 } as const;

// The accounts behind this month's change, so the full list needn't be read to find them.
export function MoversWidget({
  latest,
  previous,
  assets,
}: {
  readonly latest: Snapshot;
  readonly previous: Snapshot;
  readonly assets: readonly AssetKind[];
}) {
  const { movers, unchanged } = accountMovers(latest, previous, assets);
  const shown = movers.slice(0, 5);
  const largest = Math.max(1, ...shown.map((mover) => Math.abs(mover.change)));
  const rest = movers.length - shown.length;
  return (
    <Widget title="Biggest moves" to="/accounts" action="Accounts">
      {shown.length ? (
        <Box sx={{ ...stack(1.4), mt: 0.5 }}>
          {shown.map((mover) => (
            <Box key={mover.id}>
              <Box sx={{ ...row, mb: 0.6 }}>
                <Typography
                  sx={{ fontSize: 13, fontWeight: 500, minWidth: 0, overflowWrap: "anywhere" }}
                >
                  {mover.name}
                </Typography>
                <Typography noWrap color="text.secondary" sx={{ fontSize: 12, flexShrink: 0 }}>
                  {mover.note === "new" ? "New" : mover.note === "gone" ? "No longer recorded" : ""}
                </Typography>
                <Box sx={{ flex: 1 }} />
                <Change value={mover.change} text={formatPounds(Math.abs(mover.change))} />
              </Box>
              <Meter
                value={Math.abs(mover.change) / largest}
                colour={mover.change > 0 ? "success.main" : "error.main"}
                label={`${mover.name} ${mover.change > 0 ? "rose" : "fell"} by ${formatPounds(Math.abs(mover.change))}`}
              />
            </Box>
          ))}
        </Box>
      ) : (
        <Caption>
          {latest.source === "historical" || previous.source === "historical"
            ? "One of these months was entered as totals, so there are no accounts to compare."
            : "No account balance changed between these two snapshots."}
        </Caption>
      )}
      <Caption sx={{ mt: "auto", pt: 1.5 }}>
        {[
          `Since ${formatMonth(previous.month)}`,
          rest > 0 ? `${rest} smaller ${rest === 1 ? "move" : "moves"}` : null,
          unchanged > 0 ? `${unchanged} unchanged` : null,
        ]
          .filter(Boolean)
          .join(" · ")}
      </Caption>
    </Widget>
  );
}

const SLICES = 5;
// What the connected investments hold, and how prices have treated each since last month.
export function HoldingsWidget({
  latest,
  previous,
}: {
  readonly latest: Snapshot;
  readonly previous: Snapshot | undefined;
}) {
  const held = holdings(latest, previous);
  const top = held.rows.slice(0, SLICES);
  const rest = held.rows.slice(SLICES);
  const slices = [
    ...top.map((holding, index) => ({ ...holding, colour: palette[index]! })),
    ...(rest.length
      ? [
          {
            ticker: "other",
            kind: "position" as const,
            name: `${rest.length} more`,
            value: rest.reduce((sum, holding) => sum + holding.value, 0),
            share: rest.reduce((sum, holding) => sum + holding.share, 0),
            priceChange: null,
            colour: otherColor,
          },
        ]
      : []),
  ];
  return (
    <Widget title="Holdings" to="/accounts" action="Accounts">
      <Figure
        value={formatPounds(held.total)}
        unit={`in ${held.rows.length} ${held.rows.length === 1 ? "holding" : "holdings"}`}
      />
      <Box sx={{ mt: 0.5, minHeight: 20 }}>
        {held.priceMove !== null && previous ? (
          <>
            <Change
              value={Math.abs(held.priceMove) < 0.0005 ? 0 : held.priceMove}
              text={`${(Math.abs(held.priceMove) * 100).toFixed(1)}%`}
            />{" "}
            <Caption sx={{ display: "inline" }}>
              price movement since {shortMonth(previous.month)}
              {!!held.unpriced.length && ", priced holdings only"}
            </Caption>
          </>
        ) : (
          <Caption>
            {held.rows.some((holding) => holding.kind === "position")
              ? "Price movement appears after two snapshots"
              : "Recorded balances have no price movement"}
          </Caption>
        )}
      </Box>
      <Box aria-hidden sx={{ display: "flex", gap: "2px", height: 8, mt: 1.75, mb: 1.75 }}>
        {slices.map((slice) => (
          <Box
            key={slice.ticker}
            sx={{
              flex: `${slice.value} 1 0`,
              minWidth: 4,
              borderRadius: 999,
              bgcolor: slice.colour,
            }}
          />
        ))}
      </Box>
      <Box sx={stack(1.25)}>
        {slices.map((slice) => (
          <Box key={slice.ticker} sx={{ ...row, alignItems: "start" }}>
            <Box
              aria-hidden
              sx={{
                width: 8,
                height: 8,
                mt: 0.7,
                borderRadius: "50%",
                bgcolor: slice.colour,
                flexShrink: 0,
              }}
            />
            <Box sx={{ flex: 1, minWidth: 0 }}>
              <Typography noWrap title={slice.name} sx={{ fontSize: 13, fontWeight: 500 }}>
                {slice.name}
              </Typography>
              <Typography color="text.secondary" sx={{ fontSize: 12, mt: 0.1 }}>
                {Math.round(slice.share * 100)}% of holdings
                {slice.kind === "account" && " · recorded balance"}
                {slice.priceChange !== null && (
                  <>
                    {" · "}
                    <Change
                      value={Math.abs(slice.priceChange) < 0.0005 ? 0 : slice.priceChange}
                      text={`${(Math.abs(slice.priceChange) * 100).toFixed(1)}%`}
                    />
                  </>
                )}
              </Typography>
            </Box>
            <Typography sx={{ fontSize: 13, fontWeight: 600, whiteSpace: "nowrap" }}>
              {formatPounds(slice.value)}
            </Typography>
          </Box>
        ))}
      </Box>
    </Widget>
  );
}

function Goal({
  label,
  value,
  caption,
  progress,
}: {
  readonly label: string;
  readonly value: string;
  readonly caption: string;
  readonly progress: number | null;
}) {
  return (
    <Box>
      <Box
        sx={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", gap: 1.5 }}
      >
        <Typography noWrap sx={{ fontSize: 13, fontWeight: 500, minWidth: 0 }}>
          {label}
        </Typography>
        <Typography sx={{ fontSize: 13, fontWeight: 600, whiteSpace: "nowrap" }}>
          {value}
        </Typography>
      </Box>
      {progress !== null && (
        <Box sx={{ mt: 0.75 }}>
          <Meter
            value={progress}
            colour={progress >= 1 ? "success.main" : "primary.main"}
            label={`${label}: ${Math.round(Math.max(0, Math.min(1, progress)) * 100)}% of the way`}
          />
        </Box>
      )}
      <Caption sx={{ mt: 0.6 }}>{caption}</Caption>
    </Box>
  );
}
const arrivalText = (
  arrival: { reached: boolean; month: Month | null } | null | undefined,
  reached: boolean,
) =>
  reached || arrival?.reached
    ? "Goal reached"
    : arrival?.month
      ? `On course for ${formatMonth(arrival.month)}`
      : "No arrival date at your recent saving rate";

// Reserves and goals in one place: how covered you are and how far each target is.
export function GoalsWidget({
  plan,
  data,
  latest,
}: {
  readonly plan: BudgetPlan | null;
  readonly data: AppData;
  readonly latest: Snapshot;
}) {
  const projections = data.projections;
  if (!plan)
    return (
      <Widget title="Safety net & goals">
        <Caption sx={{ mb: 2 }}>
          A budget gives you an emergency target and savings goals to track here.
        </Caption>
        <Button component={Link} to="/budget/plan" variant="outlined" sx={{ alignSelf: "start" }}>
          Set up your budget
        </Button>
      </Widget>
    );
  const coverage = emergencyCoverage(plan, data.snapshots);
  const months = coverage.current?.months ?? null;
  const share = (value: Pence, target: Pence) => (target > 0 ? value / target : 1);
  return (
    <Widget title="Safety net & goals" to="/budget/plan" action="Budget plan">
      <Box sx={{ ...stack(2), mt: 0.5 }}>
        <Goal
          label="Emergency fund"
          value={
            months === null
              ? "—"
              : coverage.targetMonths === null
                ? `${months.toFixed(1)} months`
                : `${months.toFixed(1)} of ${coverage.targetMonths} months`
          }
          progress={
            months === null || coverage.targetMonths === null || coverage.targetMonths <= 0
              ? null
              : months / coverage.targetMonths
          }
          caption={
            coverage.configurationReason ??
            (months === null
              ? "The latest snapshot doesn’t include all your reserve accounts."
              : coverage.shortfall === null
                ? `${formatPounds(coverage.monthlyEssentials)} of essentials a month`
                : coverage.shortfall > 0
                  ? `${formatPounds(coverage.shortfall)} short at ${formatPounds(coverage.monthlyEssentials)} of essentials a month`
                  : "Reserve target met")
          }
        />
        {plan.cashGoal !== null && (
          <Goal
            label="Cash goal"
            value={`${formatPounds(latest.cash)} of ${formatPounds(plan.cashGoal)}`}
            progress={share(latest.cash, plan.cashGoal)}
            caption={arrivalText(projections?.cashGoal, latest.cash >= plan.cashGoal)}
          />
        )}
        {plan.endOfYearGoal !== null && (
          <Goal
            label={`Year-end cash ${data.currentMonth.slice(0, 4)}`}
            value={
              projections?.projectedYearEndCash == null
                ? `${formatPounds(latest.cash)} of ${formatPounds(plan.endOfYearGoal)}`
                : `${formatPounds(projections.projectedYearEndCash)} projected`
            }
            progress={share(projections?.projectedYearEndCash ?? latest.cash, plan.endOfYearGoal)}
            caption={
              projections?.yearEndMonthlyGap == null || projections.yearEndMonthlyGap <= 0
                ? `Goal ${formatPounds(plan.endOfYearGoal)}`
                : `Goal ${formatPounds(plan.endOfYearGoal)} · needs ${formatPounds(projections.yearEndMonthlyGap)} a month`
            }
          />
        )}
        {projections?.deposit && (
          <Goal
            label="House deposit"
            value={`${formatPounds(projections.deposit.eligible)} of ${formatPounds(projections.deposit.target)}`}
            progress={share(projections.deposit.eligible, projections.deposit.target)}
            caption={arrivalText(
              projections.deposit.arrival,
              projections.deposit.eligible >= projections.deposit.target,
            )}
          />
        )}
      </Box>
    </Widget>
  );
}

const interval = (start: string, end: string) =>
  [start, end]
    .map((value) =>
      new Date(value).toLocaleDateString("en-GB", {
        day: "numeric",
        month: "short",
        timeZone: "Europe/London",
      }),
    )
    .join(" to ");

// The year's savings rate, with what each recent reading added or took away.
export function SavingsWidget({ data }: { readonly data: AppData }) {
  const projections = data.projections;
  const year = data.currentMonth.slice(0, 4);
  const latest = data.metrics.at(-1)?.result;
  const readings = data.metrics
    .flatMap((entry) =>
      entry.result.status === "complete"
        ? [
            {
              label: entry.month,
              saved: entry.result.saved,
              detail: interval(entry.result.start, entry.result.end),
            },
          ]
        : [],
    )
    .slice(-8);
  const planned = data.budgetSummary?.plannedSavingsRate ?? null;
  if (!projections || (projections.yearSaved === null && !readings.length))
    return (
      <Widget title={`Savings in ${year}`} to="/history" action="History">
        <Caption>
          {latest?.status === "unavailable"
            ? latest.reason
            : "Record two balance readings with confirmed income to see what you’re saving."}
        </Caption>
      </Widget>
    );
  return (
    <Widget title={`Savings in ${year}`} to="/history" action="History">
      <Figure
        value={projections.yearRate === null ? "—" : rate(projections.yearRate)}
        unit="of income saved"
        {...(projections.yearRate !== null && projections.yearRate < 0
          ? { colour: "error.main" }
          : {})}
      />
      <Caption sx={{ mt: 0.5, minHeight: 20 }}>
        {projections.yearSaved === null
          ? "No completed readings this year"
          : `${formatSignedPounds(projections.yearSaved)} this year, excluding pensions`}
        {planned !== null ? ` · plan ${rate(planned)}` : ""}
      </Caption>
      {readings.length > 1 && (
        <>
          <Box sx={{ height: 84, mt: 1.5 }}>
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={readings} margin={{ top: 6, right: 4, left: 4, bottom: 2 }}>
                <XAxis dataKey="label" hide />
                <ReferenceLine y={0} stroke="var(--chart-muted)" />
                <Tooltip
                  formatter={(value) => [formatSignedPounds(Number(value)), "Saved"]}
                  labelFormatter={(label, payload) => String(payload[0]?.payload.detail ?? label)}
                  contentStyle={tooltipStyle}
                  itemStyle={{ color: "var(--chart-text)" }}
                  cursor={{ fill: "var(--chart-hover)" }}
                />
                <Bar
                  dataKey="saved"
                  maxBarSize={22}
                  radius={[4, 4, 0, 0]}
                  isAnimationActive={false}
                >
                  {readings.map((reading) => (
                    <Cell
                      key={reading.label}
                      fill={reading.saved < 0 ? colors.negative : colors.saved}
                    />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </Box>
          <Caption sx={{ mt: 0.5, mb: 1.25 }}>
            Saved between each of your last {readings.length} completed readings
          </Caption>
        </>
      )}
      <Caption sx={{ mt: "auto" }}>
        {projections.recentRate !== null
          ? `Last three readings ${rate(projections.recentRate)}${
              projections.previousRate !== null
                ? ` · the three before ${rate(projections.previousRate)}`
                : ""
            }`
          : "Rates appear once readings include income"}
        {latest?.status === "unavailable" && (
          <Hint title={latest.reason}>
            <Box component="span" tabIndex={0} sx={{ ml: 0.5, textDecoration: "underline dotted" }}>
              · latest reading not counted
            </Box>
          </Hint>
        )}
      </Caption>
    </Widget>
  );
}
