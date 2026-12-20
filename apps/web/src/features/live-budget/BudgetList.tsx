import { useState } from "react";
import { Box, ButtonBase, Collapse, Paper, Typography } from "@mui/material";
import type { CategoryBudget, CategoryBudgets } from "@wealth/domain";
import { Icon } from "../../components/Icon";
import { formatPounds } from "../../lib/money";
import { BudgetBar, BudgetDetail, Dot } from "./parts";
import { periodStrip, rowView, summary, type Period } from "./liveBudgetModel";

export interface RowActions {
  readonly saving: boolean;
  readonly incompleteBefore: (row: CategoryBudget) => string | null;
  readonly onBehaviour: Parameters<typeof BudgetDetail>[0]["onBehaviour"];
  readonly onCarriedIn: Parameters<typeof BudgetDetail>[0]["onCarriedIn"];
}
export const sections = [
  {
    behaviour: "reset",
    title: "Everyday",
    note: "Reset on the 1st. The mark on each bar is where today sits.",
  },
  { behaviour: "roll", title: "Rolling over", note: "Unspent money carries into next month." },
  { behaviour: "fixed", title: "Fixed bills", note: "Checked off, not paced." },
] as const;
const stepColour = {
  past: "var(--series-none)",
  current: "text.primary",
  future: "action.selected",
};

function Summary({ all, period }: { readonly all: CategoryBudgets; readonly period: Period }) {
  const { left, note } = summary(all, period);
  const strip = periodStrip(all, period);
  return (
    <Paper
      variant="outlined"
      component="section"
      aria-label="Left to spend"
      sx={{ p: 3.5, display: "flex", flexWrap: "wrap", gap: "28px 48px", alignItems: "flex-end" }}
    >
      <Box sx={{ flex: "1 1 260px" }}>
        <Typography color="text.secondary" sx={{ fontSize: 13 }}>
          Left to spend this {period}
        </Typography>
        <Typography
          sx={{
            fontSize: 56,
            fontWeight: 600,
            letterSpacing: "-1.5px",
            lineHeight: 1.1,
            fontVariantNumeric: "normal",
            color: left < 0 ? "error.main" : "text.primary",
          }}
        >
          {left < 0 ? `${formatPounds(-left)} over` : formatPounds(left)}
        </Typography>
        <Typography color="text.secondary" sx={{ fontSize: 13, textWrap: "pretty" }}>
          {note}
        </Typography>
      </Box>
      <Box sx={{ flex: "2 1 320px", display: "grid", gap: 1.25 }}>
        <Box sx={{ display: "flex", justifyContent: "space-between", gap: 1.5, fontSize: 13 }}>
          <Typography component="span" sx={{ fontSize: 13, fontWeight: 600 }}>
            {strip.label}
          </Typography>
          <Typography component="span" color="text.secondary" sx={{ fontSize: 13 }}>
            {strip.remaining}
          </Typography>
        </Box>
        <Box aria-hidden sx={{ display: "flex", gap: 0.5 }}>
          {strip.steps.map((step) => (
            <Box key={step.label} sx={{ flex: step.size, minWidth: 0, display: "grid", gap: 0.75 }}>
              <Box
                sx={{
                  height: 6,
                  borderRadius: "3px",
                  bgcolor: stepColour[step.state as keyof typeof stepColour],
                }}
              />
              <Typography
                noWrap
                sx={{
                  fontSize: 12,
                  fontWeight: step.state === "current" ? 600 : 400,
                  color: step.state === "current" ? "text.primary" : "text.secondary",
                }}
              >
                {step.label}
              </Typography>
            </Box>
          ))}
        </Box>
      </Box>
    </Paper>
  );
}

