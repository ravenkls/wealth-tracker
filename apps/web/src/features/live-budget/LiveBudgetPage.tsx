import { useCallback, useMemo, useState } from "react";
import { Link } from "react-router";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import {
  Alert,
  Box,
  Button,
  IconButton,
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
} from "@wealth/domain";
import { Icon } from "../../components/Icon";
import { PageHeading } from "../../components/PageHeading";
import { api } from "../../lib/api";
import { errorMessage, useRefresh, type AppData } from "../../lib/data";
import { useNow } from "../../lib/useNow";
import { useCategories } from "../analysis/CategoriesPanel";
import { spendingOf } from "../analysis/ledgerModel";
import { useLedger } from "../analysis/useLedger";
import type { DetailActions } from "./BudgetDetail";
import { Envelopes } from "./Envelopes";
import { ledgerRange } from "./liveBudgetModel";
import { PeriodControl } from "./parts";
import { usePayments } from "./usePayments";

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
  const payments = usePayments(links ?? []);
  const client = useQueryClient();
  const link = useMutation({
    mutationFn: ({ categoryId, envelope }: { categoryId: string; envelope: string | null }) =>
      api.categories.save.mutate({
        categories: categories.data!.categories.map((item) =>
          item.id === categoryId ? { ...item, budgetCategory: envelope } : item,
        ),
        expectedVersion: categories.data!.version,
      }),
    onSuccess: () => client.invalidateQueries({ queryKey: ["purchase-categories"] }),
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
    payments,
    categories: links ?? [],
    onAmount: (lineId, amount) =>
      save.mutate({
        expenses: plan!.expenses.map((line) => (line.id === lineId ? { ...line, amount } : line)),
      }),
    linking: link.isPending,
    onLink: (categoryId, envelope) => link.mutate({ categoryId, envelope }),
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
          {link.error && <Alert severity="error">{errorMessage(link.error)}</Alert>}
          <Envelopes
            all={all}
            plan={plan!}
            entries={ledger.entries}
            today={today}
            actions={actions}
            preview={budgets}
          />
        </Stack>
      )}
    </>
  );
}
