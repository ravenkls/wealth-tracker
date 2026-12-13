import { Box, Typography } from "@mui/material";
import { formatGbp, formatMonth, pence } from "@wealth/domain";
import type { Snapshot } from "@wealth/domain";
import { colors } from "../../components/charts/chartData";
import { formatSignedGbp } from "../../lib/money";
import { selectedAssets } from "./assetSelection";
import type { AssetKind } from "./assetSelection";

// One bar for how the total divides, then each part with its share and movement.
export function AssetSplit({
  latest,
  previous,
  assets,
}: {
  readonly latest: Snapshot;
  readonly previous: Snapshot | undefined;
  readonly assets: readonly AssetKind[];
}) {
  const parts = selectedAssets(assets).map((asset) => ({
    ...asset,
    value: latest[asset.field],
    change: previous ? pence(latest[asset.field] - previous[asset.field]) : null,
    color: colors[asset.key],
  }));
  // Only what you own takes up room on the bar; a net debt has no share to show.
  const owned = parts.reduce((total, part) => total + Math.max(0, part.value), 0);
  const share = (value: number) =>
    owned > 0 && value > 0 ? Math.round((value / owned) * 100) : null;
  return (
    <Box sx={{ borderTop: 1, borderColor: "divider", mt: 2, py: { xs: 2.5, sm: 3 } }}>
      {parts.length > 1 && owned > 0 && (
        <Box aria-hidden sx={{ display: "flex", gap: "2px", height: 8, mb: { xs: 1.5, sm: 3 } }}>
          {parts
            .filter((part) => part.value > 0)
            .map((part) => (
              <Box
                key={part.key}
                sx={{
                  flexGrow: part.value,
                  flexBasis: 0,
                  minWidth: 4,
                  borderRadius: 999,
                  bgcolor: part.color,
                }}
              />
            ))}
        </Box>
      )}
      <Box
        sx={{
          display: "grid",
          gridTemplateColumns: { xs: "minmax(0,1fr)", sm: `repeat(${parts.length},minmax(0,1fr))` },
          columnGap: 3,
        }}
      >
        {parts.map((part, index) => (
          <Box
            key={part.key}
            sx={{
              display: "grid",
              gridTemplateColumns: { xs: "minmax(0,1fr) auto", sm: "minmax(0,1fr)" },
              gridTemplateAreas: {
                xs: '"label value" "change value"',
                sm: '"label" "value" "change"',
              },
              alignItems: "center",
              columnGap: 2,
              py: { xs: 1.25, sm: 0 },
              borderTop: { xs: index ? 1 : 0, sm: 0 },
              borderColor: "divider",
            }}
          >
            <Typography
              color="text.secondary"
              sx={{
                gridArea: "label",
                fontSize: { xs: 14, sm: 12 },
                display: "flex",
                alignItems: "center",
                gap: 1,
              }}
            >
              <Box
                component="span"
                sx={{
                  width: 8,
                  height: 8,
                  borderRadius: "50%",
                  bgcolor: part.color,
                  flexShrink: 0,
                }}
              />
              <Box component="span" sx={{ color: { xs: "text.primary", sm: "inherit" } }}>
                {part.label}
              </Box>
              {share(part.value) !== null && (
                <Box component="span" sx={{ color: "var(--app-faint)" }}>
                  {share(part.value)}%
                </Box>
              )}
            </Typography>
            <Typography
              sx={{
                gridArea: "value",
                fontSize: { xs: 16, sm: 22 },
                fontWeight: { xs: 600, sm: 400 },
                mt: { sm: 1 },
                whiteSpace: "nowrap",
                fontVariantNumeric: "tabular-nums",
              }}
            >
              {formatGbp(part.value)}
            </Typography>
            {part.change !== null && previous && (
              <Typography
                color="text.secondary"
                sx={{
                  gridArea: "change",
                  fontSize: 12,
                  mt: { xs: 0.25, sm: 1 },
                  pl: { xs: 2, sm: 0 },
                }}
              >
                {part.change === 0 ? "No change" : formatSignedGbp(part.change)} since{" "}
                {/* The short month keeps this to one line beside the value on a phone. */}
                <Box component="span" sx={{ display: { xs: "inline", sm: "none" } }}>
                  {formatMonth(previous.month).slice(0, 3)}
                </Box>
                <Box component="span" sx={{ display: { xs: "none", sm: "inline" } }}>
                  {formatMonth(previous.month)}
                </Box>
              </Typography>
            )}
          </Box>
        ))}
      </Box>
    </Box>
  );
}
