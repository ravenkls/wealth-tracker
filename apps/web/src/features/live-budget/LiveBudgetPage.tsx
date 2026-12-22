import { useCallback, useMemo, useState } from "react";
import { Link } from "react-router";
import { useMutation } from "@tanstack/react-query";
import {
  Alert,
  Box,
  Button,
  IconButton,
  Paper,
  Skeleton,
  Stack,
  Tooltip,
  Typography,
} from "@mui/material";
import {
  categoryBudgets,
  month,
  monthlyBudgets,
  withBudgetBehaviour,
  withBudgetHold,
  withBudgetMove,
  withCarriedIn,
  withPotCleared,
  withoutBudgetHold,
  withoutBudgetMove,
  withoutPotCleared,
  type BudgetPeriod,
  type BudgetPlan,
  type CategoryBudgets,
} from "@wealth/domain";
import { Icon } from "../../components/Icon";
import { PageHeading } from "../../components/PageHeading";
import { api } from "../../lib/api";
import { errorMessage, useRefresh, type AppData } from "../../lib/data";
import { formatPounds } from "../../lib/money";
import { useNow } from "../../lib/useNow";
import { useCategories } from "../analysis/CategoriesPanel";
import { spendingOf } from "../analysis/ledgerModel";
import { useLedger } from "../analysis/useLedger";
import type { DetailActions } from "./BudgetDetail";
import { Envelopes } from "./Envelopes";
import { ledgerRange } from "./liveBudgetModel";
import { PeriodControl } from "./parts";

export function LiveBudgetPage({ data }: { readonly data: AppData }) {
  const plan = data.budget?.plan ?? null;
  // Checked every minute so the page moves on when the day, week or month does.
  const today = new Date(useNow(60000)).toLocaleDateString("en-CA");
  const range = useMemo(() => ledgerRange(today, plan), [today, plan]);
  const ledger = useLedger(range);
  const categories = useCategories();
  // The period is part of the budget, so it is the same on every device. A choice shows at
  // once and is saved behind it.
  const [chosen, setChosen] = useState<BudgetPeriod | null>(null);
  const [confirmed, setConfirmed] = useState<BudgetPeriod | null>(null);
  const period = chosen ?? plan?.liveBudgetPeriod ?? "month";
  const links = categories.data?.categories;
  const spending = useMemo(
    () => (ledger.ready ? spendingOf(ledger.entries) : null),
    [ledger.ready, ledger.entries],
  );
  const ready = !!plan && !!spending && !!links;
  // Every budget as it stands, or as it would stand with settings that are not saved yet.
  const budgets = useCallback(
    (settings: Partial<BudgetPlan> = {}) =>
      categoryBudgets({
        plan: { ...plan!, ...settings },
        categories: links!,
        spending: spending!,
        today,
        period,
      }),
    [plan, links, spending, today, period],
  );
  const all = useMemo(() => (ready ? budgets() : null), [ready, budgets]);
  const refresh = useRefresh();
  const save = useMutation({
    mutationFn: (settings: Partial<BudgetPlan>) =>
      api.budget.save.mutate({
        plan: { ...plan!, ...settings },
        expectedVersion: data.budget!.version,
      }),
    onSuccess: () => refresh(),
  });
  const thisMonth = month(today.slice(0, 7));
  const actions: DetailActions = {
    saving: save.isPending,
    incompleteBefore: (row) =>
      row.since && row.since < range.from.slice(0, 7) ? range.from.slice(0, 7) : null,
    onBehaviour: (row, behaviour) =>
      save.mutate(withBudgetBehaviour(plan!, row.name, behaviour, thisMonth)),
    onCarriedIn: (row, carried) => save.mutate(withCarriedIn(plan!, row.name, carried, thisMonth)),
    onResetPot: (row) => save.mutate(withPotCleared(plan!, row, today)),
    onUndoResetPot: (row) => save.mutate(withoutPotCleared(plan!, row.name)),
    onMove: (move, done) => save.mutate(withBudgetMove(plan!, move, today), { onSuccess: done }),
    onUndoMove: (move) => save.mutate(withoutBudgetMove(plan!, move)),
    onHold: (hold, done) => save.mutate(withBudgetHold(plan!, hold, today), { onSuccess: done }),
    onUndoHold: (hold) => save.mutate(withoutBudgetHold(plan!, hold)),
  };
  const choose = (next: BudgetPeriod) => {
    setChosen(next);
    setConfirmed(null);
    save.mutate({ liveBudgetPeriod: next }, { onSuccess: () => setConfirmed(next) });
  };
  const budgeted = !!plan && monthlyBudgets(plan).size > 0;
  const error = ledger.query.error ?? categories.error;
  return (
    <>
      <PageHeading title="Budget">
        <Box
          sx={{
            display: "flex",
            flexWrap: "wrap",
            alignItems: "center",
            justifyContent: "flex-end",
            gap: "8px 14px",
            ml: "auto",
          }}
        >
          {budgeted && confirmed === period && (
            <Typography
              component="output"
              sx={{
                display: "flex",
                alignItems: "center",
                gap: 0.75,
                fontSize: 12.5,
                color: "primary.main",
              }}
            >
              <Icon name="check" size={14} width={2.2} />
              Saved. Your budget opens by {period} from now on.
            </Typography>
          )}
          <Box sx={{ display: "flex", alignItems: "center", gap: 1 }}>
            {budgeted && (
              <PeriodControl value={period} disabled={save.isPending} onChange={choose} />
            )}
            {/* The amounts behind every envelope are set in the plan, one step in from here. */}
            <Tooltip title="Budget plan">
              <IconButton
                component={Link}
                to="/budget/plan"
                aria-label="Budget plan"
                sx={{
                  width: 38,
                  height: 38,
                  border: 1,
                  borderColor: "divider",
                  borderRadius: "12px",
                }}
              >
                <Icon name="settings" size={19} />
              </IconButton>
            </Tooltip>
          </Box>
        </Box>
      </PageHeading>
      {!budgeted ? (
        <Alert
          severity="info"
          action={
            <Button component={Link} to="/budget/plan">
              Open budget plan
            </Button>
          }
        >
          Give your budget’s monthly expenses categories to see what is left in each one.
        </Alert>
      ) : error ? (
        <Alert severity="error">{errorMessage(error)}</Alert>
      ) : !all ? (
        <Skeleton variant="rounded" height={320} />
      ) : (
        <Stack sx={{ gap: 2.5 }}>
          {save.error && <Alert severity="error">{errorMessage(save.error)}</Alert>}
          <Envelopes
            all={all}
            plan={plan!}
            entries={ledger.entries}
            today={today}
            actions={actions}
            preview={budgets}
          />
          <Unbudgeted all={all} />
        </Stack>
      )}
    </>
  );
}

