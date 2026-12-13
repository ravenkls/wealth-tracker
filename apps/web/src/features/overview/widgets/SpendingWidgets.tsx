import { useEffect, useState } from "react";
import { Box, ButtonBase, Chip, Tooltip as Hint, Typography } from "@mui/material";
import { Link } from "react-router";
import {
  Line,
  LineChart,
  ReferenceDot,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { liveBudgetAt } from "@wealth/domain";
import type { BudgetTracking, LiveBudget } from "@wealth/domain";
import { chartMoney, tooltipStyle } from "../../../components/charts/ChartFrame";
import { colors } from "../../../components/charts/chartData";
import { formatPounds } from "../../../lib/money";
import { categoryColour } from "../../analysis/categoryColours";
import { formatDate } from "../../analysis/highlights";
import { change } from "../../analysis/ledgerModel";
import type { Analysis, unusualTransactions } from "../../analysis/ledgerModel";
import type { RecurringPayment } from "../../analysis/recurring";
import { largestPayments, regularOutgoings, upcomingPayments } from "../dashboardModel";
import { Caption, Change, Figure, Meter, stack, Widget } from "./Widget";

const DAY = 86400000;
const percent = (value: number) => `${Math.round(Math.abs(value) * 100)}%`;
const row = {
  display: "flex",
  alignItems: "center",
  gap: 1.25,
  minWidth: 0,
  fontSize: 13,
} as const;
const dot = (colour: string) => ({
  width: 8,
  height: 8,
  borderRadius: "50%",
  bgcolor: colour,
  flexShrink: 0,
});

function Key({ colour, dashed, label }: { colour: string; dashed?: boolean; label: string }) {
  return (
    <Typography
      color="text.secondary"
      sx={{ display: "flex", alignItems: "center", gap: 0.75, fontSize: 12 }}
    >
      <Box
        component="span"
        aria-hidden
        sx={{ width: 14, borderTop: `2px ${dashed ? "dashed" : "solid"}`, borderColor: colour }}
      />
      {label}
    </Typography>
  );
}

// Spending so far against where a typical month would be by today.
export function PaceWidget({ analysis }: { readonly analysis: Analysis }) {
  const { current, comparison, partial, elapsed, baselineAverage, days, saved } = analysis;
  const difference = comparison ? change(current.moneyOut, comparison.moneyOut) : null;
  const projected =
    partial && comparison && baselineAverage
      ? current.moneyOut + Math.max(0, baselineAverage.moneyOut - comparison.moneyOut)
      : null;
  const today = days[elapsed - 1];
  return (
    <Widget title="Spending pace" to="/analysis" action="Analysis">
      <Figure value={formatPounds(current.moneyOut)} unit="spent so far" />
      <Box sx={{ mt: 0.5, minHeight: 20 }}>
        {difference === null ? (
          <Caption>No earlier months to compare with yet</Caption>
        ) : (
          <>
            <Change
              value={Math.abs(difference) < 0.02 ? 0 : difference}
              goodWhenUp={false}
              text={percent(difference)}
            />{" "}
            <Caption sx={{ display: "inline" }}>
              {partial ? `vs typical by day ${elapsed}` : "vs your 3-month average"}
            </Caption>
          </>
        )}
      </Box>
      <Box sx={{ height: 84, mt: 1.5, mx: -0.5 }}>
        <ResponsiveContainer width="100%" height="100%">
          <LineChart data={days} margin={{ top: 6, right: 8, left: 8, bottom: 2 }}>
            <XAxis dataKey="label" hide />
            <YAxis hide domain={[0, "auto"]} />
            <Tooltip
              formatter={(value, name) => [formatPounds(Number(value)), name]}
              labelFormatter={(label, payload) => String(payload[0]?.payload.detail ?? label)}
              contentStyle={tooltipStyle}
              itemStyle={{ color: "var(--chart-text)" }}
              cursor={{ stroke: "var(--chart-muted)" }}
            />
            {!!analysis.baselineMonths && (
              <Line
                name="Typical month"
                dataKey="typicalOut"
                type="linear"
                stroke="var(--chart-muted)"
                strokeWidth={1.5}
                strokeDasharray="4 4"
                dot={false}
                isAnimationActive={false}
              />
            )}
            <Line
              name="This month"
              dataKey="cumulativeOut"
              type="linear"
              stroke={colors.spending}
              strokeWidth={2}
              dot={false}
              isAnimationActive={false}
            />
            {today?.cumulativeOut != null && (
              <ReferenceDot
                x={today.label}
                y={today.cumulativeOut}
                r={4}
                fill={colors.spending}
                stroke="var(--chart-surface)"
                strokeWidth={2}
              />
            )}
          </LineChart>
        </ResponsiveContainer>
      </Box>
      <Box sx={{ display: "flex", gap: 2, mt: 0.5, mb: 1.25 }}>
        <Key colour={colors.spending} label="This month" />
        {!!analysis.baselineMonths && (
          <Key colour="var(--chart-muted)" dashed label="Typical month" />
        )}
      </Box>
      <Caption sx={{ mt: "auto" }}>
        {projected !== null && baselineAverage
          ? `On course for ${formatPounds(projected)} · a usual month is ${formatPounds(baselineAverage.moneyOut)}`
          : `${current.count.toLocaleString()} transactions this month`}
        {saved.amount > 0 && ` · ${formatPounds(saved.amount)} saved or invested isn’t counted`}
      </Caption>
    </Widget>
  );
}

function useNow(interval: number) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), interval);
    return () => clearInterval(timer);
  }, [interval]);
  return now;
}
function monthBounds(value: string) {
  const [year, month] = value.split("-").map(Number);
  return {
    start: new Date(year!, month! - 1, 1).getTime(),
    end: new Date(year!, month!, 1).getTime(),
  };
}

