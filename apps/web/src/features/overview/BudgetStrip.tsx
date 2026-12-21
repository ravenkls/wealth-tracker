import { Box, ButtonBase, Typography } from "@mui/material";
import { Link } from "react-router";
import type { CategoryBudget, CategoryBudgets } from "@wealth/domain";
import { BigMoney } from "../../components/open";
import { formatPounds } from "../../lib/money";
import { useNow } from "../../lib/useNow";
import {
  envelopeView,
  freeNow,
  periodWords,
  spanBounds,
  summary,
  type EnvelopeView,
} from "../live-budget/liveBudgetModel";
import { Dot, envelopeColour } from "../live-budget/parts";
import { SectionHeading } from "./widgets/Widget";

const DAY = 86400000;
const WELL = 46;

// One envelope, small: what is left in it and how full it is. It opens the budget.
function Tile({ row, view }: { readonly row: CategoryBudget; readonly view: EnvelopeView }) {
  const colour = envelopeColour(row);
  const level = view.level > 0 ? Math.max(4, Math.round(view.level * WELL)) : 0;
  return (
    <ButtonBase
      component={Link}
      to="/budget"
      aria-label={`${view.name}: ${view.amount} ${view.suffix} ${view.detail}`}
      sx={{
        display: "flex",
        flexDirection: "column",
        alignItems: "stretch",
        textAlign: "left",
        minWidth: 0,
        borderRadius: "16px",
        overflow: "hidden",
        bgcolor: "background.paper",
        border: 1,
        borderColor: "divider",
        transition: "transform .15s, border-color .15s",
        "@media (hover: hover)": {
          "&:hover": { transform: "translateY(-2px)", borderColor: "var(--app-line-strong)" },
        },
      }}
    >
      <Box sx={{ px: 1.75, pt: 1.6, pb: 1.5, minWidth: 0, display: "grid", gap: 0.5 }}>
        <Box sx={{ display: "flex", alignItems: "center", gap: 0.9, minWidth: 0 }}>
          <Dot row={row} size={8} />
          <Typography noWrap sx={{ fontSize: 13, fontWeight: 600 }}>
            {view.name}
          </Typography>
        </Box>
        <Typography
          noWrap
          sx={{
            fontSize: 20,
            fontWeight: 600,
            letterSpacing: "-.5px",
            lineHeight: 1.2,
            color: view.over ? "error.main" : "text.primary",
          }}
        >
          {view.amount.replace(/\.\d\d$/, "")}
          <Box
            component="span"
            sx={{
              ml: 0.6,
              fontSize: 12,
              fontWeight: 500,
              letterSpacing: 0,
              color: view.over ? "error.main" : "text.secondary",
            }}
          >
            {view.suffix}
          </Box>
        </Typography>
        <Typography noWrap color="text.secondary" sx={{ fontSize: 12 }}>
          {view.detail}
        </Typography>
      </Box>
      <Box
        aria-hidden
        sx={{
          position: "relative",
          height: WELL,
          mt: "auto",
          bgcolor: "var(--app-inset)",
          borderTop: 1,
          borderColor: "divider",
        }}
      >
        {view.over ? (
          <Box
            sx={{
              position: "absolute",
              inset: "auto 0 0 0",
              height: 8,
              color: "error.main",
              opacity: 0.85,
              backgroundImage:
                "repeating-linear-gradient(135deg, currentColor 0 3px, transparent 3px 8px)",
            }}
          />
        ) : (
          <Box
            sx={{
              position: "absolute",
              inset: "auto 0 0 0",
              height: level,
              bgcolor: `color-mix(in srgb, ${colour} 24%, transparent)`,
              boxShadow: level ? `inset 0 2px 0 ${colour}` : "none",
            }}
          />
        )}
      </Box>
    </ButtonBase>
  );
}

// The everyday budgets for this week or month: what is left across them, then each one as
// the envelope it is on the Budget page.
export function BudgetStrip({ all }: { readonly all: CategoryBudgets }) {
  const now = useNow(60000);
  const total = summary(all);
  const words = periodWords(all);
  const rows = all.budgets.filter((row) => row.behaviour === "reset");
  const { start, end } = spanBounds(all.span);
  const daysLeft = Math.max(1, Math.ceil((end - Math.min(Math.max(now, start), end)) / DAY));
  const left = rows.reduce((sum, row) => sum + row.allowance - row.periodSpent, 0);
  const free = freeNow(all, now);
  const today = new Date(now).toLocaleDateString("en-GB", { weekday: "long" });
  return (
    <>
      <SectionHeading
        title={`This ${all.period}`}
        detail={`${today} · ${words.refillTitle.replace(/^R/, "r")}`}
        to="/budget"
        action="Open budget"
      />
      <Box sx={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: "24px 40px" }}>
        <Box sx={{ flex: "0 1 230px", minWidth: 0, display: "grid", gap: 1 }}>
          <Typography color="text.secondary" sx={{ fontSize: 13 }}>
            {total.over ? `Over this ${all.period}` : "Left to spend"}
          </Typography>
          <BigMoney
            value={total.value}
            size={46}
            {...(total.over ? { colour: "error.main" } : {})}
          />
          <Typography color="text.secondary" sx={{ fontSize: 13, textWrap: "pretty" }}>
            {total.of}
            {left > 0
              ? ` · ${formatPounds(left / daysLeft)} a day keeps you inside your budgets`
              : ` · refills ${words.refillShort}`}
          </Typography>
          {left > 0 && (
            <Typography color="text.secondary" sx={{ fontSize: 12.5 }}>
              {free.available >= 100
                ? `${formatPounds(free.available)} of it is free to spend right now`
                : (free.waiting ?? "Nothing is free to spend right now")}
            </Typography>
          )}
        </Box>
        <Box
          sx={{
            flex: "1 1 520px",
            minWidth: 0,
            display: "grid",
            gap: 1.5,
            // A row to swipe along on a phone; a grid once there is room.
            gridAutoFlow: { xs: "column", sm: "row" },
            gridAutoColumns: { xs: "132px", sm: "auto" },
            gridTemplateColumns: { sm: "repeat(auto-fill, minmax(128px, 1fr))" },
            overflowX: { xs: "auto", sm: "visible" },
            scrollbarWidth: "none",
            "&::-webkit-scrollbar": { display: "none" },
            mx: { xs: -2, sm: 0 },
            px: { xs: 2, sm: 0 },
            py: { xs: 0.5, sm: 0 },
          }}
        >
          {rows.map((row) => (
            <Tile key={row.name} row={row} view={envelopeView(all, row)} />
          ))}
        </Box>
      </Box>
    </>
  );
}
