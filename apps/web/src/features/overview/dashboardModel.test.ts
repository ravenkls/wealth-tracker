import { describe, expect, it } from "vitest";
import { month, pence } from "@wealth/domain";
import type { BudgetPlan, BudgetTracking, Snapshot } from "@wealth/domain";
import type { Highlight } from "../analysis/highlights";
import { analysisWindow, buildAnalysis, unusualTransactions } from "../analysis/ledgerModel";
import type { LedgerEntry } from "../analysis/ledgerModel";
import { recurringPayments } from "../analysis/recurring";
import {
  accountMovers,
  debtOwed,
  holdings,
  largestPayments,
  netWorthStory,
  regularOutgoings,
  upcomingPayments,
} from "./dashboardModel";
import { rankInsights, spendingInsights, wealthInsights } from "./insights";

type Balance = Snapshot["balances"][number];
const balance = (accountId: string, kind: Balance["kind"], value: number): Balance => ({
  accountId,
  name: accountId,
  kind,
  balance: pence(value),
});
function snapshot(period: string, patch: Partial<Snapshot> = {}): Snapshot {
  const balances = patch.balances ?? [];
  const investments = patch.investments ?? [];
  const sum = (kinds: Balance["kind"][]) =>
    balances
      .filter((row) => kinds.includes(row.kind))
      .reduce((total, row) => total + row.balance, 0);
  const cash = pence(sum(["cash", "debt"]));
  const investmentTotal = pence(
    sum(["investment"]) + investments.reduce((total, row) => total + row.total, 0),
  );
  const pensions = pence(sum(["pension"]));
  return {
    month: month(period),
    version: 1,
    source: "current",
    capturedAt: `${period}-10T09:00:00.000Z`,
    createdAt: `${period}-10T09:00:00.000Z`,
    updatedAt: `${period}-10T09:00:00.000Z`,
    balances,
    investments,
    cash,
    investmentTotal,
    pensions,
    total: pence(cash + investmentTotal + pensions),
    notes: "",
    periodIncome: null,
    cashPensionContributions: null,
    ...patch,
  };
}
const isa = (positions: [string, number, number][]): Snapshot["investments"][number] => ({
  connectionId: "isa",
  name: "Stocks ISA",
  accountType: "isa",
  cash: pence(0),
  fetchedAt: "2026-09-10T09:00:00.000Z",
  total: pence(positions.reduce((total, [, , value]) => total + value, 0)),
  positions: positions.map(([ticker, quantity, value]) => ({
    ticker,
    name: ticker,
    quantity,
    value: pence(value),
  })),
});
const totals = (period: string, cash: number) =>
  snapshot(period, { balances: [balance("current", "cash", cash)] });

let sequence = 0;
function entry(date: string, amount: number, patch: Partial<LedgerEntry> = {}): LedgerEntry {
  return {
    key: `k${sequence}`,
    accountId: "account",
    id: `id${sequence++}`,
    version: 0,
    status: "complete",
    date,
    amount,
    currency: "GBP",
    categoryId: "food",
    category: "Food",
    countsAs: "spending",
    merchant: "Shop",
    description: "CARD",
    account: "Current",
    ...patch,
  };
}

describe("accountMovers", () => {
  const before = snapshot("2026-08", {
    balances: [
      balance("current", "cash", 100000),
      balance("savings", "cash", 500000),
      balance("card", "debt", -20000),
      balance("closed", "cash", 4000),
      balance("pension", "pension", 900000),
    ],
    investments: [isa([["VWRP", 10, 200000]])],
  });
  const after = snapshot("2026-09", {
    balances: [
      balance("current", "cash", 130000),
      balance("savings", "cash", 500000),
      balance("card", "debt", -95000),
      balance("crypto", "investment", 60000),
      balance("pension", "pension", 950000),
    ],
    investments: [isa([["VWRP", 10, 190000]])],
  });
  it("ranks accounts by how far they moved and counts the ones that didn't", () => {
    const result = accountMovers(after, before, ["cash", "investments", "pensions"]);
    expect(result.movers.map((mover) => [mover.id, mover.change, mover.note])).toEqual([
      ["card", -75000, null],
      ["crypto", 60000, "new"],
      ["pension", 50000, null],
      ["current", 30000, null],
      ["isa", -10000, null],
      ["closed", -4000, "gone"],
    ]);
    expect(result.unchanged).toBe(1);
  });
  it("follows the selected assets and has nothing to say without account balances", () => {
    expect(accountMovers(after, before, ["investments"]).movers.map((mover) => mover.id)).toEqual([
      "crypto",
      "isa",
    ]);
    expect(accountMovers(after, undefined, ["cash"]).movers).toEqual([]);
    expect(accountMovers(after, { ...before, source: "historical" }, ["cash"]).movers).toEqual([]);
  });
});

