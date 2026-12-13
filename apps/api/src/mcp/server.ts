import Decimal from "decimal.js";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { z } from "zod";
import type { AccessScope } from "../auth/access-tokens";
import { ruleInput } from "../application/rules";
import {
  accountInput,
  budgetInput,
  correctionInput,
  currentSnapshotInput,
  expectedVersion,
  historicalSnapshotInput,
  inlineCorrectionInput,
  period,
} from "../application/schemas";
import { currentMonth, InputError } from "../application/snapshot-service";
import { EnduteError } from "../integrations/endute";
import { MonzoError } from "../integrations/monzo";
import { Trading212Error } from "../integrations/trading212";
import type { ApiDependencies } from "../router";
import { ConflictError } from "../storage/errors";

export type McpServices = Pick<
  ApiDependencies,
  "wealth" | "snapshots" | "analysis" | "categorisation"
>;
export interface McpAccess {
  readonly userId: string;
  readonly scope: AccessScope;
}

const instructions = `Wealth Tracker holds one person's net worth, budget and bank transactions.
- Every money value is an integer number of pence in GBP (£12.34 is 1234). Debts are negative cash balances.
- Months are "YYYY-MM"; dates are "YYYY-MM-DD".
- Writes are optimistic: read the record first and pass its current "version" as "expectedVersion" (0 when creating). A conflict means it changed; read it again before retrying.
- Snapshot writes take an "operationId" (a fresh UUID per intended change); repeating the same call with the same operationId is safe and returns the original result.
- Nothing here moves money. Writes only change what the tracker records.`;

function failure(error: unknown) {
  if (error instanceof ConflictError)
    return "This record changed since it was read. Read it again and retry with its current version.";
  if (
    error instanceof InputError ||
    error instanceof MonzoError ||
    error instanceof Trading212Error ||
    error instanceof EnduteError
  )
    return error.message;
  if (error instanceof z.ZodError) return z.prettifyError(error);
  return "The operation could not be completed. Retry, or read the record again.";
}
async function reply(work: () => Promise<unknown>): Promise<CallToolResult> {
  try {
    return { content: [{ type: "text", text: JSON.stringify((await work()) ?? { ok: true }) }] };
  } catch (error) {
    return { isError: true, content: [{ type: "text", text: failure(error) }] };
  }
}
const read = { readOnlyHint: true, openWorldHint: false } as const;
const write = { readOnlyHint: false, destructiveHint: false, openWorldHint: false } as const;
const transactionRange = z
  .object({
    from: z.iso.date().describe("First booking date, YYYY-MM-DD."),
    to: z.iso.date().describe("Last booking date, YYYY-MM-DD."),
    cursor: z.string().max(2000).optional().describe("nextCursor from the previous page."),
  })
  .refine(
    (input) =>
      input.from <= input.to && Date.parse(input.to) - Date.parse(input.from) <= 366 * 86400000,
    "Choose a date range of up to one year.",
  );
const transactionKey = {
  accountId: z.uuid().describe("accountId from list_transactions."),
  transactionId: z.uuid().describe("id from list_transactions."),
};

