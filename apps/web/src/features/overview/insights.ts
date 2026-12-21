import { emergencyCoverage, formatMonth } from "@wealth/domain";
import type { BudgetPlan, BudgetTracking, projectSavings, Snapshot } from "@wealth/domain";
import { formatPounds } from "../../lib/money";
import type { Highlight } from "../analysis/highlights";
import { formatDate } from "../analysis/highlights";
import { debtOwed, netWorthStory } from "./dashboardModel";
import type { upcomingPayments } from "./dashboardModel";
import type { AssetKind } from "./assetSelection";

export interface Insight {
  id: string;
  tone: "good" | "bad" | "neutral";
  title: string;
  detail: string;
  // Where the numbers behind it live.
  to: string;
  // Higher is shown first.
  weight: number;
}
const rate = (value: number) => `${(value * 100).toFixed(1)}%`;
const points = (value: number) => {
  const rounded = Math.round(Math.abs(value) * 100);
  return `${rounded} ${rounded === 1 ? "point" : "points"}`;
};
const shortMonth = (value: Snapshot["month"]) => formatMonth(value).split(" ")[0]!;
const MATERIAL = 10000;

// What the recorded balances, plan and projections say that is worth a glance.
export function wealthInsights(input: {
  snapshots: readonly Snapshot[];
  assets: readonly AssetKind[];
  plan: BudgetPlan | null;
  projections: ReturnType<typeof projectSavings>;
  plannedSavingsRate: number | null;
}): Insight[] {
  const { snapshots, plan, projections } = input;
  const items: Insight[] = [];
  const latest = snapshots.at(-1);
  if (!latest) return items;
  const previous = snapshots.at(-2);
  const story = netWorthStory(snapshots, input.assets);
  if (story?.isHigh)
    items.push({
      id: "high",
      tone: "good",
      title: "Highest net worth you’ve recorded",
      detail: `${formatPounds(story.latest.total - story.peak!.total)} above the previous peak in ${formatMonth(story.peak!.month)}.`,
      to: "/history",
      weight: 76,
    });
  if (story && story.streak >= 3 && story.streakFrom && !(story.isHigh && story.direction > 0)) {
    const moved = story.latest.total - story.streakFrom.total;
    items.push({
      id: "streak",
      tone: story.direction > 0 ? "good" : "bad",
      title: `Net worth has ${story.direction > 0 ? "risen" : "fallen"} ${story.streak} readings running`,
      detail: `${story.direction > 0 ? "Up" : "Down"} ${formatPounds(Math.abs(moved))} since ${formatMonth(story.streakFrom.month)}.`,
      to: "/history",
      weight: story.direction > 0 ? 62 : 74,
    });
  }
  if (story?.yearAgo && Math.abs(story.latest.total - story.yearAgo.total) >= MATERIAL) {
    const moved = story.latest.total - story.yearAgo.total;
    const share =
      story.yearAgo.total > 0
        ? ` (${Math.round((Math.abs(moved) / story.yearAgo.total) * 100)}%)`
        : "";
    items.push({
      id: "year",
      tone: moved > 0 ? "good" : "bad",
      title: `${moved > 0 ? "Up" : "Down"} ${formatPounds(Math.abs(moved))}${share} on a year ago`,
      detail: `${formatPounds(story.yearAgo.total)} in ${formatMonth(story.yearAgo.month)}, ${formatPounds(story.latest.total)} now.`,
      to: "/history",
      weight: 50,
    });
  }
  const debt = debtOwed(latest);
  const debtBefore = debtOwed(previous);
  if (previous && Math.abs(debt.owed - debtBefore.owed) >= MATERIAL) {
    const grew = debt.owed > debtBefore.owed;
    items.push({
      id: "debt",
      tone: grew ? "bad" : "good",
      title: `Debts ${grew ? "grew" : "fell"} by ${formatPounds(Math.abs(debt.owed - debtBefore.owed))}`,
      detail: debt.owed
        ? `${formatPounds(debt.owed)} owed across ${debt.accounts} ${debt.accounts === 1 ? "account" : "accounts"}, ${formatPounds(debtBefore.owed)} in ${shortMonth(previous.month)}.`
        : `Nothing owed now, down from ${formatPounds(debtBefore.owed)} in ${shortMonth(previous.month)}.`,
      to: "/accounts",
      weight: grew ? 80 : 52,
    });
  }
  if (
    projections &&
    projections.recentRate !== null &&
    projections.previousRate !== null &&
    Math.abs(projections.recentRate - projections.previousRate) >= 0.03
  ) {
    const moved = projections.recentRate - projections.previousRate;
    items.push({
      id: "savings-trend",
      tone: moved > 0 ? "good" : "bad",
      title: `Savings rate is ${moved > 0 ? "up" : "down"} ${points(moved)}`,
      detail: `${rate(projections.recentRate)} across your last three readings, ${rate(projections.previousRate)} across the three before.`,
      to: "/history",
      weight: moved > 0 ? 56 : 78,
    });
  }
  if (
    projections &&
    projections.yearRate !== null &&
    input.plannedSavingsRate !== null &&
    Math.abs(projections.yearRate - input.plannedSavingsRate) >= 0.05
  ) {
    const gap = projections.yearRate - input.plannedSavingsRate;
    items.push({
      id: "plan-gap",
      tone: gap > 0 ? "good" : "bad",
      title: `Saving ${points(gap)} ${gap > 0 ? "above" : "below"} plan`,
      detail: `${rate(projections.yearRate)} of income saved in ${latest.month.slice(0, 4)} against a planned ${rate(input.plannedSavingsRate)}.`,
      to: "/budget/plan",
      weight: gap > 0 ? 54 : 72,
    });
  }
  if (plan) {
    const coverage = emergencyCoverage(plan, snapshots);
    const months = coverage.current?.months;
    if (!coverage.configurationReason && months != null && coverage.targetMonths !== null) {
      const met = coverage.shortfall === 0;
      items.push({
        id: "emergency",
        tone: met ? "good" : months < coverage.targetMonths / 2 ? "bad" : "neutral",
        title: met
          ? `Emergency fund covers ${months.toFixed(1)} months`
          : `Emergency fund covers ${months.toFixed(1)} of ${coverage.targetMonths} months`,
        detail: met
          ? `Your ${coverage.targetMonths}-month target is met.`
          : `${formatPounds(coverage.shortfall ?? 0)} short of your target at ${formatPounds(coverage.monthlyEssentials)} of essentials a month.`,
        to: "/budget/plan",
        weight: met ? 30 : 68,
      });
    }
  }
  const goals = [
    { id: "cash-goal", label: "Cash savings goal", arrival: projections?.cashGoal ?? null },
    { id: "deposit-goal", label: "House deposit", arrival: projections?.deposit?.arrival ?? null },
  ];
  for (const goal of goals) {
    if (!goal.arrival) continue;
    if (goal.arrival.reached)
      items.push({
        id: goal.id,
        tone: "good",
        title: `${goal.label} reached`,
        detail: "Set a new target in your budget to keep a goal in view.",
        to: "/budget/plan",
        weight: 64,
      });
    else if (goal.arrival.month)
      items.push({
        id: goal.id,
        tone: "neutral",
        title: `${goal.label} on course for ${formatMonth(goal.arrival.month)}`,
        detail: `${goal.arrival.months} ${goal.arrival.months === 1 ? "month" : "months"} away at your recent saving rate.`,
        to: "/budget/plan",
        weight: 34,
      });
  }
  return items;
}

