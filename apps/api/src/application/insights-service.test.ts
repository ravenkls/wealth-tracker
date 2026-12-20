import { month, pence, type BudgetPlan, type Snapshot } from "@wealth/domain";
import { expect, it, vi } from "vitest";
import { GeminiError } from "../integrations/gemini";
import type { AgentModel, ToolCall } from "../integrations/gemini-chat";
import { ConflictError } from "../storage/errors";
import type { Records, Stored } from "../storage/records";
import type { CategorisationService } from "./categorisation";
import type { WealthService } from "./wealth-service";
import { buildInsightsData, type InsightsSource } from "./insights-data";
import { InsightsService, type StoredInsights } from "./insights-service";
import type { LedgerEntry } from "./ledger";
import { InputError } from "./snapshot-service";

const snapshot = (
  value: string,
  cash: number,
  investments: number,
  pensions: number,
): Snapshot => ({
  month: month(value),
  version: 1,
  source: "current",
  capturedAt: `${value}-02T09:00:00.000Z`,
  createdAt: `${value}-02T09:00:00.000Z`,
  updatedAt: `${value}-02T09:00:00.000Z`,
  balances: [
    { accountId: "a", name: "Current", kind: "cash", balance: pence(cash + 50000) },
    { accountId: "b", name: "Card", kind: "debt", balance: pence(-50000) },
    { accountId: "c", name: "Workplace pension", kind: "pension", balance: pence(pensions) },
  ],
  investments: [
    {
      connectionId: "t212",
      name: "ISA",
      accountType: "isa",
      total: pence(investments),
      cash: pence(0),
      fetchedAt: `${value}-02T09:00:00.000Z`,
      positions: [{ ticker: "VWRL", name: "All-World", quantity: 12.5, value: pence(investments) }],
    },
  ],
  cash: pence(cash),
  investmentTotal: pence(investments),
  pensions: pence(pensions),
  total: pence(cash + investments + pensions),
  notes: value === "2026-12" ? "Bonus month" : "",
  periodIncome: pence(300000),
  cashPensionContributions: pence(0),
});
const plan = {
  expenses: [
    {
      id: "1",
      name: "Rent",
      amount: pence(90000),
      frequency: "monthly",
      destinationId: null,
      essential: true,
      category: "Housing",
    },
    { id: "2", name: "Insurance", amount: pence(60000), frequency: "annual", destinationId: null },
  ],
  savingsAllocations: [
    { id: "3", name: "ISA", amount: pence(40000), frequency: "monthly", destinationId: null },
  ],
  cashGoal: pence(1000000),
  endOfYearGoal: null,
  depositGoal: null,
  emergencyAccountIds: [],
  emergencyMonths: 3,
} as unknown as BudgetPlan;
const source = (overrides: Partial<InsightsSource> = {}): InsightsSource => ({
  snapshots: [
    snapshot("2026-11", 400000, 900000, 2000000),
    snapshot("2026-12", 450000, 950000, 2050000),
  ],
  metrics: [
    { month: month("2026-11"), result: { status: "unavailable", reason: "First reading." } },
    {
      month: month("2026-12"),
      result: {
        status: "complete",
        start: "2026-11-02T09:00:00.000Z",
        end: "2026-12-02T09:00:00.000Z",
        cashSaved: pence(50000),
        saved: pence(90000),
        income: pence(300000),
        spending: pence(210000),
        rate: 0.3,
        investmentFlows: pence(40000),
        investmentIncome: pence(0),
      },
    },
  ],
  budget: { version: 1, plan },
  budgetSummary: {
    income: pence(300000),
    spending: pence(95000),
    explicitSavings: pence(40000),
    surplus: pence(165000),
    plannedSavingsRate: 0.68,
  } as InsightsSource["budgetSummary"],
  projections: {
    monthlySaved: pence(90000),
    monthlyCash: pence(50000),
    yearRate: 0.3,
    recentRate: null,
    previousRate: null,
    projectedYearEndCash: pence(450000),
    cashGoal: { reached: false, month: month("2027-11"), months: 11 },
    deposit: null,
  } as InsightsSource["projections"],
  overview: null,
  ...overrides,
});
const entry = (date: string, amount: number, merchant: string, extra: Partial<LedgerEntry> = {}) =>
  ({
    date,
    amount,
    currency: "GBP",
    merchant,
    description: merchant.toUpperCase(),
    category: "Groceries",
    countsAs: "spending",
    account: "Current Account - A Person",
    ...extra,
  }) as LedgerEntry;