// The live budget at a glance: what has accrued and not been spent.
export function LeftToSpendWidget({
  live,
  month,
}: {
  readonly live: LiveBudget;
  readonly month: string;
}) {
  const now = useNow(60000);
  const { start, end } = monthBounds(month);
  const at = Math.min(Math.max(now, start), end);
  const { available, resumesAt } = liveBudgetAt(live, start, end, at);
  const remaining = live.budget - live.spent;
  const daysLeft = Math.max(1, Math.ceil((end - at) / DAY));
  const over = available < 0;
  return (
    <Widget title="Left to spend" to="/live" action="Live budget">
      <Figure
        value={formatPounds(Math.abs(available))}
        unit={over ? "over pace" : "free to spend now"}
        {...(over ? { colour: "error.main" } : {})}
      />
      <Caption sx={{ mt: 0.5, minHeight: 20 }}>
        {!over
          ? "Budget accrued so far this month, less what you’ve spent"
          : resumesAt !== null && resumesAt < end
            ? `Back on pace ${new Date(resumesAt).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" })}`
            : "Over until next month’s budget starts"}
      </Caption>
      <Box sx={{ mt: 2.5, mb: 1 }}>
        <Meter
          value={live.budget > 0 ? live.spent / live.budget : 1}
          marker={(at - start) / (end - start)}
          colour={live.spent > live.budget ? "error.main" : over ? "warning.main" : "primary.main"}
          label={`${formatPounds(live.spent)} spent of a ${formatPounds(live.budget)} budget`}
        />
      </Box>
      <Box sx={{ display: "flex", justifyContent: "space-between", gap: 1.5, mb: 1.5 }}>
        <Caption>
          <Box component="span" sx={{ color: "text.primary", fontWeight: 600 }}>
            {formatPounds(live.spent)}
          </Box>{" "}
          of {formatPounds(live.budget)}
        </Caption>
        <Caption>Marker is today</Caption>
      </Box>
      <Caption sx={{ mt: "auto" }}>
        {remaining > 0
          ? `${formatPounds(remaining / daysLeft)} a day keeps you inside budget for the ${daysLeft} ${daysLeft === 1 ? "day" : "days"} left`
          : `This month’s budget is used up, ${formatPounds(-remaining)} over`}
      </Caption>
    </Widget>
  );
}

const statuses = {
  "on-track": { label: "on pace", colour: "success.main" },
  ahead: { label: "ahead of pace", colour: "warning.main" },
  over: { label: "over budget", colour: "error.main" },
} as const;

