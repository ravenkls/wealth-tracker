import { useMemo, useState } from "react";
import { Link } from "react-router";
import { useMutation } from "@tanstack/react-query";
import {
  Alert,
  Box,
  Button,
  Paper,
  Skeleton,
  Stack,
  Typography,
  useMediaQuery,
  useTheme,
} from "@mui/material";
import {
  categoryBudgets,
  month,
  monthlyBudgets,
  withBudgetBehaviour,
  withCarriedIn,
  type BudgetPlan,
  type CategoryBudget,
  type CategoryBudgets,
} from "@wealth/domain";
import { PageHeading } from "../../components/PageHeading";
import { api } from "../../lib/api";
import { errorMessage, useRefresh, type AppData } from "../../lib/data";
import { formatPounds } from "../../lib/money";
import { useNow } from "../../lib/useNow";
import { useCategories } from "../analysis/CategoriesPanel";
import { spendingOf } from "../analysis/ledgerModel";
import { useLedger } from "../analysis/useLedger";
import { BudgetList, type RowActions } from "./BudgetList";
import { ledgerRange, type Lens } from "./liveBudgetModel";
import { LensControl } from "./parts";
import { PhoneBudget } from "./PhoneBudget";

export function LiveBudgetPage({ data }: { readonly data: AppData }) {
  const plan = data.budget?.plan ?? null;
  // Checked every minute so the page moves on when the day, week or month does.
  const today = new Date(useNow(60000)).toLocaleDateString("en-CA");
  const range = useMemo(() => ledgerRange(today, plan), [today, plan]);
  const ledger = useLedger(range);
  const categories = useCategories();
  const phone = useMediaQuery(useTheme().breakpoints.down("sm"));
  const [chosen, setChosen] = useState<Lens | null>(null);
  // "Now" belongs to the phone; a wider window falls back to the week.
  const lens: Lens = chosen && (phone || chosen !== "now") ? chosen : phone ? "now" : "week";
  const links = categories.data?.categories;
  const all = useMemo(
    () =>
      plan && ledger.ready && links
        ? categoryBudgets({
            plan,
            categories: links,
            spending: spendingOf(ledger.entries),
            today,
          })
        : null,
    [plan, ledger.ready, ledger.entries, links, today],
  );
  const refresh = useRefresh();
  const save = useMutation({
    mutationFn: (settings: Pick<BudgetPlan, "liveBudgetExclusions" | "liveBudgetRollovers">) =>
      api.budget.save.mutate({
        plan: { ...plan!, ...settings },
        expectedVersion: data.budget!.version,
      }),
    onSuccess: () => refresh(),
  });
  const actions = (row: CategoryBudget): RowActions => ({
    saving: save.isPending,
    incompleteBefore: () =>
      row.since && row.since < range.from.slice(0, 7) ? range.from.slice(0, 7) : null,
    onBehaviour: (behaviour) =>
      save.mutate(withBudgetBehaviour(plan!, row.name, behaviour, month(today.slice(0, 7)))),
    onCarriedIn: (carried) =>
      save.mutate(withCarriedIn(plan!, row.name, carried, month(today.slice(0, 7)))),
  });
  const budgeted = !!plan && monthlyBudgets(plan).size > 0;
  const error = ledger.query.error ?? categories.error;
  return (
    <>
      <PageHeading title="Live budget">
        {phone ? (
          <Typography color="text.secondary" sx={{ fontSize: 13 }}>
            {new Date(`${today}T12:00:00`).toLocaleDateString("en-GB", {
              weekday: "short",
              day: "numeric",
              month: "short",
            })}
          </Typography>
        ) : (
          budgeted && <LensControl value={lens} options={["week", "month"]} onChange={setChosen} />
        )}
      </PageHeading>
      {!budgeted ? (
        <Alert
          severity="info"
          action={
            <Button component={Link} to="/budget">
              Open budget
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
        <Stack sx={{ gap: { xs: 0, sm: 2.5 } }}>
          {save.error && (
            <Alert severity="error" sx={{ mb: { xs: 2, sm: 0 } }}>
              {errorMessage(save.error)}
            </Alert>
          )}
          {phone ? (
            <PhoneBudget all={all} lens={lens} onLens={setChosen} actions={actions} />
          ) : (
            <BudgetList all={all} period={lens === "now" ? "week" : lens} actions={actions} />
          )}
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
      sx={{ px: { xs: 2, sm: 3 }, pt: 2.5, pb: 1, mt: { xs: 4, sm: 0 } }}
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
          to="/budget"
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
