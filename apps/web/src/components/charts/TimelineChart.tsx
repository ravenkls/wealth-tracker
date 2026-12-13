import { Box, Stack, Typography } from "@mui/material";
import {
  Bar,
  CartesianGrid,
  Cell,
  ComposedChart,
  Line,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import type { TimePoint } from "./chartData";
import { colors, shortMonth } from "./chartData";
import { axisTick, ChartEmpty, chartMoney, compactCurrencyMoney, tooltipStyle } from "./ChartFrame";
export interface ChartSeries {
  key: string;
  name: string;
  color: string;
  type: "bar" | "line";
  stack?: string;
  signed?: boolean;
  dashed?: boolean;
}
export function TimelineChart({
  points,
  currency = "GBP",
  formatLabel = shortMonth,
  showLegend = true,
  series,
  percent = false,
  detailKey = "detail",
  empty = "No recorded values in this range.",
  height = 280,
}: {
  readonly points: TimePoint[];
  readonly currency?: string;
  readonly showLegend?: boolean;
  readonly formatLabel?: (value: unknown) => string;
  readonly series: ChartSeries[];
  readonly percent?: boolean;
  readonly detailKey?: string;
  readonly empty?: string;
  readonly height?: number;
}) {
  if (!points.some((point) => series.some((item) => typeof point[item.key] === "number")))
    return <ChartEmpty>{empty}</ChartEmpty>;
  return (
    <>
      <Box sx={{ height, minWidth: 0 }}>
        <ResponsiveContainer width="100%" height="100%">
          <ComposedChart
            data={points}
            stackOffset="sign"
            margin={{ top: 12, right: 8, left: 0, bottom: 4 }}
            accessibilityLayer
          >
            <CartesianGrid vertical={false} stroke="var(--chart-grid)" strokeDasharray="3 5" />
            <XAxis
              dataKey="label"
              tick={axisTick}
              tickFormatter={formatLabel}
              axisLine={false}
              tickLine={false}
              minTickGap={28}
              interval="preserveStartEnd"
            />
            <YAxis
              tick={axisTick}
              tickFormatter={(value) =>
                percent ? value + "%" : compactCurrencyMoney(Number(value), currency)
              }
              axisLine={false}
              tickLine={false}
              width={65}
            />
            <ReferenceLine y={0} stroke="var(--chart-muted)" />
            <Tooltip
              formatter={(value, name) => [
                percent ? Number(value).toFixed(1) + "%" : chartMoney(Number(value), currency),
                name,
              ]}
              labelFormatter={(label, payload) =>
                String(payload[0]?.payload[detailKey] ?? formatLabel(label))
              }
              contentStyle={tooltipStyle}
              itemStyle={{ color: "var(--chart-text)" }}
              cursor={{ stroke: "var(--chart-muted)", fill: "var(--chart-hover)" }}
            />
            {series.map((item) =>
              item.type === "bar" ? (
                <Bar
                  key={item.key}
                  name={item.name}
                  dataKey={item.key}
                  fill={item.color}
                  {...(item.stack
                    ? { stackId: item.stack, stroke: "var(--chart-surface)", strokeWidth: 1.5 }
                    : { radius: [4, 4, 0, 0] as [number, number, number, number] })}
                  maxBarSize={28}
                  isAnimationActive={false}
                >
                  {item.signed &&
                    points.map((point) => (
                      <Cell
                        key={point.label}
                        fill={Number(point[item.key]) < 0 ? colors.negative : item.color}
                      />
                    ))}
                </Bar>
              ) : (
                <Line
                  key={item.key}
                  name={item.name}
                  dataKey={item.key}
                  type="linear"
                  stroke={item.color}
                  strokeWidth={2}
                  {...(item.dashed ? { strokeDasharray: "5 4" } : {})}
                  dot={{ r: 2, strokeWidth: 0, fill: item.color }}
                  connectNulls
                  isAnimationActive={false}
                />
              ),
            )}
          </ComposedChart>
        </ResponsiveContainer>
      </Box>
      {showLegend && (
        <Stack
          direction="row"
          sx={{ columnGap: 2, rowGap: 0.5, justifyContent: "center", flexWrap: "wrap", mt: 1 }}
        >
          {series.map((item) => (
            <Typography
              key={item.key}
              sx={{
                display: "flex",
                alignItems: "center",
                gap: 0.75,
                fontSize: 12,
                color: "text.secondary",
              }}
            >
              <Box
                component="span"
                aria-hidden
                sx={
                  item.type === "bar"
                    ? { width: 9, height: 9, borderRadius: "3px", bgcolor: item.color }
                    : {
                        width: 14,
                        borderTop: `2px ${item.dashed ? "dashed" : "solid"}`,
                        borderColor: item.color,
                      }
                }
              />
              {item.name}
            </Typography>
          ))}
        </Stack>
      )}
    </>
  );
}