function Row({
  all,
  row,
  period,
  open,
  onToggle,
  actions,
}: {
  readonly all: CategoryBudgets;
  readonly row: CategoryBudget;
  readonly period: Period;
  readonly open: boolean;
  readonly onToggle: () => void;
  readonly actions: RowActions;
}) {
  const view = rowView(all, row, period);
  return (
    <Box sx={{ borderTop: 1, borderColor: "divider" }}>
      <ButtonBase
        aria-expanded={open}
        onClick={onToggle}
        sx={{
          width: "100%",
          textAlign: "left",
          borderRadius: "12px",
          px: 1.5,
          py: 1.75,
          my: 0.25,
          display: "flex",
          flexWrap: "wrap",
          alignItems: "center",
          gap: "10px 24px",
          "&:hover": { bgcolor: "action.hover" },
        }}
      >
        <Box
          sx={{ flex: "1 1 170px", minWidth: 0, display: "flex", alignItems: "center", gap: 1.5 }}
        >
          <Dot row={row} />
          <Box sx={{ minWidth: 0 }}>
            <Typography noWrap sx={{ fontSize: 14.5, fontWeight: 550 }}>
              {view.name}
            </Typography>
            <Typography noWrap color="text.secondary" sx={{ fontSize: 12.5 }}>
              {view.caption}
            </Typography>
          </Box>
        </Box>
        <Box sx={{ flex: "3 1 240px", minWidth: 0, display: "grid", gap: 0.75 }}>
          <BudgetBar view={view} />
          <Typography aria-hidden color="text.secondary" sx={{ fontSize: 12.5 }}>
            {view.spentLabel}
          </Typography>
        </Box>
        <Box sx={{ flex: "0 0 132px", textAlign: "right" }}>
          <Typography
            sx={{
              fontSize: 16,
              fontWeight: 600,
              color: view.tone === "over" ? "error.main" : "text.primary",
            }}
          >
            {view.headline}
          </Typography>
          <Typography color="text.secondary" sx={{ fontSize: 12.5 }}>
            {view.status}
          </Typography>
        </Box>
        <Box
          sx={{
            display: "flex",
            color: "text.secondary",
            transform: open ? "rotate(180deg)" : "none",
            transition: "transform .2s",
          }}
        >
          <Icon name="down" size={16} />
        </Box>
      </ButtonBase>
      <Collapse in={open} unmountOnExit>
        <Paper variant="outlined" sx={{ mx: 1.5, mb: 1.75, p: 2.25 }}>
          <BudgetDetail
            all={all}
            row={row}
            view={view}
            saving={actions.saving}
            showWeeks
            incompleteBefore={actions.incompleteBefore(row)}
            onBehaviour={(behaviour) => actions.onBehaviour(behaviour)}
            onCarriedIn={(value) => actions.onCarriedIn(value)}
          />
        </Paper>
      </Collapse>
    </Box>
  );
}

// The desktop page: what is left, then every budget category as a row that opens.
export function BudgetList({
  all,
  period,
  actions,
}: {
  readonly all: CategoryBudgets;
  readonly period: Period;
  readonly actions: (row: CategoryBudget) => RowActions;
}) {
  const [open, setOpen] = useState<string | null>(null);
  return (
    <>
      <Summary all={all} period={period} />
      {sections.map((section) => {
        const rows = all.budgets.filter((row) => row.behaviour === section.behaviour);
        return rows.length ? (
          <Paper
            key={section.behaviour}
            variant="outlined"
            component="section"
            aria-label={section.title}
            sx={{ px: 1.5, pt: 2.5, pb: 1.25 }}
          >
            <Box
              sx={{
                display: "flex",
                flexWrap: "wrap",
                alignItems: "baseline",
                justifyContent: "space-between",
                gap: "4px 16px",
                px: 1.5,
                pb: 1.5,
              }}
            >
              <Typography component="h2" sx={{ fontSize: 17, fontWeight: 600 }}>
                {section.title}
              </Typography>
              <Typography color="text.secondary" sx={{ fontSize: 12.5 }}>
                {section.note}
              </Typography>
            </Box>
            {rows.map((row) => (
              <Row
                key={row.name}
                all={all}
                row={row}
                period={period}
                open={open === row.name}
                onToggle={() => setOpen(open === row.name ? null : row.name)}
                actions={actions(row)}
              />
            ))}
          </Paper>
        ) : null;
      })}
    </>
  );
}
