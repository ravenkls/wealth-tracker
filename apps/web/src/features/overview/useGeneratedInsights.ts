import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api, backgroundApi } from "../../lib/api";
import { errorMessage } from "../../lib/data";
import type { Insight } from "./insights";

type InsightsState = Awaited<ReturnType<typeof api.insights.get.query>>;
type Page = NonNullable<InsightsState["insights"]>[number]["page"];
export const insightsKey = ["insights"];
const pages: Record<Page, string> = {
  history: "/history",
  accounts: "/accounts",
  budget: "/budget",
  spending: "/analysis",
  categories: "/analysis?tab=categories",
  merchants: "/analysis?tab=merchants",
  recurring: "/analysis?tab=recurring",
  trends: "/analysis?tab=trends",
  patterns: "/analysis?tab=patterns",
  transactions: "/analysis?tab=transactions",
};

// The insights Gemini wrote from the latest snapshot, and the means to have them rewritten.
export function useGeneratedInsights() {
  const client = useQueryClient();
  const query = useQuery({
    queryKey: insightsKey,
    queryFn: () => backgroundApi.insights.get.query(),
    // A generation takes a few minutes; look in on it until it lands.
    refetchInterval: (current) => (current.state.data?.status === "generating" ? 4000 : false),
  });
  const regenerate = useMutation({
    mutationFn: () => api.insights.regenerate.mutate(),
    onSuccess: (state) => client.setQueryData(insightsKey, state),
  });
  const state = query.data;
  return {
    // Without Gemini on the server there is nothing to offer.
    available: !!state?.configured,
    generating: state?.status === "generating" || regenerate.isPending,
    // Already in the order Gemini ranked them.
    insights:
      state?.insights?.map((insight, index): Insight => ({
        id: `generated:${index}`,
        tone: insight.tone,
        title: insight.title,
        detail: insight.detail,
        to: pages[insight.page],
        weight: -index,
      })) ?? null,
    generatedAt: state?.generatedAt ?? null,
    // What the worker is doing right now, while one is being written.
    progress: state?.status === "generating" ? state.progress : null,
    error: regenerate.error ? errorMessage(regenerate.error) : (state?.error ?? null),
    regenerate: () => regenerate.mutate(),
  };
}
export type GeneratedInsights = ReturnType<typeof useGeneratedInsights>;