const spendingWeights: Record<string, { to: string; bad: number; other: number }> = {
  pace: { to: "/analysis", bad: 84, other: 58 },
  rise: { to: "/analysis?tab=categories", bad: 70, other: 70 },
  fall: { to: "/analysis?tab=categories", bad: 42, other: 42 },
  rate: { to: "/analysis", bad: 60, other: 48 },
  saved: { to: "/analysis", bad: 50, other: 50 },
  price: { to: "/analysis?tab=recurring", bad: 66, other: 44 },
  new: { to: "/analysis?tab=recurring", bad: 46, other: 46 },
  "new-merchants": { to: "/analysis?tab=merchants", bad: 22, other: 22 },
  unusual: { to: "/analysis?tab=patterns", bad: 60, other: 60 },
  year: { to: "/analysis?tab=trends", bad: 36, other: 36 },
  uncategorised: { to: "/analysis?tab=transactions", bad: 18, other: 18 },
};
// The Analysis highlights, budget tracking and regular payments, as links into Analysis.
export function spendingInsights(input: {
  highlights: readonly Highlight[];
  tracking: BudgetTracking | null;
  upcoming: ReturnType<typeof upcomingPayments> | null;
}): Insight[] {
  const items: Insight[] = input.highlights.flatMap((highlight) => {
    const [kind, ...rest] = highlight.id.split(":");
    const known = spendingWeights[kind!];
    if (!known) return [];
    const subject = rest.join(":");
    return [
      {
        ...highlight,
        to:
          (kind === "rise" || kind === "fall") && subject
            ? `${known.to}&category=${encodeURIComponent(subject)}`
            : known.to,
        weight: highlight.tone === "bad" ? known.bad : known.other,
      },
    ];
  });
  const tracking = input.tracking;
  if (tracking?.tracked) {
    const over = tracking.categories
      .filter((category) => category.status === "over")
      .sort((a, b) => b.spent - b.budget - (a.spent - a.budget));
    if (over.length)
      items.push({
        id: "budget-over",
        tone: "bad",
        title:
          over.length === 1
            ? `${over[0]!.name} is over budget`
            : `${over.length} budget categories are over`,
        detail: `${over
          .slice(0, 2)
          .map(
            (category) => `${category.name} ${formatPounds(category.spent - category.budget)} over`,
          )
          .join(", ")}${over.length > 2 ? ` and ${over.length - 2} more` : ""}.`,
        to: "/analysis",
        weight: 88,
      });
    else if (tracking.tracked >= 2 && tracking.onTrack === tracking.tracked)
      items.push({
        id: "budget-on-track",
        tone: "good",
        title: "Every budget category is on pace",
        detail: `${tracking.tracked} categories are within what you’d expect by today.`,
        to: "/analysis",
        weight: 40,
      });
  }
  const upcoming = input.upcoming;
  const due = upcoming?.rows.filter((payment) => payment.direction === "out") ?? [];
  if (upcoming && due.length)
    items.push({
      id: "upcoming",
      tone: "neutral",
      title: `${formatPounds(upcoming.moneyOut)} of regular payments due this week`,
      detail: `${due
        .slice(0, 2)
        .map((payment) => `${payment.merchant} ${formatDate(payment.next)}`)
        .join(", ")}${due.length > 2 ? ` and ${due.length - 2} more` : ""}.`,
      to: "/analysis?tab=recurring",
      weight: 44,
    });
  return items;
}

const topics: Record<string, string> = {
  "savings-trend": "savings",
  "plan-gap": "savings",
  high: "net worth",
  streak: "net worth",
  year: "net worth",
  rise: "category",
  fall: "category",
  price: "regular",
  new: "regular",
  upcoming: "regular",
};
// Most important first, but a second insight on a subject waits until every subject has had one.
export function rankInsights(items: readonly Insight[]) {
  const sorted = [...items].sort((a, b) => b.weight - a.weight);
  const seen = new Set<string>();
  const repeats: Insight[] = [];
  const leading = sorted.filter((item) => {
    const kind = item.id.split(":")[0]!;
    const topic = topics[kind] ?? kind;
    if (!seen.has(topic)) return seen.add(topic);
    repeats.push(item);
    return false;
  });
  return [...leading, ...repeats];
}