const entries = [
  entry("2026-12-03", -4500, "Tesco"),
  entry("2026-11-20", -1200, "Tesco"),
  entry("2026-11-01", 300000, "Employer", { category: null }),
  entry("2026-11-05", -40000, "Vanguard", { category: "Investing", countsAs: "saving" }),
  entry("2026-12-30", -999, "Later this month"),
  entry("2026-12-04", -700, "Cafe", { currency: "EUR" }),
];

it("turns a user's records into tables and plan facts", () => {
  const { tables, facts } = buildInsightsData({
    source: source(),
    entries,
    entriesComplete: false,
    categories: [
      { name: "Groceries", budgetCategory: "Food" },
      { name: "Investing", countsAs: "saving" },
    ],
    today: "2026-12-17",
  });
  const rows = (name: string) => tables.find((table) => table.name === name)!.rows;
  // Oldest first, in pounds sterling only, up to today, each with the account it is on.
  const account = "Current Account - A Person";
  expect(rows("transactions")).toEqual([
    ["2026-11-01", "2026-11", 300000, "Employer", "EMPLOYER", account, "Uncategorised", "spending"],
    ["2026-11-05", "2026-11", -40000, "Vanguard", "VANGUARD", account, "Investing", "saving"],
    ["2026-11-20", "2026-11", -1200, "Tesco", "TESCO", account, "Groceries", "spending"],
    ["2026-12-03", "2026-12", -4500, "Tesco", "TESCO", account, "Groceries", "spending"],
  ]);
  expect(rows("categories")).toEqual([
    ["Groceries", "spending", "Food"],
    ["Investing", "saving", null],
  ]);
  expect(rows("snapshots")[1]).toEqual([
    "2026-12",
    "2026-12-02",
    450000,
    950000,
    2050000,
    3450000,
    "Bonus month",
  ]);
  expect(rows("account_balances").filter((row) => row[0] === "2026-12")).toEqual([
    ["2026-12", "Current", "cash", 500000],
    ["2026-12", "Card", "debt", -50000],
    ["2026-12", "Workplace pension", "pension", 2050000],
    ["2026-12", "ISA", "investment", 950000],
  ]);
  expect(rows("holdings")[1]).toEqual(["2026-12", "ISA", "VWRL", "All-World", 12.5, 950000]);
  expect(rows("savings")).toEqual([
    ["2026-12", "2026-11-02", "2026-12-02", 300000, 90000, 210000, 0.3],
  ]);
  expect(rows("budget_lines")).toEqual([
    ["expense", "Rent", "Housing", 90000, 1],
    ["expense", "Insurance", null, 5000, 0],
    ["saving", "ISA", null, 40000, 0],
  ]);
  expect(facts).toMatchObject({
    today: "2026-12-17",
    net_worth_counts_pensions: true,
    transactions: {
      count: 4,
      first_date: "2026-11-01",
      last_date: "2026-12-03",
      note: expect.any(String),
    },
    budget: { monthly_income_pence: 300000, planned_savings_rate: 0.68, cash_goal_pence: 1000000 },
    saving_pace: {
      average_saved_per_month_pence: 90000,
      cash_goal: { expected_month: "2027-11", months_away: 11 },
    },
  });
  expect(facts).not.toHaveProperty("emergency_fund");
  expect(facts.saving_pace).not.toHaveProperty("savings_rate_last_three_readings");
});

it("leaves pensions out of net worth when the user has, and says when no bank is connected", () => {
  const { tables, facts } = buildInsightsData({
    source: source({
      overview: { netWorthAssets: ["cash", "investments"] },
      budget: null,
      budgetSummary: null,
    }),
    entries: null,
    entriesComplete: true,
    categories: [],
    today: "2026-12-17",
  });
  expect(tables.find((table) => table.name === "snapshots")!.rows[1]![5]).toBe(1400000);
  expect(tables.find((table) => table.name === "transactions")!.rows).toEqual([]);
  expect(facts.transactions).toContain("No bank is connected");
  expect(facts).not.toHaveProperty("budget");
});

