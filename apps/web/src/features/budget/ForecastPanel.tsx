import { useEffect, useRef, useState } from "react";
import { Link } from "react-router";
import { Alert, Box, Button, Typography } from "@mui/material";
import {
  normalizeBudgetCategories,
  type BudgetDestination,
  type ForecastAssumptions,
} from "@wealth/domain";
import { api } from "../../lib/api";
import { AutosaveQueue } from "../../lib/autosave";
import { errorMessage, useRefresh, type AppData } from "../../lib/data";
import { BudgetForecastChart } from "./BudgetForecastChart";
import {
  forecastDraft,
  ForecastAssumptionsEditor,
  readForecastDraft,
} from "./ForecastAssumptionsEditor";

type SavedPlan = NonNullable<AppData["budget"]>["plan"];

/** Where budget lines can send money, for the forecast to follow it there. */
export const forecastTargets = (data: AppData): readonly BudgetDestination[] =>
  data.budgetTargets ?? [
    ...data.accounts,
    ...data.connections.map((connection) => ({ id: connection.id, kind: "investment" as const })),
  ];

/** The balance forecast of the saved budget plan. Its assumptions are part of the plan and save as they change. */
export function ForecastPanel({ data }: { readonly data: AppData }) {
  const saved = data.budget?.plan ?? null;
  const [draft, setDraft] = useState(() => forecastDraft(saved?.forecastAssumptions));
  const [status, setStatus] = useState<"saving" | "saved" | "error">("saved");
  const [saveError, setSaveError] = useState("");
  const refresh = useRefresh();
  let assumptions: ForecastAssumptions | null = null;
  let invalid = "";
  try {
    assumptions = readForecastDraft(draft);
  } catch (cause) {
    invalid = errorMessage(cause);
  }
  const queue = useRef<AutosaveQueue<SavedPlan> | null>(null);
  // Set while a change is waiting to be written, so leaving the page does not lose it.
  const unsaved = useRef(false);
  const write = useRef(() => {});
  useEffect(() => {
    write.current = () => {
      const budget = data.budget;
      if (!unsaved.current || !budget || !assumptions) return;
      unsaved.current = false;
      queue.current ??= new AutosaveQueue<SavedPlan>(
        budget.version,
        budget.plan,
        async (plan, version) => {
          const result = await api.budget.save.mutate({ plan, expectedVersion: version });
          void refresh();
          return result.version;
        },
        (next, cause) => {
          setStatus(next);
          if (cause) setSaveError(errorMessage(cause));
        },
      );
      // Only the assumptions are this page's to change; the rest of the plan goes back as it is.
      queue.current.enqueue({ ...budget.plan, forecastAssumptions: assumptions });
    };
  });
  const signature = JSON.stringify(draft);
  const opened = useRef(signature);
  useEffect(() => {
    if (signature === opened.current) return;
    opened.current = "";
    unsaved.current = true;
    const timer = window.setTimeout(() => write.current(), 600);
    return () => window.clearTimeout(timer);
  }, [signature]);
  useEffect(() => () => write.current(), []);
  if (!saved)
    return (
      <Alert
        severity="info"
        action={
          <Button component={Link} to="/budget/plan">
            Open budget plan
          </Button>
        }
      >
        The forecast projects your balances from your budget plan. Set one up to see it.
      </Alert>
    );
  return (
    <Box>
      {saveError && (
        <Alert
          severity="error"
          sx={{ mb: 2.5 }}
          action={
            <Button color="inherit" onClick={() => window.location.reload()}>
              Reload
            </Button>
          }
        >
          {saveError} Your assumptions have not been confirmed saved.
        </Alert>
      )}
      {invalid && (
        <Alert severity="warning" sx={{ mb: 2.5 }}>
          {invalid} Changes are not saved.
        </Alert>
      )}
      <BudgetForecastChart
        plan={
          assumptions
            ? normalizeBudgetCategories({ ...saved, forecastAssumptions: assumptions })
            : null
        }
        latest={data.snapshots.at(-1) ?? null}
        destinations={forecastTargets(data)}
        assumptions={
          <ForecastAssumptionsEditor
            draft={draft}
            onChange={setDraft}
            disabled={status === "error"}
          />
        }
      />
      <Box
        sx={{
          display: "flex",
          flexWrap: "wrap",
          alignItems: "baseline",
          justifyContent: "space-between",
          gap: "4px 16px",
          mt: 1.5,
          px: 0.5,
        }}
      >
        <Typography color="text.secondary" sx={{ fontSize: 12.5 }}>
          Follows the income, expenses and savings in your budget plan from your latest recorded
          balances.
          {status === "saving" && (
            <Box component="output" sx={{ ml: 1 }}>
              Saving assumptions…
            </Box>
          )}
        </Typography>
        <Typography
          component={Link}
          to="/budget/plan"
          sx={{ fontSize: 13, fontWeight: 600, color: "primary.main", textDecoration: "none" }}
        >
          Edit budget plan
        </Typography>
      </Box>
    </Box>
  );
}
