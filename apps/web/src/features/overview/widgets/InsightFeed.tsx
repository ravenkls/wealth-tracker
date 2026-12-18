import { useState } from "react";
import {
  Box,
  Button,
  ButtonBase,
  CircularProgress,
  Paper,
  Skeleton,
  Typography,
  useMediaQuery,
} from "@mui/material";
import { Link } from "react-router";
import { Icon } from "../../../components/Icon";
import type { Insight } from "../insights";
import type { GeneratedInsights } from "../useGeneratedInsights";
import { screenReaderOnly } from "./Widget";

const tones = {
  good: { icon: "check", colour: "success.main", soft: "var(--app-pos-soft)", label: "Good news" },
  bad: {
    icon: "warning",
    colour: "error.main",
    soft: "var(--app-neg-soft)",
    label: "Needs a look",
  },
  neutral: { icon: "note", colour: "primary.main", soft: "var(--app-accent-soft)", label: "Note" },
} as const;

// The few things most worth knowing right now, each a link to the numbers behind it.
export function InsightFeed({
  insights,
  loading,
  generated,
}: {
  readonly insights: readonly Insight[];
  // Spending insights are still on their way.
  readonly loading: boolean;
  readonly generated: GeneratedInsights;
}) {
  const [expanded, setExpanded] = useState(false);
  // Beside the hero there is room for six; stacked on a phone, four keeps the widgets in reach.
  const limit = useMediaQuery("(min-width: 1200px)") ? 6 : 4;
  const shown = expanded ? insights : insights.slice(0, limit);
  return (
    <Paper
      variant="outlined"
      component="section"
      aria-label="Worth knowing"
      sx={{ minWidth: 0, display: "flex", flexDirection: "column", py: { xs: 2, sm: 2.5 } }}
    >
      <Box
        sx={{
          display: "flex",
          alignItems: "baseline",
          justifyContent: "space-between",
          gap: 1.5,
          px: { xs: 2, sm: 2.5 },
          mb: 1,
        }}
      >
        <Typography component="h2" sx={{ fontSize: 17, fontWeight: 600 }}>
          Worth knowing
        </Typography>
        {!!insights.length && (
          <Typography color="text.secondary" sx={{ fontSize: 12.5 }}>
            {insights.length} {insights.length === 1 ? "insight" : "insights"}
          </Typography>
        )}
      </Box>
      {!insights.length && !loading ? (
        <Typography color="text.secondary" sx={{ fontSize: 13, px: { xs: 2, sm: 2.5 }, py: 1 }}>
          Nothing stands out right now. Insights appear here as your balances and transactions
          change.
        </Typography>
      ) : (
        <Box component="ul" sx={{ listStyle: "none", m: 0, p: 0, px: { xs: 1, sm: 1.25 } }}>
          {shown.map((insight) => {
            const tone = tones[insight.tone];
            return (
              <Box component="li" key={insight.id}>
                <ButtonBase
                  component={Link}
                  to={insight.to}
                  sx={{
                    width: "100%",
                    display: "flex",
                    alignItems: "start",
                    gap: 1.5,
                    textAlign: "left",
                    px: { xs: 1, sm: 1.25 },
                    py: 1.1,
                    borderRadius: "12px",
                    transition: "background-color .15s",
                    "&:hover": { bgcolor: "action.hover" },
                  }}
                >
                  <Box
                    aria-hidden
                    sx={{
                      width: 28,
                      height: 28,
                      mt: 0.25,
                      borderRadius: "50%",
                      display: "grid",
                      placeItems: "center",
                      flexShrink: 0,
                      color: tone.colour,
                      bgcolor: tone.soft,
                    }}
                  >
                    <Icon name={tone.icon} size={15} width={2} />
                  </Box>
                  <Box sx={{ flex: 1, minWidth: 0 }}>
                    <Typography sx={{ fontSize: 14, fontWeight: 600, lineHeight: 1.35 }}>
                      <Box component="span" sx={screenReaderOnly}>
                        {tone.label}:{" "}
                      </Box>
                      {insight.title}
                    </Typography>
                    <Typography
                      color="text.secondary"
                      sx={{ fontSize: 12.5, lineHeight: 1.45, mt: 0.25 }}
                    >
                      {insight.detail}
                    </Typography>
                  </Box>
                  <Box
                    aria-hidden
                    sx={{ color: "var(--app-faint)", display: "grid", mt: 0.75, flexShrink: 0 }}
                  >
                    <Icon name="chevron" size={14} width={2} />
                  </Box>
                </ButtonBase>
              </Box>
            );
          })}
          {loading &&
            Array.from({ length: insights.length ? 2 : 4 }, (_, index) => (
              <Box
                component="li"
                key={index}
                aria-hidden
                sx={{ display: "flex", gap: 1.5, px: { xs: 1, sm: 1.25 }, py: 1.1 }}
              >
                <Skeleton variant="circular" width={28} height={28} sx={{ flexShrink: 0 }} />
                <Box sx={{ flex: 1 }}>
                  <Skeleton width="70%" height={20} />
                  <Skeleton width="90%" height={18} />
                </Box>
              </Box>
            ))}
        </Box>
      )}
      {loading && (
        <Typography
          component="output"
          color="text.secondary"
          sx={{ fontSize: 12, px: { xs: 2, sm: 2.5 }, mt: 0.5 }}
        >
          Reading your transactions…
        </Typography>
      )}
      {insights.length > limit && (
        <Box sx={{ px: { xs: 1.25, sm: 1.75 }, pt: 0.5 }}>
          <Button size="small" onClick={() => setExpanded(!expanded)} aria-expanded={expanded}>
            {expanded ? "Show fewer" : `Show all ${insights.length}`}
          </Button>
        </Box>
      )}
      {generated.available && (
        <Box
          sx={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            flexWrap: "wrap",
            gap: 1,
            mt: "auto",
            pt: 1.5,
            pl: { xs: 2, sm: 2.5 },
            pr: { xs: 1.25, sm: 1.75 },
          }}
        >
          <Typography
            component={generated.generating ? "output" : "p"}
            color={generated.error && !generated.generating ? "error" : "text.secondary"}
            sx={{ fontSize: 12, flex: "1 1 160px", minWidth: 0 }}
          >
            {generated.generating
              ? `Writing new insights${generated.progress ? `: ${generated.progress}` : ""}. This takes a few minutes.`
              : (generated.error ??
                (generated.generatedAt
                  ? `Written by Gemini on ${new Date(generated.generatedAt).toLocaleDateString(
                      "en-GB",
                      { day: "numeric", month: "short", timeZone: "Europe/London" },
                    )}`
                  : "Gemini can write these from your full history."))}
          </Typography>
          <Button
            size="small"
            disabled={generated.generating}
            onClick={generated.regenerate}
            startIcon={
              generated.generating ? (
                <CircularProgress size={13} color="inherit" />
              ) : (
                <Icon name="refresh" size={14} width={2} />
              )
            }
          >
            {generated.insights ? "Regenerate" : "Write with Gemini"}
          </Button>
        </Box>
      )}
    </Paper>
  );
}
