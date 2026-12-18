import { afterEach, expect, it, vi } from "vitest";
import type { AgentModel, AgentTurn, ToolCall } from "../integrations/gemini-chat";
import { briefing, InsightsError, writeInsights } from "./insights-agent";
import { describeTables, SqlSandbox, type SandboxTable } from "./insights-sandbox";

const tables: SandboxTable[] = [
  {
    name: "transactions",
    description: "Bank transactions.",
    columns: [
      { name: "month", type: "TEXT", description: "YYYY-MM." },
      { name: "amount_pence", type: "INTEGER", description: "Signed pence." },
      { name: "category", type: "TEXT", description: "Category." },
    ],
    rows: [
      ["2026-10", -40000, "Eating out"],
      ["2026-11", -61250, "Eating out"],
      ["2026-11", -90000, "Rent"],
    ],
  },
];
const sql = (statement: string): ToolCall => ({ name: "run_sql", args: { sql: statement } });
const submit = (...insights: { title: string; detail: string }[]): ToolCall => ({
  name: "submit_insights",
  args: { insights: insights.map((insight) => ({ tone: "bad", page: "categories", ...insight })) },
});
// A model that plays back a fixed list of turns.
function scripted(turns: ToolCall[][]) {
  let index = 0;
  const turn = vi.fn<AgentModel["turn"]>(async (): Promise<AgentTurn> => {
    const calls = turns[Math.min(index, turns.length - 1)]!;
    return { calls, content: { role: "model", turn: index++ }, usage: { input: 100, output: 10 } };
  });
  return { model: "test-model", turn };
}
let sandbox: SqlSandbox;
afterEach(() => sandbox?.close());
const run = (model: AgentModel, overrides: Partial<Parameters<typeof writeInsights>[0]> = {}) => {
  sandbox = new SqlSandbox(tables);
  return writeInsights({
    model,
    sandbox,
    today: "2026-12-17",
    visibleFor: "December 2026",
    schema: describeTables(tables),
    facts: { budget: { monthly_income_pence: 300000 } },
    earlier: [{ title: "Rent is your biggest cost", detail: "£900 a month." }],
    deadline: Date.now() + 600000,
    ...overrides,
  });
};
const eatingOut =
  "select -sum(amount_pence) spent, round(100.0 * (61250 - 40000) / 40000) rise from transactions where category = 'Eating out' and month = '2026-11'";
const october = "select -sum(amount_pence) october from transactions where month = '2026-10'";

it("publishes insights once every figure traces back to a query or the facts", async () => {
  const model = scripted([
    [sql(eatingOut), sql(october)],
    [
      submit(
        { title: "Eating out jumped 53% in November", detail: "£612.50 against £400 in October." },
        { title: "Income covers it", detail: "You plan on £3,000 a month coming in." },
      ),
    ],
  ]);
  expect(await run(model)).toEqual({
    insights: [
      {
        tone: "bad",
        page: "categories",
        title: "Eating out jumped 53% in November",
        detail: "£612.50 against £400 in October.",
      },
      {
        tone: "bad",
        page: "categories",
        title: "Income covers it",
        detail: "You plan on £3,000 a month coming in.",
      },
    ],
    dropped: 0,
    queries: 2,
    usage: { input: 200, output: 20 },
  });
  // The second turn saw the model's own first turn and the rows it asked for.
  const second = model.turn.mock.calls[1]![0].messages;
  expect(second[1]).toEqual({ role: "model", content: { role: "model", turn: 0 } });
  expect(second[2]).toEqual({
    role: "tool",
    results: [
      { call: sql(eatingOut), response: { columns: ["spent", "rise"], rows: [[61250, 53]] } },
      { call: sql(october), response: { columns: ["october"], rows: [[40000]] } },
    ],
  });
});

