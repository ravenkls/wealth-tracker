import { existsSync } from "node:fs";
import { afterEach, expect, it } from "vitest";
import { describeTables, SqlSandbox, type SandboxTable } from "./insights-sandbox";

const tables: SandboxTable[] = [
  {
    name: "transactions",
    description: "Bank transactions.",
    columns: [
      { name: "date", type: "TEXT", description: "Booking date." },
      { name: "amount_pence", type: "INTEGER", description: "Signed pence." },
      { name: "merchant", type: "TEXT", description: "Who it was with." },
    ],
    rows: [
      ["2026-10-03", -1250, "Tesco"],
      ["2026-10-19", -3000, "Tesco"],
      ["2026-11-02", -4500, "Uber"],
      ["2026-11-28", 250000, "Employer"],
    ],
  },
];

let sandbox: SqlSandbox | undefined;
afterEach(async () => {
  await sandbox?.close();
  sandbox = undefined;
});

it("answers aggregate and window queries over the loaded tables", async () => {
  sandbox = new SqlSandbox(tables);
  expect(
    await sandbox.query(
      "select substr(date, 1, 7) month, -sum(amount_pence) spent from transactions where amount_pence < 0 group by 1 order by 1",
    ),
  ).toEqual({
    columns: ["month", "spent"],
    rows: [
      ["2026-10", 4250],
      ["2026-11", 4500],
    ],
    truncated: false,
  });
  expect(
    await sandbox.query(
      "select merchant, sum(amount_pence) over (order by date) running from transactions limit 2",
    ),
  ).toMatchObject({
    rows: [
      ["Tesco", -1250],
      ["Tesco", -4250],
    ],
  });
});

it("caps the rows and text a query returns", async () => {
  sandbox = new SqlSandbox(tables, { maxRows: 2, maxText: 3 });
  expect(await sandbox.query("select merchant from transactions order by date")).toEqual({
    columns: ["merchant"],
    rows: [["Tes…"], ["Tes…"]],
    truncated: true,
  });
});

it("reports a bad statement as an error the model can act on", async () => {
  sandbox = new SqlSandbox(tables);
  expect(await sandbox.query("select nope from transactions")).toEqual({
    error: expect.stringContaining("no such column"),
  });
  // The sandbox is still usable afterwards.
  expect(await sandbox.query("select count(*) from transactions")).toMatchObject({ rows: [[4]] });
});

it("lets a query build its own working tables", async () => {
  sandbox = new SqlSandbox(tables);
  await sandbox.query(
    "create temp table monthly as select substr(date, 1, 7) month, sum(amount_pence) net from transactions group by 1",
  );
  expect(await sandbox.query("select count(*) from monthly")).toMatchObject({ rows: [[2]] });
});

it("cannot open or write another database file", async () => {
  sandbox = new SqlSandbox(tables);
  for (const sql of [
    "attach database '/tmp/insights-escape.db' as other",
    "vacuum into '/tmp/insights-escape.db'",
  ])
    expect(await sandbox.query(sql)).toEqual({
      error: expect.stringMatching(/not authorized|authorization denied/),
    });
  expect(existsSync("/tmp/insights-escape.db")).toBe(false);
  expect(await sandbox.query("select load_extension('/tmp/x.so')")).toEqual({
    error: expect.any(String),
  });
});

it("stops a runaway query and rebuilds the original tables", async () => {
  sandbox = new SqlSandbox(tables, { timeout: 300 });
  await sandbox.query("create temp table scratch as select 1 one");
  expect(
    await sandbox.query(
      "with recursive forever(n) as (select 1 union all select n + 1 from forever) select count(*) from forever",
    ),
  ).toEqual({ error: expect.stringContaining("was stopped") });
  expect(await sandbox.query("select count(*) from transactions")).toMatchObject({ rows: [[4]] });
  expect(await sandbox.query("select * from scratch")).toEqual({
    error: expect.stringContaining("no such table"),
  });
});

it("stops a query that takes more memory than it is allowed", async () => {
  sandbox = new SqlSandbox(tables, { maxMemory: 150 * 1024 * 1024 });
  await sandbox.ready();
  // A single value hundreds of megabytes long, built outside the JavaScript heap.
  const hungry = await sandbox.query(
    "with recursive n(i) as (select 1 union all select i + 1 from n where i < 4000) select length(group_concat(hex(zeroblob(50000)))) from n",
  );
  expect(hungry).toEqual({ error: expect.stringContaining("too much memory") });
  expect(await sandbox.query("select count(*) from transactions")).toMatchObject({ rows: [[4]] });
});

it("describes the schema for the model", () => {
  expect(describeTables(tables)).toBe(
    [
      "transactions (4 rows): Bank transactions.",
      "  date TEXT: Booking date.",
      "  amount_pence INTEGER: Signed pence.",
      "  merchant TEXT: Who it was with.",
    ].join("\n"),
  );
});