describe("holdings", () => {
  it("separates price movement from buying and selling", () => {
    const before = snapshot("2026-08", {
      investments: [
        isa([
          ["VWRP", 10, 100000],
          ["GOLD", 5, 50000],
        ]),
      ],
    });
    // VWRP: twice the units at a 10% higher price. GOLD: same units, 20% lower.
    const after = snapshot("2026-09", {
      investments: [
        isa([
          ["VWRP", 20, 220000],
          ["GOLD", 5, 40000],
          ["NEW", 1, 9000],
        ]),
      ],
    });
    const result = holdings(after, before);
    expect(result.rows.map((row) => row.ticker)).toEqual(["VWRP", "GOLD", "NEW"]);
    expect(result.rows[0]!.priceChange).toBeCloseTo(0.1);
    expect(result.rows[1]!.priceChange).toBeCloseTo(-0.2);
    expect(result.rows[2]!.priceChange).toBeNull();
    expect(result.total).toBe(269000);
    expect(result.rows[0]!.share).toBeCloseTo(220000 / 269000);
    // Weighted by what was held before: (100000 × 10% − 50000 × 20%) / 150000.
    expect(result.priceMove).toBeCloseTo(0);
    expect(holdings(after, undefined).priceMove).toBeNull();
  });
  it("includes uninvested cash and investment accounts recorded as a balance", () => {
    const account = { ...isa([["VWRP", 10, 100000]]), cash: pence(5000), total: pence(105000) };
    const before = snapshot("2026-08", {
      investments: [account],
      balances: [balance("coinbase", "investment", 20000)],
    });
    const after = snapshot("2026-09", {
      investments: [{ ...isa([["VWRP", 10, 110000]]), cash: pence(5000), total: pence(115000) }],
      balances: [
        balance("coinbase", "investment", 85000),
        balance("empty", "investment", 0),
        balance("current", "cash", 300000),
        balance("workplace", "pension", 900000),
      ],
    });
    const result = holdings(after, before);
    expect(result.rows.map((row) => [row.ticker, row.kind, row.value])).toEqual([
      ["VWRP", "position", 110000],
      ["account:coinbase", "account", 85000],
      ["cash", "cash", 5000],
    ]);
    // The whole of recorded investments, not only what a broker itemises.
    expect(result.total).toBe(200000);
    expect(result.total).toBe(Number(after.investmentTotal));
    expect(result.rows[1]).toMatchObject({ share: 0.425, priceChange: null });
    // A bigger balance may be a deposit, so only priced positions move the figure.
    expect(result.priceMove).toBeCloseTo(0.1);
    expect(result.unpriced).toEqual(["coinbase"]);
  });
});

describe("netWorthStory", () => {
  it("finds a run, a new high and the reading a year back", () => {
    const story = netWorthStory(
      [
        totals("2025-09", 500000),
        totals("2026-06", 480000),
        totals("2026-07", 490000),
        totals("2026-08", 510000),
        totals("2026-09", 530000),
      ],
      ["cash"],
    )!;
    expect(story.streak).toBe(3);
    expect(story.direction).toBe(1);
    expect(story.streakFrom?.month).toBe("2026-06");
    expect(story.isHigh).toBe(true);
    expect(story.peak?.month).toBe("2026-08");
    expect(story.yearAgo?.total).toBe(500000);
  });
  it("stops a run at a flat reading and needs history before calling a high", () => {
    const story = netWorthStory(
      [totals("2026-07", 100), totals("2026-08", 100), totals("2026-09", 90)],
      ["cash"],
    )!;
    expect(story.streak).toBe(1);
    expect(story.direction).toBe(-1);
    expect(story.isHigh).toBe(false);
    expect(netWorthStory([totals("2026-08", 1), totals("2026-09", 2)], ["cash"])!.isHigh).toBe(
      false,
    );
    expect(netWorthStory([], ["cash"])).toBeNull();
  });
});

