import { useState } from "react";
import { Box, ToggleButton, ToggleButtonGroup } from "@mui/material";
import type { HistoryRange } from "@wealth/domain";
import { ChartFrame, chartGrid } from "../../components/charts/ChartFrame";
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
  return (
    <>
      <Box
        sx={{
          display: "flex",
          justifyContent: "flex-end",
          alignItems: "center",
          flexWrap: "wrap",
          gap: 1.5,
          mb: 2,
        }}
      >
        <PensionSwitch />
        <RangeControl value={range} onChange={setRange} />
      </Box>
      <Box sx={chartGrid}>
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
          title="Change between snapshots"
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
