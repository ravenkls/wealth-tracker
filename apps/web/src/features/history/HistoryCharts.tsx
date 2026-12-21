import { useState } from "react";
import { Box, ToggleButton, ToggleButtonGroup, Typography } from "@mui/material";
import { formatGbp, formatMonth, month, pence } from "@wealth/domain";
import type { HistoryRange } from "@wealth/domain";
import { ChartFrame } from "../../components/charts/ChartFrame";
import { BigMoney, divided } from "../../components/open";
import { TimelineChart } from "../../components/charts/TimelineChart";
import { RangeControl } from "../../components/charts/RangeControl";
import { colors, historyPoints, savingsPoints } from "../../components/charts/chartData";
import type { AppData } from "../../lib/data";
import { PensionSwitch } from "../../components/PensionSwitch";
import { usePensions } from "../../app/PensionProvider";
const components = [
  { key: "cash", name: "Cash", color: colors.cash },
  { key: "investments", name: "Investments", color: colors.investments },
  { key: "pensions", name: "Pensions", color: colors.pensions },
];
export function HistoryCharts({ data }: { readonly data: AppData }) {
  const [range, setRange] = useState<HistoryRange>("1Y"),
    [selected, setSelected] = useState(["cash", "investments", "pensions"]);
  const pensions = usePensions();
  // With pensions left out app-wide there is no pension line to offer, and changes ignore them.
  const offered = components.filter((item) => pensions.include || item.key !== "pensions");
  const points = historyPoints(data.snapshots, range, data.currentMonth, pensions.include);
  const savings = savingsPoints(data, range);
  // Where the range starts and ends, from the months in it that were recorded.
  const recorded = points.flatMap((point) =>
    typeof point.total === "number" ? [{ month: point.label, total: point.total }] : [],
  );
  const first = recorded[0],
    last = recorded.at(-1);
  const gained = first && last && first !== last ? last.total - first.total : null;
  const saved = savings.flatMap((point) =>
    typeof point.saved === "number" && first && point.label > first.month ? [point.saved] : [],
  );
  const savedTotal = saved.reduce((sum, value) => sum + value, 0);
  return (
    <>
      <Box
        component="section"
        aria-label="Over this range"
        sx={{
          display: "flex",
          alignItems: "flex-end",
          flexWrap: "wrap",
          gap: "20px 56px",
          mb: { xs: 5, md: 7 },
        }}
      >
        {last && (
          <Box sx={{ display: "grid", gap: 1.25 }}>
            <Typography color="text.secondary" sx={{ fontSize: 13 }}>
              Net worth{pensions.include ? "" : " excluding pensions"},{" "}
              {formatMonth(month(last.month))}
            </Typography>
            <BigMoney value={formatGbp(pence(last.total))} size={64} />
          </Box>
        )}
        {gained !== null && first && (
          <Box sx={{ pb: 0.75 }}>
            <Typography
              sx={{
                fontSize: 20,
                fontWeight: 600,
                letterSpacing: "-.4px",
                color: gained === 0 ? "text.primary" : gained > 0 ? "success.main" : "error.main",
              }}
            >
              {gained === 0 ? "→" : gained > 0 ? "▲" : "▼"} {formatGbp(pence(Math.abs(gained)))}
            </Typography>
            <Typography color="text.secondary" sx={{ fontSize: 13, mt: 0.5 }}>
              {gained === 0 ? "no change" : gained > 0 ? "up" : "down"} since{" "}
              {formatMonth(month(first.month))}
            </Typography>
          </Box>
        )}
        {saved.length > 0 && (
          <Box sx={{ pb: 0.75 }}>
            <Typography sx={{ fontSize: 20, fontWeight: 600, letterSpacing: "-.4px" }}>
              {formatGbp(pence(savedTotal))}
            </Typography>
            <Typography color="text.secondary" sx={{ fontSize: 13, mt: 0.5 }}>
              saved between readings in that time, excluding pensions
            </Typography>
          </Box>
        )}
        <Box
          sx={{
            ml: "auto",
            display: "flex",
            alignItems: "center",
            flexWrap: "wrap",
            gap: "4px 20px",
          }}
        >
          <RangeControl value={range} onChange={setRange} />
          <PensionSwitch />
        </Box>
      </Box>
      <Box sx={divided([{ from: 1200, columns: 2, template: "minmax(0,1.5fr) minmax(0,1fr)" }])}>
        <ChartFrame
          title="Balance history"
          action={
            <ToggleButtonGroup
              size="small"
              value={selected}
              aria-label="Balance series"
              onChange={(_, next: string[]) => {
                if (next.length) setSelected(next);
              }}
              sx={{ flexWrap: "wrap" }}
            >
              {offered.map((item) => (
                <ToggleButton key={item.key} value={item.key} sx={{ gap: 0.75 }}>
                  <Box
                    component="span"
                    aria-hidden
                    sx={{ width: 8, height: 8, borderRadius: "50%", bgcolor: item.color }}
                  />
                  {item.name}
                </ToggleButton>
              ))}
            </ToggleButtonGroup>
          }
        >
          <TimelineChart
            points={points}
            series={(offered.some((item) => selected.includes(item.key))
              ? offered.filter((item) => selected.includes(item.key))
              : offered
            ).map((item) => ({ ...item, type: "line" }))}
          />
        </ChartFrame>
        <ChartFrame
          title="Change between readings"
          subtitle={
            "Compared with the previous saved month, including gaps" +
            (pensions.include ? "" : ", excluding pensions")
          }
        >
          <TimelineChart
            points={points.map((point) => ({ ...point, detail: String(point.changeDetail) }))}
            series={[
              {
                key: "change",
                name: "Net-worth change",
                type: "bar",
                color: colors.saved,
                signed: true,
              },
            ]}
            empty="Save at least two months to compare changes."
          />
        </ChartFrame>
        {savings.some((point) => point.saved !== null) && (
          <>
            <ChartFrame
              title="Saved between readings"
              subtitle="Reading intervals, shown in the ending snapshot month, excluding pensions"
            >
              <TimelineChart
                points={savings}
                series={[
                  { key: "saved", name: "Saved", color: colors.saved, type: "bar", signed: true },
                ]}
              />
            </ChartFrame>
            <ChartFrame
              title="Savings rate"
              subtitle="Savings as a share of income between readings"
            >
              <TimelineChart
                points={savings}
                percent
                series={[
                  { key: "rate", name: "Savings rate", color: colors.investments, type: "line" },
                ]}
                empty="No positive-income intervals in this range."
              />
            </ChartFrame>
          </>
        )}
      </Box>
    </>
  );
}