// The parts of the record store the service uses, with its optimistic versions.
function memory(initial?: StoredInsights) {
  let record: Stored<StoredInsights> | null = initial
    ? { id: "current", version: 1, data: initial, createdAt: "", updatedAt: "" }
    : null;
  return {
    get: vi.fn<Records<StoredInsights>["get"]>(async () => record && structuredClone(record)),
    save: vi.fn<Records<StoredInsights>["save"]>(async (_owner, id, data, expected) => {
      if ((record?.version ?? 0) !== expected) throw new ConflictError();
      record = {
        id,
        version: expected + 1,
        data: structuredClone(data),
        createdAt: "",
        updatedAt: "",
      };
      return record;
    }),
    data: () => record?.data ?? null,
  };
}
function setup(
  options: { turns?: ToolCall[][]; initial?: StoredInsights; configured?: boolean } = {},
) {
  const records = memory(options.initial);
  let clock = Date.parse("2026-12-17T10:00:00Z");
  let index = 0;
  const model = {
    model: "test-model",
    turn: vi.fn<AgentModel["turn"]>(async () => ({
      calls: options.turns![Math.min(index++, options.turns!.length - 1)]!,
      content: { role: "model" },
      usage: { input: 1000, output: 100 },
    })),
  };
  const wealth = { bootstrap: vi.fn<WealthService["bootstrap"]>(async () => source() as never) };
  const categorisation = {
    ledger: vi.fn<CategorisationService["ledger"]>(async (_owner, _range, cursor) =>
      cursor
        ? { entries: entries.slice(3), nextCursor: null }
        : { entries: entries.slice(0, 3), nextCursor: "next" },
    ),
    status: vi.fn<CategorisationService["status"]>(
      async () => ({ categories: [{ name: "Groceries" }] }) as never,
    ),
  };
  const start = vi.fn<(owner: string) => Promise<void>>(async () => undefined);
  const service = new InsightsService(
    records,
    wealth,
    categorisation,
    model,
    options.configured ?? true,
    start,
    () => new Date(clock),
  );
  return {
    service,
    records,
    model,
    wealth,
    categorisation,
    start,
    advance: (ms: number) => (clock += ms),
  };
}
const tesco: ToolCall[][] = [
  [
    {
      name: "run_sql",
      args: { sql: "select -sum(amount_pence) from transactions where merchant = 'Tesco'" },
    },
  ],
  [
    {
      name: "submit_insights",
      args: {
        insights: [
          {
            tone: "neutral",
            page: "merchants",
            title: "Tesco took £57 since November",
            detail: "Across two visits.",
          },
        ],
      },
    },
  ],
];

it("has nothing to show before the first generation", async () => {
  expect(await setup().service.get("user")).toEqual({
    configured: true,
    status: "idle",
    insights: null,
    generatedAt: null,
    month: null,
    model: null,
    usage: null,
    progress: null,
    error: null,
  });
});

it("queues a generation, runs it over every page of transactions and keeps the result", async () => {
  const { service, records, model, start, categorisation, advance } = setup({ turns: tesco });
  expect(await service.request("user", "snapshot")).toMatchObject({
    status: "generating",
    insights: null,
  });
  expect(start).toHaveBeenCalledWith("user");
  // Asking again while one is under way starts nothing new.
  expect((await service.request("user", "manual")).status).toBe("generating");
  expect(start).toHaveBeenCalledTimes(1);
  await service.run("user");
  advance(1000);
  expect(categorisation.ledger).toHaveBeenCalledTimes(2);
  expect(categorisation.ledger.mock.calls[0]![1]).toEqual({ from: "1900-01-01", to: "2026-12-17" });
  const briefing = model.turn.mock.calls[0]![0].messages[0];
  expect(briefing).toMatchObject({
    text: expect.stringContaining("for the whole of December 2026"),
  });
  expect(briefing).toMatchObject({ text: expect.stringContaining("transactions (4 rows)") });
  expect(await service.get("user")).toEqual({
    configured: true,
    status: "idle",
    insights: [
      {
        tone: "neutral",
        page: "merchants",
        title: "Tesco took £57 since November",
        detail: "Across two visits.",
      },
    ],
    generatedAt: "2026-12-17T10:00:00.000Z",
    month: "2026-12",
    model: "test-model",
    usage: { input: 2000, output: 200, queries: 1 },
    progress: null,
    error: null,
  });
  expect(records.data()!.earlier).toEqual([
    { title: "Tesco took £57 since November", detail: "Across two visits." },
  ]);
  // A second delivery of the same job finds nothing left to do.
  await service.run("user");
  expect(model.turn).toHaveBeenCalledTimes(2);
});

