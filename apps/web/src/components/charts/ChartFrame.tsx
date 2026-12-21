import { Box, Typography } from "@mui/material";
import type { ReactNode } from "react";
import { divided } from "../open";
// Charts side by side on a wide page, with a hairline between them.
export const chartGrid = { ...divided([{ from: 1200, columns: 2 }]), mb: 3 };
// A chart on the page: its name, what it shows, its controls, then the chart itself.
export function ChartFrame({
  title,
  subtitle,
  action,
  children,
  major = false,
}: {
  readonly title: string;
  readonly subtitle?: string;
  // A section of the page in its own right, rather than one chart among several.
  readonly major?: boolean;
  readonly action?: ReactNode;
  readonly children: ReactNode;
}) {
  return (
    <Box component="section" aria-label={title} sx={{ minWidth: 0 }}>
      <Box
        sx={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "start",
          gap: 2,
          mb: 2,
          minHeight: 52,
          flexWrap: "wrap",
        }}
      >
        <Box sx={{ flex: "1 1 0", minWidth: 180 }}>
          <Typography
            component="h2"
            sx={{ fontSize: major ? 20 : 17, fontWeight: 650, letterSpacing: "-.3px" }}
          >
            {title}
          </Typography>
          {subtitle && (
            <Typography color="text.secondary" sx={{ fontSize: 13, mt: 0.5 }}>
              {subtitle}
            </Typography>
          )}
        </Box>
        {action}
      </Box>
      {children}
    </Box>
  );
}
export function ChartEmpty({ children }: { readonly children: ReactNode }) {
  return (
    <Box sx={{ minHeight: { xs: 120, sm: 220 }, display: "grid", placeItems: "center", px: 2 }}>
      <Typography color="text.secondary" sx={{ fontSize: 13, textAlign: "center", maxWidth: 340 }}>
        {children}
      </Typography>
    </Box>
  );
}
export const tooltipStyle = {
  background: "var(--chart-surface)",
  border: "1px solid var(--chart-border)",
  borderRadius: 12,
  color: "var(--chart-text)",
  fontSize: 12,
  maxWidth: 280,
  boxShadow: "0 8px 24px #0004",
};
export const axisTick = { fill: "var(--chart-muted)", fontSize: 11 };
export const chartMoney = (value: number, currency = "GBP") =>
  new Intl.NumberFormat("en-GB", { style: "currency", currency }).format(value / 100);
export const compactCurrencyMoney = (value: number, currency: string) =>
  new Intl.NumberFormat("en-GB", {
    style: "currency",
    currency,
    notation: "compact",
    maximumFractionDigits: 1,
  }).format(value / 100);

export const compactMoney = (value: number) => compactCurrencyMoney(value, "GBP");
