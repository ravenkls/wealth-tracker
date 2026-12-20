import { useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "./api";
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
