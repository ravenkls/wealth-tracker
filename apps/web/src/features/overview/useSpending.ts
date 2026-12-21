import { useMemo, useState } from "react";
import {
  categoryBudgets,
  everydayTotals,
  month,
  monthlyBudgets,
  trackBudget,
} from "@wealth/domain";
import type { AppData } from "../../lib/data";
import { errorMessage } from "../../lib/data";
import { formatPounds } from "../../lib/money";
import { useCategories } from "../analysis/CategoriesPanel";
import { highlights as buildHighlights } from "../analysis/highlights";
import {
  analysisWindow,
  buildAnalysis,
  fetchRange,
  HISTORY,
  spendingOf,
  unusualTransactions,
} from "../analysis/ledgerModel";
import { recurringPayments } from "../analysis/recurring";
import { useLedger } from "../analysis/useLedger";

export { HISTORY };

// Everything the Overview shows about spending, derived from the imported transactions.
export function useSpending(data: AppData, enabled: boolean) {
  const [today] = useState(() => new Date().toLocaleDateString("en-CA"));
  const window = useMemo(
    () => analysisWindow(data.currentMonth, HISTORY, today),
    [data.currentMonth, today],
  );
  const ledger = useLedger(fetchRange(window), enabled);
  const categories = useCategories(enabled);
  const plan = data.budget?.plan ?? null;
  const links = categories.data?.categories;
  const model = useMemo(() => {
    if (!ledger.ready) return null;
    const analysis = buildAnalysis(ledger.entries, "GBP", window);
    const recurring = recurringPayments(analysis.history, window.asOf);
    const unusual = unusualTransactions(analysis);
    return {
      analysis,
      recurring,
      unusual,
      highlights: buildHighlights(analysis, recurring, unusual, formatPounds),
    };
  }, [ledger.ready, ledger.entries, window]);
  const budget = useMemo(() => {
    if (!model || !plan || !links || !monthlyBudgets(plan).size) return null;
    const spend = model.analysis.current.categories;
    const tracking = trackBudget({ plan, links, month: month(window.month), today, spend });
    // Only the budgets that reset are paced, over the week or month the live budget runs on;
    // pots and fixed bills are not.
    const live = categoryBudgets({
      plan,
      categories: links,
      spending: spendingOf(ledger.entries),
      today: window.asOf,
      period: plan.liveBudgetPeriod ?? "month",
    });
    const everyday = live.budgets.filter((row) => row.behaviour === "reset");
    return {
      tracking: tracking.tracked ? tracking : null,
      live: everyday.length
        ? { totals: everydayTotals(everyday), period: live.period, span: live.span, all: live }
        : null,
    };
  }, [model, plan, links, window.month, window.asOf, today, ledger.entries]);
  const error = ledger.query.error ?? categories.error;
  return {
    enabled,
    today,
    loading: enabled && !model && !error,
    error: error ? errorMessage(error) : null,
    retry: () => {
      if (ledger.query.isFetchNextPageError) void ledger.query.fetchNextPage();
      else void ledger.query.refetch();
      void categories.refetch();
    },
    // No transactions imported yet: there is nothing to say about spending.
    empty: !!model && !model.analysis.history.length,
    ...(model && model.analysis.history.length ? model : null),
    tracking: budget?.tracking ?? null,
    live: budget?.live ?? null,
  };
}
export type Spending = ReturnType<typeof useSpending>;
