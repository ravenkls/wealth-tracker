import { Box, ToggleButton, ToggleButtonGroup, Typography } from "@mui/material";
import type { TrendHorizon, TrendView } from "./trend";

// The words under the net worth chart while it carries on along the trend: the range it
// reaches, how far ahead to look, and what the range is made from.
export function TrendNote({
  view,
  horizon,
  onHorizon,
}: {
  readonly view: TrendView;
  readonly horizon: TrendHorizon;
  readonly onHorizon: (horizon: TrendHorizon) => void;
}) {
  return (
    <Box
      component="section"
      aria-label="Net worth trend"
      sx={{
        mt: { xs: 2, sm: 2.5 },
        display: "flex",
        flexWrap: "wrap",
        alignItems: "flex-start",
        gap: "14px 28px",
      }}
    >
      <Box sx={{ flex: "1 1 240px", minWidth: 0 }}>
        <Typography color="text.secondary" sx={{ fontSize: 12.5, textWrap: "pretty" }}>
          {view.heading}
        </Typography>
        <Typography sx={{ mt: 0.25, fontSize: 24, fontWeight: 600, letterSpacing: "-.6px" }}>
          {view.range}
        </Typography>
        {view.milestone && (
          <Typography color="text.secondary" sx={{ mt: 0.25, fontSize: 12.5, textWrap: "pretty" }}>
            {view.milestone}
          </Typography>
        )}
        {view.horizons.length > 1 && (
          <ToggleButtonGroup
            exclusive
            size="small"
            value={horizon}
            onChange={(_, next: TrendHorizon | null) => next && onHorizon(next)}
            aria-label="How far ahead the trend looks"
            sx={{ mt: 1.25 }}
          >
            {view.horizons.map((option) => (
              <ToggleButton key={option.months} value={option.months}>
                {option.label}
              </ToggleButton>
            ))}
          </ToggleButtonGroup>
        )}
      </Box>
      <Typography
        color="text.secondary"
        sx={{
          flex: "1.4 1 260px",
          minWidth: 0,
          fontSize: 12.5,
          lineHeight: 1.55,
          textWrap: "pretty",
        }}
      >
        {view.explain}
      </Typography>
    </Box>
  );
}