// Which budget categories are behaving, and the ones that aren't.
export function BudgetHealthWidget({ tracking }: { readonly tracking: BudgetTracking }) {
  const tracked = tracking.categories.filter((category) => category.status !== "unlinked");
  const severity = (category: (typeof tracked)[number]) =>
    category.status === "over"
      ? 2e9 + category.spent - category.budget
      : category.status === "ahead"
        ? 1e9 + category.spent - category.allowance
        : 0;
  const flagged = tracked
    .filter((category) => category.status !== "on-track")
    .sort((a, b) => severity(b) - severity(a));
  return (
    <Widget title="Budget health" to="/analysis" action="Tracking">
      <Figure value={`${tracking.onTrack} of ${tracking.tracked}`} unit="categories on pace" />
      <Box sx={{ display: "flex", gap: "2px", height: 8, mt: 1.75, mb: 1.75 }}>
        {[...tracked]
          .sort((a, b) => severity(b) - severity(a) || b.budget - a.budget)
          .map((category) => {
            const status = statuses[category.status as keyof typeof statuses];
            return (
              <Hint
                key={category.name}
                title={`${category.name}: ${formatPounds(category.spent)} of ${formatPounds(category.budget)}, ${status.label}`}
              >
                <Box
                  sx={{
                    flex: `${Math.max(category.budget, 1)} 1 0`,
                    minWidth: 6,
                    borderRadius: 999,
                    bgcolor: status.colour,
                  }}
                />
              </Hint>
            );
          })}
      </Box>
      {flagged.length ? (
        <Box sx={stack(1)}>
          {flagged.slice(0, 3).map((category) => {
            const over = category.status === "over";
            return (
              <Box key={category.name} sx={row}>
                <Box aria-hidden sx={dot(statuses[category.status as "ahead" | "over"].colour)} />
                <Typography noWrap sx={{ fontSize: 13, fontWeight: 500, flex: 1, minWidth: 0 }}>
                  {category.name}
                </Typography>
                <Typography color="text.secondary" sx={{ fontSize: 12.5, whiteSpace: "nowrap" }}>
                  <Box component="span" sx={{ color: "text.primary", fontWeight: 600 }}>
                    {formatPounds(over ? category.spent - category.budget : category.spent)}
                  </Box>{" "}
                  {over ? "over" : `of ${formatPounds(category.budget)}`}
                </Typography>
              </Box>
            );
          })}
        </Box>
      ) : (
        <Caption>Nothing is running ahead of where you’d expect by today.</Caption>
      )}
      <Caption sx={{ mt: "auto", pt: 1.5 }}>
        {flagged.length > 3 ? `${flagged.length - 3} more ahead of pace · ` : ""}
        {formatPounds(tracking.unbudgeted)} spent outside your budget
      </Caption>
    </Widget>
  );
}

// Regular payments about to land, with what all of them cost a month.
export function ComingUpWidget({
  recurring,
  asOf,
}: {
  readonly recurring: readonly RecurringPayment[];
  readonly asOf: string;
}) {
  const upcoming = upcomingPayments(recurring, asOf, 14);
  const regular = regularOutgoings(recurring, asOf);
  const due = upcoming.rows.filter((payment) => payment.direction === "out").length;
  return (
    <Widget title="Coming up" to="/analysis?tab=recurring" action="Recurring">
      <Figure
        value={formatPounds(upcoming.moneyOut)}
        unit={`due in 14 days · ${due} ${due === 1 ? "payment" : "payments"}`}
      />
      {upcoming.rows.length ? (
        <Box sx={{ ...stack(1), mt: 1.75 }}>
          {upcoming.rows.slice(0, 4).map((payment) => (
            <Box key={payment.key} sx={row}>
              <Typography
                color="text.secondary"
                sx={{ fontSize: 12.5, width: 46, flexShrink: 0, whiteSpace: "nowrap" }}
              >
                {payment.next < asOf ? "Due" : formatDate(payment.next)}
              </Typography>
              <Box aria-hidden sx={dot(categoryColour(payment.categoryId))} />
              <Typography noWrap sx={{ fontSize: 13, fontWeight: 500, flex: 1, minWidth: 0 }}>
                {payment.merchant}
              </Typography>
              <Typography
                sx={{
                  fontSize: 13,
                  fontWeight: 600,
                  whiteSpace: "nowrap",
                  color: payment.direction === "in" ? "success.main" : "text.primary",
                }}
              >
                {payment.direction === "in" ? "+" : ""}
                {chartMoney(payment.amount)}
              </Typography>
            </Box>
          ))}
        </Box>
      ) : (
        <Caption sx={{ mt: 1.5 }}>No regular payments expected in the next two weeks.</Caption>
      )}
      <Caption sx={{ mt: "auto", pt: 1.5 }}>
        {upcoming.rows.length > 4 ? `${upcoming.rows.length - 4} more · ` : ""}
        {regular.count
          ? `${regular.count} regular ${regular.count === 1 ? "payment costs" : "payments cost"} ${formatPounds(regular.monthly)} a month`
          : "Regular payments appear once they repeat"}
        {regular.priceRises
          ? ` · ${regular.priceRises} recent price ${regular.priceRises === 1 ? "rise" : "rises"}`
          : ""}
      </Caption>
    </Widget>
  );
}