it("tells the next generation what was said before and keeps the old insights while it runs", async () => {
  const { service, model, records } = setup({
    turns: tesco,
    initial: {
      result: {
        generatedAt: "2026-11-02T09:00:00.000Z",
        month: month("2026-11"),
        model: "test-model",
        insights: [{ tone: "good", page: "history", title: "Old news", detail: "From November." }],
        usage: { input: 1, output: 1, queries: 1 },
      },
      earlier: [{ title: "Old news", detail: "From November." }],
      run: null,
      error: "An earlier failure",
    },
  });
  expect(await service.request("user", "manual")).toMatchObject({
    status: "generating",
    error: null,
    insights: [{ title: "Old news" }],
  });
  await service.run("user");
  expect(model.turn.mock.calls[0]![0].messages[0]).toMatchObject({
    text: expect.stringContaining("- Old news: From November."),
  });
  expect((await service.get("user")).insights).toMatchObject([
    { title: "Tesco took £57 since November" },
  ]);
  // Written again in the same month, the new set replaces December's: only November's is off
  // limits, and December's is not remembered twice.
  model.turn.mockClear();
  await service.request("user", "manual");
  await service.run("user");
  const again = model.turn.mock.calls[0]![0].messages[0] as { text: string };
  expect(again.text).toContain("- Old news: From November.");
  expect(again.text).not.toContain("Tesco took £57");
  expect(records.data()!.earlier).toEqual([
    { title: "Tesco took £57 since November", detail: "Across two visits." },
    { title: "Old news", detail: "From November." },
  ]);
});

it("keeps the previous insights and explains when a generation fails", async () => {
  const { service, model, records } = setup({ turns: tesco });
  await service.request("user", "manual");
  model.turn.mockRejectedValueOnce(new GeminiError("Gemini quota reached. Try again later."));
  await service.run("user");
  expect(await service.get("user")).toMatchObject({
    status: "idle",
    insights: null,
    error: "Gemini quota reached. Try again later.",
  });
  expect(records.data()!.run).toBeNull();
  // An unexpected failure is not shown raw.
  await service.request("user", "manual");
  model.turn.mockRejectedValueOnce(new Error("socket hang up at 10.0.0.1"));
  await service.run("user");
  expect((await service.get("user")).error).toBe(
    "Insights could not be generated: something failed while waiting for Gemini (step 1). Try again.",
  );
});

it("shows how far a generation has got", async () => {
  const { service, model } = setup({ turns: tesco });
  await service.request("user", "manual");
  expect((await service.get("user")).progress).toBeNull();
  const seen: (string | null)[] = [];
  const answer = model.turn.getMockImplementation()!;
  model.turn.mockImplementation(async (request) => {
    // Progress is saved behind the work, so give it a moment to land.
    await new Promise((resolve) => setTimeout(resolve, 20));
    seen.push((await service.get("user")).progress);
    return answer(request);
  });
  await service.run("user");
  expect(seen).toEqual(["waiting for Gemini (step 1)", "waiting for Gemini (step 2)"]);
  expect(await service.get("user")).toMatchObject({ status: "idle", progress: null });
});

