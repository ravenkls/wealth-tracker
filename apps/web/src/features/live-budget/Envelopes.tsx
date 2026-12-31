import { useMemo, useState } from "react";
import { Box, Button, Drawer, Paper, useMediaQuery, useTheme } from "@mui/material";
import {
  withBudgetHold,
  withBudgetMove,
  type BudgetPlan,
  type CategoryBudget,
  type CategoryBudgets,
} from "@wealth/domain";
import type { LedgerEntry } from "../analysis/ledgerModel";
import { BudgetDetail, type DetailActions, type Moving } from "./BudgetDetail";
import { envelopeView, monthName, moveEffect, mover, type MoverChoice } from "./liveBudgetModel";
import { asideHatch, envelopeGrid, EnvelopeTile, SectionHeading, Summary } from "./parts";
import { sortView } from "./sortingModel";
import { ToSort, ToSortCard } from "./ToSort";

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

// What the side panel shows in place of an envelope while payments are being sorted.
const SORT = "\u0000sort";

// The page: what is left, every budget as an envelope that drains, and one of them up close.
// Beside the envelopes on a wide window, and a sheet that slides in on a narrow one.
export function Envelopes({
  all,
  plan,
  entries,
  today,
  actions,
  preview,
}: {
  readonly all: CategoryBudgets;
  readonly plan: Pick<BudgetPlan, "liveBudgetMoves" | "liveBudgetHolds" | "expenses">;
  readonly entries: readonly LedgerEntry[];
  readonly today: string;
  readonly actions: DetailActions;
  // Every budget as it would stand with settings that are not saved yet.
  readonly preview: (settings: Partial<BudgetPlan>) => CategoryBudgets;
}) {
  const theme = useTheme();
  const wide = useMediaQuery(theme.breakpoints.up("lg"));
  const phone = useMediaQuery(theme.breakpoints.down("sm"));
  const [picked, setPicked] = useState<string | null>(null);
  const find = (name: string | null) => all.budgets.find((row) => row.name === name);
  // The envelope the page opens on stays put while you fix it, rather than jumping to the next one.
  const [opening] = useState(() => startWith(all)?.name ?? null);
  const sort = useMemo(
    () => sortView(entries, all, actions.categories, today),
    [entries, all, actions.categories, today],
  );
  const sorting = picked === SORT;
  const shown = sorting
    ? undefined
    : (find(picked) ?? (wide ? (find(opening) ?? startWith(all)) : undefined));
  // Money being moved into the envelope on show: the choice so far, and every budget as that
  // choice would leave it, so the tiles can show the result before it is saved.
  const [choice, setChoice] = useState<MoverChoice | null>(null);
  const select = (name: string | null) => {
    setPicked(name);
    setChoice(null);
    // What was last moved belongs to the panel being left.
    actions.payments.dismiss();
  };
  const { view, next } = useMemo(() => {
    const view = shown && choice ? mover(all, shown, choice) : null;
    const draft = view?.draft;
    return {
      view,
      next: !draft
        ? all
        : preview(
            draft.kind === "move"
              ? withBudgetMove(plan, draft.move, today)
              : withBudgetHold(plan, draft.hold, today),
          ),
    };
  }, [all, shown, choice, plan, today, preview]);
  const touched = view?.draft && shown ? [shown.name, view.from] : [];
  const moving: Moving = {
    view,
    effect: view && shown ? moveEffect(all, next, shown, view) : [],
    open: () => setChoice({ from: null, amount: null }),
    choose: setChoice,
    close: () => setChoice(null),
    confirm: () => {
      const draft = view?.draft;
      const done = () => setChoice(null);
      if (draft?.kind === "move") actions.onMove(draft.move, done);
      else if (draft) actions.onHold(draft.hold, done);
    },
  };
  const detail = (row: CategoryBudget) => (
    <BudgetDetail
      key={row.name}
      all={all}
      row={row}
      plan={plan}
      entries={entries}
      today={today}
      actions={actions}
      moving={moving}
    />
  );
  const after = (row: CategoryBudget) => next.budgets.find((other) => other.name === row.name);
  const tiles = (rows: readonly CategoryBudget[]) => (
    <Box sx={envelopeGrid}>
      {rows.map((row) => (
        <EnvelopeTile
          key={row.name}
          row={row}
          view={envelopeView(next, after(row) ?? row)}
          selected={shown?.name === row.name}
          preview={touched.includes(row.name)}
          onSelect={() => select(row.name)}
        />
      ))}
    </Box>
  );
  const everyday = all.budgets.filter((row) => row.behaviour === "reset");
  const others = all.budgets.filter((row) => row.behaviour !== "reset");
  const sorter = (
    <ToSort
      view={sort}
      all={all}
      entries={entries}
      categories={actions.categories}
      payments={actions.payments}
    />
  );
  return (
    <>
      <Summary all={all} />
      {(sort.count > 0 || sorting) && (
        <ToSortCard view={sort} selected={sorting} onOpen={() => select(SORT)} />
      )}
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
                  {next.budgets.some((row) => row.given + row.held > 0) && (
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
        {wide && (shown || sorting) && (
          <Paper
            variant="outlined"
            component="aside"
            aria-label={shown ? `${shown.name} in detail` : "To sort"}
            sx={{
              flex: "0 0 372px",
              minWidth: 0,
              p: 2.75,
              position: "sticky",
              top: 24,
              maxHeight: "calc(100dvh - 48px)",
              overflowY: "auto",
            }}
          >
            {shown ? detail(shown) : sorter}
          </Paper>
        )}
      </Box>
      <Drawer
        anchor={phone ? "bottom" : "right"}
        open={!wide && (!!shown || sorting)}
        onClose={() => select(null)}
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
        {!wide && (shown || sorting) && (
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
            {shown ? detail(shown) : sorter}
            {!view && (
              <Button variant="contained" size="large" onClick={() => select(null)}>
                Done
              </Button>
            )}
          </Box>
        )}
      </Drawer>
    </>
  );
}
