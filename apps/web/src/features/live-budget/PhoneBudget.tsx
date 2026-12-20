import { useState } from "react";
import { Box, Button, ButtonBase, Drawer, Typography } from "@mui/material";
import type { CategoryBudget, CategoryBudgets } from "@wealth/domain";
import { formatPounds } from "../../lib/money";
import { useNow } from "../../lib/useNow";
import { sections, type RowActions } from "./BudgetList";
import { BudgetBar, BudgetDetail, Dot, LensControl, toneColour } from "./parts";
import { nowTotal, nowView, rowView, summary, tickingParts, type Lens } from "./liveBudgetModel";

function monthBounds(value: string) {
  const [year, month] = value.split("-").map(Number);
  return {
    start: new Date(year!, month! - 1, 1).getTime(),
    end: new Date(year!, month!, 1).getTime(),
  };
}
const faint = { opacity: 0.5, fontSize: "0.6em", letterSpacing: 0 } as const;

// The everyday budgets as they accrue: redrawn every frame, so kept apart from the rest.
function NowRows({
  all,
  rows,
  onOpen,
}: {
  readonly all: CategoryBudgets;
  readonly rows: readonly CategoryBudget[];
  readonly onOpen: (name: string) => void;
}) {
  const now = useNow("frame");
  const { start, end } = monthBounds(all.month);
  const [whole, rest] = tickingParts(nowTotal(all, start, end, now));
  return (
    <>
      <Hero label="Available right now" timer>
        {whole}
        <Box component="span" sx={faint}>
          {rest}
        </Box>
      </Hero>
      {rows.map((row) => {
        const view = nowView(row, start, end, now);
        const [pounds, fraction] = tickingParts(view.available);
        return (
          <PhoneRow
            key={row.name}
            row={row}
            fill={view.fill}
            colour={toneColour[view.tone]}
            status={view.status}
            muted={view.tone !== "ok"}
            onOpen={() => onOpen(row.name)}
          >
            {pounds}
            {view.tone === "ok" && (
              <Box component="span" sx={faint}>
                {fraction}
              </Box>
            )}
          </PhoneRow>
        );
      })}
    </>
  );
}

function Hero({
  label,
  timer = false,
  over = false,
  children,
}: {
  readonly label: string;
  readonly timer?: boolean;
  readonly over?: boolean;
  readonly children: React.ReactNode;
}) {
  return (
    <Box sx={{ order: -2, mb: 2 }}>
      <Typography color="text.secondary" sx={{ fontSize: 13 }}>
        {label}
      </Typography>
      <Typography
        {...(timer ? { role: "timer", "aria-live": "off" as const } : {})}
        sx={{
          fontSize: 44,
          fontWeight: 600,
          letterSpacing: "-1.2px",
          lineHeight: 1.15,
          color: over ? "error.main" : "text.primary",
        }}
      >
        {children}
      </Typography>
    </Box>
  );
}

function PhoneRow({
  row,
  fill,
  colour,
  status,
  muted = false,
  over = false,
  onOpen,
  children,
}: {
  readonly row: CategoryBudget;
  readonly fill: number;
  readonly colour: string;
  readonly status: string;
  readonly muted?: boolean;
  readonly over?: boolean;
  readonly onOpen: () => void;
  readonly children: React.ReactNode;
}) {
  return (
    <ButtonBase
      onClick={onOpen}
      sx={{
        width: "100%",
        minHeight: 58,
        py: 1,
        display: "flex",
        alignItems: "center",
        gap: 1.5,
        textAlign: "left",
        borderTop: 1,
        borderColor: "divider",
      }}
    >
      <Dot row={row} />
      <Box sx={{ flex: 1, minWidth: 0, display: "grid", gap: 0.6 }}>
        <Box
          sx={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "baseline",
            gap: 1.5,
          }}
        >
          <Typography noWrap sx={{ fontSize: 14.5, fontWeight: 550 }}>
            {row.name}
          </Typography>
          <Typography
            sx={{
              fontSize: 16,
              fontWeight: 600,
              whiteSpace: "nowrap",
              color: over ? "error.main" : muted ? "text.secondary" : "text.primary",
            }}
          >
            {children}
          </Typography>
        </Box>
        <Box
          sx={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 1.5 }}
        >
          <Box
            aria-hidden
            sx={{
              flex: 1,
              maxWidth: 150,
              height: 4,
              borderRadius: "2px",
              bgcolor: "action.selected",
            }}
          >
            <Box
              sx={{ height: "100%", width: `${fill * 100}%`, borderRadius: "2px", bgcolor: colour }}
            />
          </Box>
          <Typography noWrap color="text.secondary" sx={{ fontSize: 12.5 }}>
            {status}
          </Typography>
        </Box>
      </Box>
    </ButtonBase>
  );
}