describe("regular payments", () => {
  const entries = [
    ...["2026-06-01", "2026-07-01", "2026-08-01", "2026-09-01"].map((date) =>
      entry(date, -100000, { merchant: "Landlord", categoryId: "bills", category: "Bills" }),
    ),
    ...["2026-06-20", "2026-07-20", "2026-08-20"].map((date) =>
      entry(date, -1000, { merchant: "Music" }),
    ),
    entry("2026-09-20", -1200, { merchant: "Music" }),
    ...["2026-05-28", "2026-06-28", "2026-07-28", "2026-08-28"].map((date) =>
      entry(date, 300000, { merchant: "Employer", categoryId: "salary", category: "Salary" }),
    ),
    ...["2026-01-05", "2026-02-05", "2026-03-05"].map((date) =>
      entry(date, -2000, { merchant: "Old Gym" }),
    ),
  ];
  const recurring = recurringPayments(entries, "2026-09-25");
  it("lists what lands in the window, in date order, split by direction", () => {
    const upcoming = upcomingPayments(recurring, "2026-09-25", 7);
    expect(upcoming.until).toBe("2026-10-02");
    expect(upcoming.rows.map((payment) => payment.merchant)).toEqual(["Employer", "Landlord"]);
    expect(upcoming.moneyOut).toBe(100000);
    expect(upcoming.moneyIn).toBe(300000);
  });
  it("totals only the outgoings still running and notices a recent price rise", () => {
    const regular = regularOutgoings(recurring, "2026-09-25");
    expect(regular.count).toBe(2);
    expect(regular.monthly).toBeCloseTo(101200);
    expect(regular.priceRises).toBe(1);
  });
  it("doesn't call a payment unusual when it lands every month", () => {
    const groceries = Array.from({ length: 6 }, (_, index) =>
      entry(`2026-09-${String(index + 2).padStart(2, "0")}`, -1500, {
        categoryId: "bills",
        category: "Bills",
        merchant: "Water",
      }),
    );
    const oneOff = entry("2026-09-15", -90000, {
      categoryId: "bills",
      category: "Bills",
      merchant: "Boiler Repair",
    });
    const analysis = buildAnalysis(
      [...entries, ...groceries, oneOff],
      "GBP",
      analysisWindow("2026-09", 6, "2026-09-25"),
    );
    const unusual = unusualTransactions(analysis);
    expect(unusual.map((item) => item.entry.merchant).sort()).toEqual([
      "Boiler Repair",
      "Landlord",
    ]);
    const largest = largestPayments(analysis, unusual, recurring, 2);
    expect(largest.map((payment) => [payment.entry.merchant, payment.typical !== null])).toEqual([
      ["Landlord", false],
      ["Boiler Repair", true],
    ]);
  });
});

