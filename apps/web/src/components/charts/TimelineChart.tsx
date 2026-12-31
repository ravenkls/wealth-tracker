import { useId } from "react";
import { Box, Stack, Typography } from "@mui/material";
import {
  Area,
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
  type: "bar" | "line" | "area";
  stack?: string;
  signed?: boolean;
  dashed?: boolean;
}
// A shaded range between two keys of the points, with an optional dotted line through it. For
// something that is not a recorded value, so it has no dots and its tooltip reads as a range.
export interface ChartBand {
  low: string;
  high: string;
  middle?: string;
  name: string;
  color: string;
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
  zoom = false,
  axis = "left",
  band,
  marker,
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
  // Fit the axis to the values instead of starting it at zero, for a total that only drifts.
  readonly zoom?: boolean;
  // The side the value axis and its labels sit on.
  readonly axis?: "left" | "right";
  readonly band?: ChartBand | undefined;
  // A dashed line down from a label on the time axis, with a few words beside it.
  readonly marker?: { at: string; text: string } | undefined;
}) {
  const fillId = useId();
  if (!points.some((point) => series.some((item) => typeof point[item.key] === "number")))
    return <ChartEmpty>{empty}</ChartEmpty>;
  return (
    <>
      <Box sx={{ height, minWidth: 0 }}>
        <ResponsiveContainer width="100%" height="100%">
          <ComposedChart
            data={points}
            stackOffset="sign"
            margin={{ top: 12, bottom: 4, left: 8, right: 8, [axis]: 0 }}
            accessibilityLayer
          >
            <defs>
              {series
                .filter((item) => item.type === "area")
                .map((item) => (
                  <linearGradient key={item.key} id={fillId + item.key} x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor={item.color} stopOpacity={0.2} />
                    <stop offset="100%" stopColor={item.color} stopOpacity={0.01} />
                  </linearGradient>
                ))}
            </defs>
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
              orientation={axis}
              tick={axisTick}
              tickFormatter={(value) =>
                percent ? value + "%" : compactCurrencyMoney(Number(value), currency)
              }
              axisLine={false}
              tickLine={false}
              width={65}
              {...(zoom ? { domain: ["auto", "auto"] as const } : {})}
            />
            {!zoom && <ReferenceLine y={0} stroke="var(--chart-muted)" />}
            <Tooltip
              formatter={(value, name) =>
                // A range with no width is where the band leaves a recorded value: nothing to say.
                Array.isArray(value) && value[0] === value[1]
                  ? null
                  : [
                      Array.isArray(value)
                        ? // A trend is not known to the penny.
                          `${chartMoney(Number(value[0]), currency)} to ${chartMoney(Number(value[1]), currency)}`.replace(
                            /\.00\b/g,
                            "",
                          )
                        : percent
                          ? Number(value).toFixed(1) + "%"
                          : chartMoney(Number(value), currency),
                      name,
                    ]
              }
              labelFormatter={(label, payload) =>
                String(payload[0]?.payload[detailKey] ?? formatLabel(label))
              }
              contentStyle={tooltipStyle}
              itemStyle={{ color: "var(--chart-text)" }}
              cursor={{ stroke: "var(--chart-muted)", fill: "var(--chart-hover)" }}
            />
            {marker && (
              <ReferenceLine
                x={marker.at}
                stroke="var(--chart-muted)"
                strokeDasharray="3 4"
                label={{
                  value: marker.text,
                  position: "insideTopLeft",
                  fill: "var(--chart-muted)",
                  fontSize: 11.5,
                  offset: 8,
                }}
              />
            )}
            {band && (
              <Area
                name={band.name}
                dataKey={(point: TimePoint) =>
                  typeof point[band.low] === "number" ? [point[band.low], point[band.high]] : null
                }
                type="linear"
                stroke={band.color}
                strokeOpacity={0.4}
                strokeWidth={1}
                fill={band.color}
                fillOpacity={0.15}
                dot={false}
                activeDot={false}
                connectNulls
                isAnimationActive={false}
              />
            )}
            {band?.middle && (
              <Line
                dataKey={band.middle}
                type="linear"
                stroke={band.color}
                strokeOpacity={0.75}
                strokeWidth={2}
                strokeDasharray="2 6"
                strokeLinecap="round"
                dot={false}
                activeDot={false}
                tooltipType="none"
                connectNulls
                isAnimationActive={false}
              />
            )}
            {series.map((item) =>
              item.type === "bar" ? (
                <Bar
                  key={item.key}
                  name={item.name}
                  dataKey={item.key}
                  fill={item.color}
                  {...(item.stack
                    ? { stackId: item.stack, stroke: "var(--paper-bg)", strokeWidth: 1.5 }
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
              ) : item.type === "area" ? (
                <Area
                  key={item.key}
                  name={item.name}
                  dataKey={item.key}
                  type="linear"
                  stroke={item.color}
                  strokeWidth={2.25}
                  fill={`url(#${fillId + item.key})`}
                  dot={false}
                  activeDot={{
                    r: 4.5,
                    fill: item.color,
                    stroke: "var(--paper-bg)",
                    strokeWidth: 2.5,
                  }}
                  connectNulls
                  isAnimationActive={false}
                />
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
