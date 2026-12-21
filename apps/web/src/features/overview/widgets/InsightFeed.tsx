import { useState } from "react";
import {
  Box,
  Button,
  ButtonBase,
  CircularProgress,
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
  good: { icon: "check", colour: "success.main", label: "Good news" },
  bad: { icon: "warning", colour: "error.main", label: "Needs a look" },
  neutral: { icon: "note", colour: "text.secondary", label: "Note" },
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
    <Box
      component="section"
      aria-label="Worth knowing"
      sx={{ minWidth: 0, display: "flex", flexDirection: "column" }}
    >
      <Box
        sx={{
          display: "flex",
          alignItems: "baseline",
          justifyContent: "space-between",
          gap: 1.5,
          mb: 0.75,
        }}
      >
        <Typography component="h2" sx={{ fontSize: 17, fontWeight: 650, letterSpacing: "-.3px" }}>
          Worth knowing
        </Typography>
        {!!insights.length && (
          <Typography color="text.secondary" sx={{ fontSize: 12.5 }}>
            {insights.length} {insights.length === 1 ? "insight" : "insights"}
          </Typography>
        )}
      </Box>
      {!insights.length && !loading ? (
        <Typography color="text.secondary" sx={{ fontSize: 13, py: 1 }}>
          Nothing stands out right now. Insights appear here as your balances and transactions
          change.
        </Typography>
      ) : (
        <Box component="ul" sx={{ listStyle: "none", m: 0, p: 0 }}>
          {shown.map((insight, index) => {
            const tone = tones[insight.tone];
            return (
              <Box
                component="li"
                key={insight.id}
                sx={{ borderTop: index ? 1 : 0, borderColor: "divider" }}
              >
                <ButtonBase
                  component={Link}
                  to={insight.to}
                  sx={{
                    width: "100%",
                    display: "flex",
                    alignItems: "start",
                    gap: 1.6,
                    textAlign: "left",
                    py: 1.6,
                    "&:hover .insight-open": {
                      color: "text.primary",
                      transform: "translateX(2px)",
                    },
                  }}
                >
                  <Box
                    aria-hidden
                    sx={{ mt: "1px", display: "grid", flexShrink: 0, color: tone.colour }}
                  >
                    <Icon name={tone.icon} size={17} width={1.9} />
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
                    className="insight-open"
                    sx={{
                      color: "var(--app-faint)",
                      display: "grid",
                      mt: 0.4,
                      flexShrink: 0,
                      transition: "color .15s, transform .15s",
                    }}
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
                sx={{ display: "flex", gap: 1.6, py: 1.6, borderTop: 1, borderColor: "divider" }}
              >
                <Skeleton variant="circular" width={18} height={18} sx={{ flexShrink: 0 }} />
                <Box sx={{ flex: 1 }}>
                  <Skeleton width="70%" height={20} />
                  <Skeleton width="90%" height={18} />
                </Box>
              </Box>
            ))}
        </Box>
      )}
      {loading && (
        <Typography component="output" color="text.secondary" sx={{ fontSize: 12, mt: 0.5 }}>
          Reading your transactions…
        </Typography>
      )}
      {insights.length > limit && (
        <Box sx={{ pt: 0.5, ml: -1.5 }}>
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
            borderTop: 1,
            borderColor: "divider",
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
    </Box>
  );
}