it("says where a worker died when its job is delivered again", async () => {
  const { service, records, model, advance } = setup({ turns: tesco });
  await service.request("user", "manual");
  // The first worker claims the job and is killed while Gemini's queries run.
  const claimed = (await records.get("user", "current"))!;
  await records.save(
    "user",
    "current",
    {
      ...claimed.data,
      run: {
        ...claimed.data.run!,
        startedAt: "2026-12-17T10:00:00.000Z",
        stage: "running Gemini's queries (step 4)",
      },
    },
    claimed.version,
  );
  // A duplicate delivery moments later leaves the first worker to it.
  advance(5000);
  await service.run("user");
  expect((await service.get("user")).status).toBe("generating");
  // The platform's retry a minute on means the first worker is gone.
  advance(60000);
  await service.run("user");
  expect(model.turn).not.toHaveBeenCalled();
  expect(await service.get("user")).toMatchObject({
    status: "idle",
    error: "Insights stopped unexpectedly while running Gemini's queries (step 4). Try again.",
  });
});

it("gives up and says where before the worker's own time limit cuts it off", async () => {
  vi.useFakeTimers();
  try {
    const { service, wealth, model } = setup({ turns: tesco });
    await service.request("user", "manual");
    wealth.bootstrap.mockReturnValueOnce(new Promise(() => undefined));
    const running = service.run("user");
    await vi.advanceTimersByTimeAsync(560000);
    await running;
    expect(model.turn).not.toHaveBeenCalled();
    expect(await service.get("user")).toMatchObject({
      status: "idle",
      error: "Insights ran out of time while reading your data. Try again.",
    });
  } finally {
    vi.useRealTimers();
  }
});

it("still stores the result when a progress save landed without reporting back", async () => {
  const { service, records } = setup({ turns: tesco });
  await service.request("user", "manual");
  const save = records.save.getMockImplementation()!;
  let calls = 0;
  // The first progress note after the claim is written, then reported as failed.
  records.save.mockImplementation(async (...args) => {
    const saved = await save(...args);
    if (++calls === 2) throw new Error("connection reset");
    return saved;
  });
  await service.run("user");
  expect(await service.get("user")).toMatchObject({
    status: "idle",
    error: null,
    insights: [{ title: "Tesco took £57 since November" }],
  });
});

it("works from balances alone when no bank is connected", async () => {
  const { service, categorisation, model } = setup({
    turns: [
      [
        {
          name: "submit_insights",
          args: {
            insights: [
              {
                tone: "good",
                page: "history",
                title: "Net worth is up",
                detail: "Month on month.",
              },
            ],
          },
        },
      ],
    ],
  });
  categorisation.ledger.mockRejectedValue(
    new InputError("Connect Monzo or Endute to manage transaction categories."),
  );
  await service.request("user", "manual");
  await service.run("user");
  expect((await service.get("user")).insights).toHaveLength(1);
  expect(categorisation.status).not.toHaveBeenCalled();
  expect(model.turn.mock.calls[0]![0].messages[0]).toMatchObject({
    text: expect.stringContaining("No bank is connected"),
  });
});

it("treats a generation that never reported back as failed and lets a new one start", async () => {
  const { service, start, advance } = setup({ turns: tesco });
  await service.request("user", "manual");
  advance(12 * 60000);
  expect(await service.get("user")).toMatchObject({
    status: "idle",
    error: "The last generation did not finish. Try again.",
  });
  expect((await service.request("user", "manual")).status).toBe("generating");
  expect(start).toHaveBeenCalledTimes(2);
});

it("reports when the generation cannot be handed off, and refuses without Gemini", async () => {
  const { service, start } = setup({ turns: tesco });
  start.mockRejectedValueOnce(new Error("no worker"));
  expect(await service.request("user", "manual")).toMatchObject({
    status: "idle",
    error: "Insights could not be started. Try again.",
  });
  expect((await service.get("user")).status).toBe("idle");
  const unconfigured = setup({ configured: false });
  expect((await unconfigured.service.get("user")).configured).toBe(false);
  await expect(unconfigured.service.request("user", "manual")).rejects.toThrow(InputError);
  // Running with nothing requested does nothing.
  await unconfigured.service.run("user");
  expect(unconfigured.model.turn).not.toHaveBeenCalled();
});