it("sends unsupported figures back, then accepts the corrected list", async () => {
  const model = scripted([
    [sql(eatingOut)],
    // £400 was never produced by a query, and 60% is simply wrong.
    [submit({ title: "Eating out jumped 60%", detail: "£612.50 against £400 in October." })],
    [sql(october)],
    [submit({ title: "Eating out jumped 53%", detail: "£612.50 against £400 in October." })],
  ]);
  const result = await run(model, { facts: {} });
  expect(result.insights.map((insight) => insight.title)).toEqual(["Eating out jumped 53%"]);
  const rejection = model.turn.mock.calls[2]![0].messages.at(-1);
  expect(rejection).toMatchObject({
    role: "tool",
    results: [
      {
        response: {
          accepted: false,
          problems: [
            {
              title: "Eating out jumped 60%",
              problems: ["£400, 60% do not appear in any query result or in the facts."],
            },
          ],
        },
      },
    ],
  });
});

it("drops what still cannot be supported after three submissions and keeps the rest", async () => {
  const model = scripted([
    [sql(eatingOut)],
    [
      submit(
        { title: "Eating out hit £612.50", detail: "In November." },
        { title: "You could save £9,999", detail: "A guess." },
      ),
    ],
  ]);
  const result = await run(model, { facts: {} });
  expect(result.insights.map((insight) => insight.title)).toEqual(["Eating out hit £612.50"]);
  expect(result.dropped).toBe(1);
  expect(model.turn).toHaveBeenCalledTimes(4);
});

it("gives up when nothing the model writes can be supported", async () => {
  const model = scripted([[submit({ title: "You could save £9,999", detail: "A guess." })]]);
  await expect(run(model, { facts: {} })).rejects.toThrow(InsightsError);
});

it("hands SQL errors back to the model and rejects overlong or malformed insights", async () => {
  const model = scripted([
    [sql("select nope from transactions"), { name: "delete_everything", args: {} }],
    [{ name: "submit_insights", args: { insights: [{ title: "No tone" }] } }],
    [submit({ title: "x".repeat(91), detail: "Fine." })],
    [submit({ title: "Short enough", detail: "Fine." })],
  ]);
  const result = await run(model);
  expect(result.insights).toHaveLength(1);
  const messages = model.turn.mock.calls[3]![0].messages;
  expect(messages[2]).toMatchObject({
    results: [
      { response: { error: expect.stringContaining("no such column") } },
      { response: { error: "Unknown tool." } },
    ],
  });
  expect(messages[4]).toMatchObject({ results: [{ response: { accepted: false } }] });
  expect(messages[6]).toMatchObject({
    results: [{ response: { problems: [{ problems: ["The title is over 70 characters."] }] } }],
  });
});

it("stops at the deadline instead of running on", async () => {
  let clock = 0;
  const model = scripted([[sql("select 1")]]);
  model.turn.mockImplementation(async () => {
    clock += 60000;
    return { calls: [sql("select 1")], content: { role: "model" }, usage: { input: 1, output: 1 } };
  });
  await expect(run(model, { deadline: 200000, now: () => clock })).rejects.toThrow(
    "did not finish writing insights in time",
  );
  expect(model.turn).toHaveBeenCalledTimes(3);
  // The model was told it was running out before it did.
  expect(model.turn.mock.calls[2]![0].messages.at(-1)).toMatchObject({
    results: [{ response: { note: expect.stringContaining("nearly out of time") } }],
  });
});

it("tells the model how long the insights stay up and what was said before", () => {
  const text = briefing({
    today: "2026-12-17",
    visibleFor: "December 2026",
    schema: "transactions (3 rows)",
    facts: { today: "2026-12-17" },
    earlier: [{ title: "Rent is your biggest cost", detail: "£900 a month." }],
  });
  expect(text).toContain(
    "Today is 17 December 2026. These insights will be on the dashboard for the whole of December 2026.",
  );
  expect(text).toContain("- Rent is your biggest cost: £900 a month.");
});