// Spending no monthly budget line covers, so it is not left out of sight.
function Unbudgeted({ all }: { readonly all: CategoryBudgets }) {
  const rows = [
    ...all.unbudgeted.filter((row) => row.spent > 0),
    ...(all.uncategorised > 0
      ? [{ id: "uncategorised", name: "Uncategorised", spent: all.uncategorised }]
      : []),
  ];
  if (!rows.length) return null;
  return (
    <Paper
      variant="outlined"
      component="section"
      aria-label="No budget yet"
      sx={{ px: { xs: 2, sm: 3 }, pt: 2.5, pb: 1 }}
    >
      <Box
        sx={{
          display: "flex",
          flexWrap: "wrap",
          alignItems: "baseline",
          justifyContent: "space-between",
          gap: "4px 16px",
          pb: 1.5,
        }}
      >
        <Typography component="h2" sx={{ fontSize: 17, fontWeight: 600 }}>
          No budget yet
        </Typography>
        <Typography
          component={Link}
          to="/budget/plan"
          sx={{ fontSize: 13, fontWeight: 600, color: "primary.main", textDecoration: "none" }}
        >
          Give these a budget
        </Typography>
      </Box>
      {rows.map((row) => (
        <Box
          key={row.id}
          sx={{
            display: "flex",
            justifyContent: "space-between",
            gap: 2,
            py: 1.4,
            borderTop: 1,
            borderColor: "divider",
          }}
        >
          <Typography noWrap>{row.name}</Typography>
          <Typography color="text.secondary" sx={{ whiteSpace: "nowrap" }}>
            {formatPounds(row.spent)} spent this month
          </Typography>
        </Box>
      ))}
    </Paper>
  );
}
