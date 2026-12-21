import { useState } from "react";
import { Box, Button, Drawer, Paper, useMediaQuery, useTheme } from "@mui/material";
import type { BudgetPlan, CategoryBudget, CategoryBudgets } from "@wealth/domain";
import type { LedgerEntry } from "../analysis/ledgerModel";
import { BudgetDetail, type DetailActions } from "./BudgetDetail";
import { envelopeView, monthName } from "./liveBudgetModel";
import { asideHatch, envelopeGrid, EnvelopeTile, SectionHeading, Summary } from "./parts";

// The envelope that most needs looking at: the one furthest over, else in weekly mode the one
// furthest ahead for the month, else the first.
const startWith = (all: CategoryBudgets) => {
  const everyday = all.budgets.filter((row) => row.behaviour === "reset");
  const over = everyday
    .filter((row) => row.periodSpent > row.allowance)
    .sort((a, b) => b.periodSpent - b.allowance - (a.periodSpent - a.allowance))[0];
  const ahead =
    all.period === "week"
      ? everyday
          .filter((row) => row.monthly.offPace && row.held === 0)
          .sort((a, b) => b.monthly.ahead - a.monthly.ahead)[0]
      : undefined;
  return over ?? ahead ?? everyday[0] ?? all.budgets[0];
};

// The page: what is left, every budget as an envelope that drains, and one of them up close.
// Beside the envelopes on a wide window, and a sheet that slides in on a narrow one.
export function Envelopes({
  all,
  plan,
  entries,
  today,
  actions,
}: {
  readonly all: CategoryBudgets;
  readonly plan: Pick<BudgetPlan, "liveBudgetMoves" | "liveBudgetHolds">;
  readonly entries: readonly LedgerEntry[];
  readonly today: string;
  readonly actions: DetailActions;
}) {
  const theme = useTheme();
  const wide = useMediaQuery(theme.breakpoints.up("lg"));
  const phone = useMediaQuery(theme.breakpoints.down("sm"));
  const [picked, setPicked] = useState<string | null>(null);
  const find = (name: string | null) => all.budgets.find((row) => row.name === name);
  // The envelope the page opens on stays put while you fix it, rather than jumping to the next one.
  const [opening] = useState(() => startWith(all)?.name ?? null);
  const shown = find(picked) ?? (wide ? (find(opening) ?? startWith(all)) : undefined);
  const detail = (row: CategoryBudget) => (
    <BudgetDetail
      all={all}
      row={row}
      plan={plan}
      entries={entries}
      today={today}
      actions={actions}
    />
  );
  const tiles = (rows: readonly CategoryBudget[]) => (
    <Box sx={envelopeGrid}>
      {rows.map((row) => (
        <EnvelopeTile
          key={row.name}
          row={row}
          view={envelopeView(all, row)}
          selected={shown?.name === row.name}
          onSelect={() => setPicked(row.name)}
        />
      ))}
    </Box>
  );
  const everyday = all.budgets.filter((row) => row.behaviour === "reset");
  const others = all.budgets.filter((row) => row.behaviour !== "reset");
  return (
    <>
      <Summary all={all} />
      <Box sx={{ display: "flex", alignItems: "flex-start", gap: 2.5 }}>
        <Box sx={{ flex: 1, minWidth: 0, display: "grid", gap: 1.75 }}>
          {everyday.length > 0 && (
            <>
              <SectionHeading
                title={`${all.period === "week" ? "This week" : monthName(all.month)}’s envelopes`}
              >
                <Box
                  sx={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: "4px 8px" }}
                >
                  <Box
                    aria-hidden
                    sx={{ width: 18, borderTop: "1.5px dashed", borderColor: "text.secondary" }}
                  />
                  Where the level should be by tonight
                  {everyday.some((row) => row.given + row.held > 0) && (
                    <>
                      <Box
                        aria-hidden
                        sx={{
                          ml: 1,
                          width: 14,
                          height: 10,
                          borderRadius: "2px",
                          backgroundImage: asideHatch,
                        }}
                      />
                      Set aside this {all.period}
                    </>
                  )}
                </Box>
              </SectionHeading>
              {tiles(everyday)}
            </>
          )}
          {others.length > 0 && (
            <>
              <Box sx={{ mt: everyday.length ? 1.75 : 0 }}>
                <SectionHeading title="Pots and bills">
                  Always monthly: pots carry over and bills are checked off.
                </SectionHeading>
              </Box>
              {tiles(others)}
            </>
          )}
        </Box>
        {wide && shown && (
          <Paper
            variant="outlined"
            component="aside"
            aria-label={`${shown.name} in detail`}
            sx={{
              flex: "0 0 344px",
              minWidth: 0,
              p: 2.75,
              position: "sticky",
              top: 24,
              maxHeight: "calc(100dvh - 48px)",
              overflowY: "auto",
            }}
          >
            {detail(shown)}
          </Paper>
        )}
      </Box>
      <Drawer
        anchor={phone ? "bottom" : "right"}
        open={!wide && !!shown}
        onClose={() => setPicked(null)}
        slotProps={{
          paper: {
            sx: phone
              ? {
                  borderRadius: "24px 24px 0 0",
                  borderTop: 1,
                  borderColor: "var(--app-line-strong)",
                  maxHeight: "88dvh",
                  px: 2.5,
                  pt: 1.25,
                  pb: "calc(20px + env(safe-area-inset-bottom))",
                }
              : { width: 400, maxWidth: "100vw", p: 3 },
          },
        }}
      >
        {!wide && shown && (
          <Box sx={{ display: "grid", gap: 2.5, overflowY: "auto" }}>
            {phone && (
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
            )}
            {detail(shown)}
            <Button variant="contained" size="large" onClick={() => setPicked(null)}>
              Done
            </Button>
          </Box>
        )}
      </Drawer>
    </>
  );
}
