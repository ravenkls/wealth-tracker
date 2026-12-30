import { useEffect } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { api, backgroundApi } from "./api";
export type AppData = Awaited<ReturnType<typeof api.bootstrap.query>>;
// Transactions are imported from any connected bank, whichever service it is connected through.
export const hasTransactionFeed = (data: Pick<AppData, "bankConnections">) =>
  data.bankConnections.length > 0;
export function useAppData(enabled = true) {
  return useQuery({
    enabled,
    queryKey: ["wealth"],
    queryFn: () => api.bootstrap.query(),
    refetchOnWindowFocus: true,
  });
}
/**
 * Connected balances are read on a schedule, so an open app loads them again every five
 * minutes. It asks in the background, which does not keep the login session alive.
 */
export function useScheduledReload() {
  const client = useQueryClient();
  useEffect(() => {
    const key = ["wealth"];
    const timer = setInterval(async () => {
      if (document.visibilityState !== "visible" || client.isMutating()) return;
      const loaded = client.getQueryState(key)?.dataUpdatedAt;
      try {
        const next = await backgroundApi.bootstrap.query();
        // Anything loaded or saved while this was asked is newer than its answer.
        if (client.getQueryState(key)?.dataUpdatedAt === loaded && !client.isMutating())
          client.setQueryData(key, next);
      } catch {
        // The next reload, or the next visit, tries again.
      }
    }, 300000);
    return () => clearInterval(timer);
  }, [client]);
}
export function useRefresh() {
  const client = useQueryClient();
  return () => {
    // A recorded snapshot sets new insights writing, so they are looked up again with the rest.
    void client.invalidateQueries({ queryKey: ["insights"] });
    return client.invalidateQueries({ queryKey: ["wealth"] });
  };
}
export function errorMessage(error: unknown) {
  return error instanceof Error ? error.message : "Something went wrong. Please retry.";
}