export function createMcpServer(d: McpServices, access: McpAccess) {
  const owner = access.userId;
  const server = new McpServer({ name: "wealth-tracker", version: "1.0.0" }, { instructions });
  const analysis = () => {
    if (!d.analysis) throw new InputError("Analysis is unavailable.");
    return d.analysis;
  };
  const categorisation = () => {
    if (!d.categorisation) throw new InputError("Categorisation is unavailable.");
    return d.categorisation;
  };

  server.registerTool(
    "get_overview",
    {
      title: "Get overview",
      description:
        "Current position: manual accounts with working balances, investment and bank connections, the latest recorded monthly snapshot, the budget summary and savings projections. Start here; account ids and versions for other tools come from this.",
      annotations: read,
    },
    () =>
      reply(async () => {
        const data = await d.wealth.bootstrap(owner);
        return {
          currentMonth: currentMonth(new Date()),
          accounts: data.accounts,
          connections: data.connections,
          bankConnections: data.bankConnections,
          latestSnapshot: data.snapshots.at(-1) ?? null,
          recordedMonths: data.snapshots.map((snapshot) => snapshot.month),
          budgetSummary: data.budgetSummary,
          projections: data.projections,
        };
      }),
  );
  server.registerTool(
    "get_history",
    {
      title: "Get monthly history",
      description:
        "Recorded monthly net-worth snapshots (cash, investments, pensions, per-account balances, notes) with the inferred savings metrics for each month. Optionally limit to a range of months.",
      inputSchema: {
        from: period.optional().describe("First month, YYYY-MM."),
        to: period.optional().describe("Last month, YYYY-MM."),
      },
      annotations: read,
    },
    ({ from, to }) =>
      reply(async () => {
        const data = await d.wealth.bootstrap(owner);
        const within = (month: string) => (!from || month >= from) && (!to || month <= to);
        return {
          snapshots: data.snapshots.filter((snapshot) => within(snapshot.month)),
          metrics: data.metrics.filter((metric) => within(metric.month)),
        };
      }),
  );
  server.registerTool(
    "get_snapshot_revisions",
    {
      title: "Get snapshot revisions",
      description: "Every saved revision of one month's snapshot, newest first.",
      inputSchema: { month: period.describe("Month, YYYY-MM.") },
      annotations: read,
    },
    ({ month }) => reply(() => d.wealth.revisions(owner, month)),
  );
  server.registerTool(
    "get_budget",
    {
      title: "Get budget",
      description:
        'The budget plan with its version, the calculated summary, and "budgetTargets": the account and connection ids that budget lines may use as destinationId.',
      annotations: read,
    },
    () =>
      reply(async () => {
        const data = await d.wealth.bootstrap(owner);
        return {
          budget: data.budget,
          budgetSummary: data.budgetSummary,
          budgetTargets: data.budgetTargets,
        };
      }),
  );
  server.registerTool(
    "list_transactions",
    {
      title: "List bank transactions",
      description:
        "Imported bank transactions between two dates, newest first, 200 per page. Amounts are signed pence (negative is money out). Each row has its category, whether it is excluded from analysis, and classificationVersion for set_transaction_category. Pass nextCursor back to continue. Needs an Endute bank connection.",
      inputSchema: transactionRange,
      annotations: read,
    },
    ({ from, to, cursor }) =>
      reply(async () => {
        const page = await categorisation().list(owner, cursor, { from, to }, 200);
        return {
          transactions: page.rows.map((row) => ({
            accountId: row.accountId,
            id: row.id,
            date: row.booking_date,
            amount: new Decimal(row.amount).times(100).toNumber(),
            currency: row.currency,
            merchant: row.merchant,
            description: row.description,
            account: row.accountName,
            categoryId: row.classification?.categoryId ?? null,
            category: row.customCategory,
            categorisationStatus: row.categorisationStatus,
            classificationVersion: row.classification?.version ?? 0,
            excluded: row.excluded,
            ...(row.sandbox ? { sandbox: true } : {}),
          })),
          nextCursor: page.nextCursor ?? null,
        };
      }),
  );
  server.registerTool(
    "get_categories",
    {
      title: "Get transaction categories",
      description:
        "The user's transaction categories (id, name, linked budget category) and the state of automatic categorisation. Needs an Endute bank connection.",
      annotations: read,
    },
    () => reply(() => categorisation().status(owner)),
  );
  server.registerTool(
    "list_rules",
    {
      title: "List transaction rules",
      description:
        "Rules that categorise or exclude transactions by merchant, optional description and direction. Each has an id and version for delete_rule.",
      annotations: read,
    },
    () => reply(() => categorisation().rules(owner)),
  );
  if (access.scope !== "write") return server;

  server.registerTool(
    "save_account",
    {
      title: "Create or update a manual account",
      description:
        'Create a manual account (new UUID as id, expectedVersion 0) or update one (its current version). Sends the whole account: name, kind, archived and optionally workingBalance in pence; omit workingBalance to keep it. Debts are kind "debt" with a negative balance. Only cash and debt can be switched after creation. Accounts synced from a bank connection cannot be edited here. Archive instead of deleting; history is preserved.',
      inputSchema: accountInput,
      annotations: { ...write, idempotentHint: true },
    },
    (input) => reply(() => d.wealth.saveAccount(owner, input)),
  );
  server.registerTool(
    "save_budget",
    {
      title: "Replace the budget plan",
      description:
        "Replace the whole budget plan. Read get_budget first, change what is needed and send the complete plan back with its version as expectedVersion; anything omitted is reset to its default. Line ids are UUIDs; destinationId must be one of budgetTargets or null.",
      inputSchema: budgetInput,
      annotations: { ...write, destructiveHint: true, idempotentHint: true },
    },
    (input) => reply(() => d.wealth.saveBudget(owner, input.plan, input.expectedVersion)),
  );
  server.registerTool(
    "record_snapshot",
    {
      title: "Record this month's snapshot",
      description:
        "Record the current London calendar month. Supply a balance for every active manual account (those without automation, or with automation.unsynced); connected investments and synced bank accounts are fetched live. expectedVersion is the month's existing snapshot version, or 0. Replacing an existing month requires replaceConfirmed true, so ask the user first. Fails without saving if any live valuation fails.",
      inputSchema: currentSnapshotInput,
      annotations: { ...write, destructiveHint: true, idempotentHint: true, openWorldHint: true },
    },
    (input) => reply(() => d.snapshots.record(owner, input)),
  );
  server.registerTool(
    "record_historical_snapshot",
    {
      title: "Record a past month's totals",
      description:
        "Record totals for a month before the current one: cash, investments and pensions in pence. expectedVersion is the month's existing snapshot version, or 0. Replacing an existing month requires replaceConfirmed true, so ask the user first.",
      inputSchema: historicalSnapshotInput,
      annotations: { ...write, destructiveHint: true, idempotentHint: true },
    },
    (input) => reply(() => d.snapshots.historical(owner, input)),
  );
  server.registerTool(
    "correct_snapshot",
    {
      title: "Correct a recorded snapshot",
      description:
        "Correct a month that was recorded live: resend the balance of every manual account in that snapshot, plus notes, periodIncome and cashPensionContributions. Captured investment values are kept. Set replaceConfirmed true. The previous revision is retained.",
      inputSchema: correctionInput,
      annotations: { ...write, idempotentHint: true },
    },
    (input) => reply(() => d.snapshots.correct(owner, input)),
  );
  server.registerTool(
    "correct_snapshot_field",
    {
      title: "Correct one snapshot field",
      description:
        'Change a single field of a recorded month. "notes" works on any snapshot; "balance" (with accountId) on a manual account in a live-recorded month; "cash", "investmentTotal" and "pensions" on historical-total months; "periodIncome" and "cashPensionContributions" on live-recorded months. The previous revision is retained.',
      inputSchema: inlineCorrectionInput,
      annotations: { ...write, idempotentHint: true },
    },
    (input) => reply(() => d.snapshots.inlineCorrect(owner, input)),
  );
  server.registerTool(
    "set_transaction_category",
    {
      title: "Set a transaction's category",
      description:
        "Assign a category to one transaction by hand, or pass categoryId null to clear the manual choice. A manual choice overrides rules and automatic categorisation. expectedVersion is the row's classificationVersion.",
      inputSchema: {
        ...transactionKey,
        categoryId: z.uuid().nullable().describe("A category id from get_categories, or null."),
        expectedVersion,
      },
      annotations: { ...write, idempotentHint: true },
    },
    (input) => reply(() => categorisation().manual(owner, input)),
  );
  server.registerTool(
    "set_transaction_excluded",
    {
      title: "Exclude or include a transaction",
      description:
        "Exclude one transaction from analysis and budgets (for example a transfer between own accounts), or include it again.",
      inputSchema: { ...transactionKey, excluded: z.boolean() },
      annotations: { ...write, idempotentHint: true },
    },
    (input) => reply(() => analysis().exclude(owner, input)),
  );
  server.registerTool(
    "save_rule",
    {
      title: "Create or replace a transaction rule",
      description:
        'Categorise or exclude every transaction from a merchant, optionally narrowed by an exact description and by direction ("in", "out" or "any"). Saving a rule with the same merchant, description and direction replaces the existing one. Returns the rule id.',
      inputSchema: ruleInput,
      annotations: { ...write, idempotentHint: true },
    },
    (input) => reply(() => categorisation().saveRule(owner, input)),
  );
  server.registerTool(
    "delete_rule",
    {
      title: "Delete a transaction rule",
      description: "Delete a rule by the id and version returned by list_rules.",
      inputSchema: { id: z.string().regex(/^[0-9a-f]{32}$/), expectedVersion },
      annotations: { ...write, destructiveHint: true },
    },
    ({ id, expectedVersion: version }) =>
      reply(() => categorisation().deleteRule(owner, id, version)),
  );
  return server;
}