// The phone page: one list, with "Now" showing each everyday budget as it accrues.
export function PhoneBudget({
  all,
  lens,
  onLens,
  actions,
}: {
  readonly all: CategoryBudgets;
  readonly lens: Lens;
  readonly onLens: (lens: Lens) => void;
  readonly actions: (row: CategoryBudget) => RowActions;
}) {
  const [open, setOpen] = useState<string | null>(null);
  const period = lens === "now" ? "month" : lens;
  const steady = (row: CategoryBudget) => {
    const view = rowView(all, row, period);
    return (
      <PhoneRow
        key={row.name}
        row={row}
        fill={view.fill}
        colour={toneColour[view.tone]}
        status={row.behaviour === "reset" ? `${view.spentLabel} · ${view.status}` : view.status}
        over={view.tone === "over"}
        onOpen={() => setOpen(row.name)}
      >
        {view.headline}
      </PhoneRow>
    );
  };
  const everyday = all.budgets.filter((row) => row.behaviour === "reset");
  const total = summary(all, period);
  const selected = all.budgets.find((row) => row.name === open);
  const selectedActions = selected && actions(selected);
  return (
    <Box sx={{ display: "flex", flexDirection: "column" }}>
      <Box sx={{ order: -1, mb: 1.5 }}>
        <LensControl value={lens} options={["now", "week", "month"]} fullWidth onChange={onLens} />
      </Box>
      {lens === "now" ? (
        <NowRows all={all} rows={everyday} onOpen={setOpen} />
      ) : (
        <>
          <Hero label={`Left to spend this ${period}`} over={total.left < 0}>
            {total.left < 0 ? `${formatPounds(-total.left)} over` : formatPounds(total.left)}
          </Hero>
          {everyday.map(steady)}
        </>
      )}
      {sections.slice(1).map((section) => {
        const rows = all.budgets.filter((row) => row.behaviour === section.behaviour);
        return rows.length ? (
          <Box key={section.behaviour} component="section" aria-label={section.title}>
            <Typography
              component="h2"
              sx={{ fontSize: 13, fontWeight: 600, color: "text.secondary", mt: 3, mb: 1 }}
            >
              {section.title}
            </Typography>
            {rows.map(steady)}
          </Box>
        ) : null;
      })}
      <Drawer
        anchor="bottom"
        open={!!selected}
        onClose={() => setOpen(null)}
        slotProps={{
          paper: {
            sx: {
              borderRadius: "24px 24px 0 0",
              borderTop: 1,
              borderColor: "var(--app-line-strong)",
              maxHeight: "88dvh",
              px: 2.5,
              pt: 1.25,
              pb: "calc(20px + env(safe-area-inset-bottom))",
            },
          },
        }}
      >
        {selected && selectedActions && (
          <Box sx={{ display: "grid", gap: 2, overflowY: "auto" }}>
            <Box
              aria-hidden
              sx={{
                justifySelf: "center",
                width: 36,
                height: 4,
                borderRadius: "2px",
                bgcolor: "var(--app-line-strong)",
              }}
            />
            <Box sx={{ display: "flex", alignItems: "center", gap: 1.25 }}>
              <Dot row={selected} />
              <Typography component="h2" sx={{ fontSize: 19, fontWeight: 650 }}>
                {selected.name}
              </Typography>
            </Box>
            <BudgetBar view={rowView(all, selected, period)} />
            <BudgetDetail
              all={all}
              row={selected}
              view={rowView(all, selected, period)}
              saving={selectedActions.saving}
              showWeeks={false}
              incompleteBefore={selectedActions.incompleteBefore(selected)}
              onBehaviour={selectedActions.onBehaviour}
              onCarriedIn={selectedActions.onCarriedIn}
            />
            <Button variant="contained" size="large" onClick={() => setOpen(null)}>
              Done
            </Button>
          </Box>
        )}
      </Drawer>
    </Box>
  );
}