// This month's biggest categories, each against what is usual by now.
export function CategoriesWidget({ analysis }: { readonly analysis: Analysis }) {
  const rows = analysis.categories.filter((category) => category.spent > 0).slice(0, 6);
  const top = Math.max(
    1,
    ...rows.map((category) => Math.max(category.spent, category.baseline ?? 0)),
  );
  const hidden = analysis.categories.filter((category) => category.spent > 0).length - rows.length;
  return (
    <Widget title="Where it’s going" to="/analysis?tab=categories" action="Categories">
      {rows.length ? (
        <Box sx={{ ...stack(0.25), mx: -1 }}>
          {rows.map((category) => (
            <ButtonBase
              key={category.id}
              component={Link}
              to={`/analysis?tab=categories&category=${encodeURIComponent(category.id)}`}
              sx={{
                display: "block",
                textAlign: "left",
                px: 1,
                py: 0.9,
                borderRadius: "10px",
                "&:hover": { bgcolor: "action.hover" },
              }}
            >
              <Box sx={{ ...row, mb: 0.75 }}>
                <Box aria-hidden sx={dot(categoryColour(category.id))} />
                <Typography noWrap sx={{ fontSize: 13, fontWeight: 500, flex: 1, minWidth: 0 }}>
                  {category.name}
                </Typography>
                {category.change !== null && Math.abs(category.change) >= 0.02 && (
                  <Change
                    value={category.change}
                    goodWhenUp={false}
                    text={percent(category.change)}
                  />
                )}
                <Typography
                  sx={{
                    fontSize: 13,
                    fontWeight: 600,
                    whiteSpace: "nowrap",
                    minWidth: 62,
                    textAlign: "right",
                  }}
                >
                  {formatPounds(category.spent)}
                </Typography>
              </Box>
              <Meter
                value={category.spent / top}
                marker={category.baseline ? category.baseline / top : null}
                colour={categoryColour(category.id)}
                label={
                  category.baseline === null
                    ? `${formatPounds(category.spent)} spent`
                    : `${formatPounds(category.spent)} spent, usually ${formatPounds(category.baseline)} by now`
                }
              />
            </ButtonBase>
          ))}
        </Box>
      ) : (
        <Caption>No outgoings yet this month.</Caption>
      )}
      <Caption sx={{ mt: "auto", pt: 1.5 }}>
        {hidden > 0 ? `${hidden} more ${hidden === 1 ? "category" : "categories"} · ` : ""}
        {analysis.baselineMonths
          ? `The marker is your usual spend by ${analysis.partial ? `day ${analysis.elapsed}` : "month end"}`
          : "Comparisons appear after a full month of history"}
      </Caption>
    </Widget>
  );
}

// The handful of payments that shaped the month, flagged where one is out of character.
export function LargestPaymentsWidget({
  analysis,
  unusual,
  recurring,
}: {
  readonly analysis: Analysis;
  readonly unusual: ReturnType<typeof unusualTransactions>;
  readonly recurring: readonly RecurringPayment[];
}) {
  const payments = largestPayments(analysis, unusual, recurring, 6);
  const total = payments.reduce((sum, payment) => sum - payment.entry.amount, 0);
  return (
    <Widget title="Biggest payments" to="/analysis?tab=transactions" action="Transactions">
      {payments.length ? (
        <Box sx={{ ...stack(1.5), mt: 0.5 }}>
          {payments.map(({ entry, typical }) => (
            <Box key={entry.key} sx={row}>
              <Typography
                color="text.secondary"
                sx={{ fontSize: 12.5, width: 46, flexShrink: 0, whiteSpace: "nowrap" }}
              >
                {formatDate(entry.date)}
              </Typography>
              <Box aria-hidden sx={dot(categoryColour(entry.categoryId))} />
              <Box sx={{ flex: 1, minWidth: 0 }}>
                <Typography noWrap sx={{ fontSize: 13, fontWeight: 500 }}>
                  {entry.merchant}
                </Typography>
                <Typography noWrap color="text.secondary" sx={{ fontSize: 12 }}>
                  {entry.category ?? "Uncategorised"}
                </Typography>
              </Box>
              {typical !== null && (
                <Hint title={`Payments in this category are typically ${chartMoney(typical)}`}>
                  <Chip
                    size="small"
                    variant="outlined"
                    color="warning"
                    label="Unusual"
                    sx={{ height: 22, fontSize: 11.5 }}
                  />
                </Hint>
              )}
              <Typography sx={{ fontSize: 13, fontWeight: 600, whiteSpace: "nowrap" }}>
                {chartMoney(-entry.amount)}
              </Typography>
            </Box>
          ))}
        </Box>
      ) : (
        <Caption>No outgoings yet this month.</Caption>
      )}
      {!!payments.length && analysis.current.moneyOut > 0 && (
        <Caption sx={{ mt: "auto", pt: 1.5 }}>
          These {payments.length} are {percent(total / analysis.current.moneyOut)} of everything
          you’ve spent this month
        </Caption>
      )}
    </Widget>
  );
}