describe("insights", () => {
  const plan = {
    emergencyAccountIds: ["savings"],
    emergencyMonths: 3,
    expenses: [
      {
        id: "rent",
        name: "Rent",
        amount: pence(100000),
        frequency: "monthly",
        essential: true,
        destinationId: null,
      },
    ],
  } as unknown as BudgetPlan;
  const history = [
    snapshot("2026-06", {
      balances: [balance("savings", "cash", 200000), balance("card", "debt", -10000)],
    }),
    snapshot("2026-07", {
      balances: [balance("savings", "cash", 190000), balance("card", "debt", -10000)],
    }),
    snapshot("2026-08", {
      balances: [balance("savings", "cash", 180000), balance("card", "debt", -15000)],
    }),
    snapshot("2026-09", {
      balances: [balance("savings", "cash", 150000), balance("card", "debt", -60000)],
    }),
  ];
  const projections = {
    recentRate: -0.1,
    previousRate: 0.02,
    yearRate: -0.03,
    cashGoal: { reached: false, month: month("2028-03"), months: 18 },
    deposit: null,
  } as unknown as Parameters<typeof wealthInsights>[0]["projections"];
  it("reads debts, savings, reserves and goals out of the recorded history", () => {
    const items = wealthInsights({
      snapshots: history,
      assets: ["cash"],
      plan,
      projections,
      plannedSavingsRate: 0.15,
    });
    const byId = new Map(items.map((item) => [item.id, item]));
    expect([...byId.keys()].sort()).toEqual([
      "cash-goal",
      "debt",
      "emergency",
      "plan-gap",
      "savings-trend",
      "streak",
    ]);
    expect(byId.get("streak")).toMatchObject({
      tone: "bad",
      title: "Net worth has fallen 3 readings running",
      detail: "Down £1,000 since June 2026.",
    });
    expect(byId.get("debt")).toMatchObject({
      tone: "bad",
      title: "Debts grew by £450",
      detail: "£600 owed across 1 account, £150 in August.",
    });
    expect(byId.get("savings-trend")!.title).toBe("Savings rate is down 12 points");
    expect(byId.get("plan-gap")!.title).toBe("Saving 18 points below plan");
    expect(byId.get("emergency")).toMatchObject({
      tone: "neutral",
      title: "Emergency fund covers 1.5 of 3 months",
      detail: "£1,500 short of your target at £1,000 of essentials a month.",
    });
    expect(byId.get("cash-goal")!.title).toBe("Cash savings goal on course for March 2028");
  });
  it("stays quiet when nothing is recorded or nothing has moved enough to matter", () => {
    const input = {
      assets: ["cash" as const],
      plan: null,
      projections: null,
      plannedSavingsRate: null,
    };
    expect(wealthInsights({ ...input, snapshots: [] })).toEqual([]);
    expect(
      wealthInsights({
        ...input,
        snapshots: [totals("2026-08", 100000), totals("2026-09", 100500)],
      }),
    ).toEqual([]);
    expect(debtOwed(undefined)).toEqual({ accounts: 0, owed: 0 });
  });
  it("links spending highlights into Analysis and reports the budget", () => {
    const highlights: Highlight[] = [
      { id: "pace", tone: "bad", title: "Spending is 20% above your usual pace", detail: "" },
      { id: "rise:cat 1", tone: "bad", title: "Food is up 40%", detail: "" },
      { id: "mystery", tone: "neutral", title: "Unknown", detail: "" },
    ];
    const category = (name: string, status: "over" | "on-track", spent: number) => ({
      name,
      analysisCategoryIds: [name],
      budget: pence(10000),
      allowance: pence(5000),
      spent: pence(spent),
      status,
    });
    const tracking: BudgetTracking = {
      categories: [
        category("Food", "over", 14000),
        category("Travel", "over", 30000),
        category("Bills", "on-track", 1000),
      ],
      score: 0.33,
      onTrack: 1,
      tracked: 3,
      unbudgeted: pence(0),
    };
    const items = spendingInsights({ highlights, tracking, upcoming: null });
    expect(items.map((item) => [item.id, item.to])).toEqual([
      ["pace", "/analysis"],
      ["rise:cat 1", "/analysis?tab=categories&category=cat%201"],
      ["budget-over", "/analysis"],
    ]);
    expect(items[2]).toMatchObject({
      title: "2 budget categories are over",
      detail: "Travel £200 over, Food £40 over.",
    });
    const calm = spendingInsights({
      highlights: [],
      tracking: {
        ...tracking,
        categories: [category("Bills", "on-track", 1000)],
        onTrack: 2,
        tracked: 2,
      },
      upcoming: null,
    });
    expect(calm.map((item) => item.id)).toEqual(["budget-on-track"]);
  });
  it("leads with the heaviest insight on each subject before repeating one", () => {
    const insight = (id: string, weight: number) => ({
      id,
      tone: "neutral" as const,
      title: id,
      detail: "",
      to: "/",
      weight,
    });
    expect(
      rankInsights([
        insight("plan-gap", 72),
        insight("emergency", 68),
        insight("savings-trend", 78),
        insight("rise:a", 70),
        insight("fall:b", 42),
        insight("debt", 30),
      ]).map((item) => item.id),
    ).toEqual(["savings-trend", "rise:a", "emergency", "debt", "plan-gap", "fall:b"]);
  });
});
