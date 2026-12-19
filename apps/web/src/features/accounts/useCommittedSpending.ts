import { useMemo, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { netWorthAssets, subtractsCommitted } from "@wealth/domain";
import { api } from "../../lib/api";
import type { AppData } from "../../lib/data";
import { analysisWindow, buildAnalysis, fetchRange } from "../analysis/ledgerModel";
import { recurringPayments } from "../analysis/recurring";
import { useLedger } from "../analysis/useLedger";
import { HISTORY } from "../overview/useSpending";
import { committedSpending } from "./committedSpending";

// Whether committed spending comes off cash. Stored with the account, like the pensions choice,
// and saved in the same queue so the two never overwrite each other.
export function useCommittedSetting(data: AppData) {
  const client = useQueryClient();
  const save = useMutation({
    scope: { id: "overview-settings" },
    mutationFn: (subtractCommitted: boolean) =>
      api.overview.save.mutate({
        netWorthAssets: client.getQueryData<AppData>(["wealth"])?.overview?.netWorthAssets ?? [
          ...netWorthAssets,
        ],
        subtractCommitted,
      }),
    onSuccess: (overview) =>
      client.setQueryData<AppData>(["wealth"], (previous) => previous && { ...previous, overview }),
  });
  return {
    on: save.isPending ? save.variables : subtractsCommitted(data.overview),
    set: (next: boolean) => save.mutate(next),
    failed: save.isError,
    dismiss: () => save.reset(),
  };
}

// Regular payments still to leave this month, from the same ledger Overview and Analysis read.
export function useCommittedSpending(data: AppData, enabled: boolean) {
  const [today] = useState(() => new Date().toLocaleDateString("en-CA"));
  const window = useMemo(
    () => analysisWindow(data.currentMonth, HISTORY, today),
    [data.currentMonth, today],
  );
  const ledger = useLedger(fetchRange(window), enabled);
  const committed = useMemo(() => {
    if (!enabled || !ledger.ready) return null;
    const analysis = buildAnalysis(ledger.entries, "GBP", window);
    return committedSpending(recurringPayments(analysis.history, window.asOf), window.asOf);
  }, [enabled, ledger.ready, ledger.entries, window]);
  const failed = enabled && !committed && !!ledger.query.error;
  return { committed, failed, loading: enabled && !committed && !failed };
}
