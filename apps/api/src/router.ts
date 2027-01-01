import { categoriesInput, type CategorisationService } from "./application/categorisation";
import { merchantName, ruleInput } from "./application/rules";
import type { EnduteTransactionsService } from "./application/endute-transactions";
import type { InsightsService } from "./application/insights-service";
import type { EnduteService } from "./application/endute-service";
import { EnduteError } from "./integrations/endute";
import type { MonzoService } from "./application/monzo-service";
import { MonzoError } from "./integrations/monzo";
import type { AccessTokenService } from "./auth/access-tokens";
import { initTRPC, TRPCError } from "@trpc/server";
import Decimal from "decimal.js";
import { z } from "zod";
import { netWorthAssets } from "@wealth/domain";
import type { Profile } from "./storage/entities";
import type { WealthService } from "./application/wealth-service";
import type { ConnectionService } from "./application/connection-service";
import type { SnapshotService } from "./application/snapshot-service";
import { currentMonth, InputError } from "./application/snapshot-service";
import { ConflictError } from "./storage/errors";
import { Trading212Error } from "./integrations/trading212";
import {
  preferencesInput,
  expectedVersion,
  inlineCorrectionInput,
  accountInput,
  investmentTypesInput,
  renameAccountInput,
  budgetInput,
  connectionInput,
  connectionDisplayMode,
  correctionInput,
  currentSnapshotInput,
  historicalSnapshotInput,
  identifier,
  period,
} from "./application/schemas";
const transactionPageInput = z
  .object({
    cursor: z.string().max(2000).optional(),
    from: z.iso.date().optional(),
    to: z.iso.date().optional(),
  })
  .refine(
    (input) =>
      (!input.from && !input.to) ||
      (!!input.from &&
        !!input.to &&
        input.from <= input.to &&
        Date.parse(input.to) - Date.parse(input.from) <= 366 * 86400000),
    "Choose a date range of up to one year.",
  );
const transactionListInput = z
  .object({ cursor: z.string().max(2000).optional(), from: z.iso.date(), to: z.iso.date() })
  .refine(
    (input) =>
      input.from <= input.to && Date.parse(input.to) - Date.parse(input.from) <= 366 * 86400000,
    "Choose a date range of up to one year.",
  );
// Endute's IDs are UUIDs and Monzo's are prefixed strings; neither may hold the "#" that joins them.
const transactionKeyPart = z.string().regex(/^[A-Za-z0-9_-]{1,100}$/);
const monthRangeInput = z.object({ from: period.optional(), to: period.optional() });
const ledgerInput = z
  .object({ cursor: z.string().max(2000).optional(), from: z.iso.date(), to: z.iso.date() })
  .refine(
    (input) =>
      input.from <= input.to && Date.parse(input.to) - Date.parse(input.from) <= 800 * 86400000,
    "Choose a date range of up to two years.",
  );
export interface ApiContext {
  readonly sessionHash?: string;
  // An access token identifies its owner without loading their profile.
  readonly user: { userId: string; profile?: Profile } | null;
  readonly trustedOrigin: boolean;
}
export interface ApiMeta {
  // Tagging a procedure exposes it as an MCP tool, described to the assistant by this text.
  // Queries are offered to every access token and mutations to read-and-write tokens only.
  // Never tag token management or a procedure that takes provider credentials.
  readonly mcp?: string;
}
export interface ApiDependencies {
  readonly tokens?: Pick<AccessTokenService, "list" | "create" | "revoke">;
  readonly categorisation?: Pick<
    CategorisationService,
    | "status"
    | "save"
    | "recategorise"
    | "estimate"
    | "manual"
    | "list"
    | "ledger"
    | "rules"
    | "saveRule"
    | "deleteRule"
  >;
  readonly analysis?: Pick<EnduteTransactionsService, "status" | "list" | "sync" | "exclude">;
  readonly insights?: Pick<InsightsService, "get" | "request">;
  readonly endute?: Pick<EnduteService, "connect" | "refresh" | "select" | "disconnect">;
  readonly monzo?: Pick<MonzoService, "start" | "refresh" | "select" | "disconnect">;
  readonly isDatabaseReady: () => Promise<boolean>;
  readonly wealth: Pick<
    WealthService,
    | "bootstrap"
    | "saveAccount"
    | "renameAccount"
    | "saveBudget"
    | "revisions"
    | "savePreferences"
    | "appearance"
    | "saveAppearance"
    | "saveOverview"
    | "saveInvestmentTypes"
  >;
  readonly connections: Pick<
    ConnectionService,
    | "connect"
    | "disconnect"
    | "refreshValue"
    | "restartHistory"
    | "advanceHistory"
    | "setDisplayMode"
  >;
  readonly snapshots: Pick<SnapshotService, "record" | "historical" | "correct" | "inlineCorrect">;
}
const t = initTRPC
  .context<ApiContext>()
  .meta<ApiMeta>()
  .create({
    errorFormatter({ shape }) {
      return { ...shape, data: { ...shape.data, stack: undefined } };
    },
  });
export const publicProcedure = t.procedure;
export const protectedProcedure = t.procedure.use(({ ctx, next, type }) => {
  if (!ctx.user) throw new TRPCError({ code: "UNAUTHORIZED", message: "Sign in to continue." });
  if (type === "mutation" && !ctx.trustedOrigin)
    throw new TRPCError({ code: "FORBIDDEN", message: "Request origin is not allowed." });
  return next({ ctx: { ...ctx, user: ctx.user } });
});
export const router = t.router;
async function run<T>(work: () => Promise<T>): Promise<T> {
  try {
    return await work();
  } catch (error) {
    if (error instanceof ConflictError)
      throw new TRPCError({ code: "CONFLICT", message: error.message });
    if (error instanceof InputError)
      throw new TRPCError({ code: "BAD_REQUEST", message: error.message });
    if (error instanceof MonzoError)
      throw new TRPCError({
        code: error.kind === "rate-limit" ? "TOO_MANY_REQUESTS" : "BAD_GATEWAY",
        message: error.message,
      });
    if (error instanceof Trading212Error || error instanceof EnduteError)
      throw new TRPCError({
        code: error.retryAfterSeconds ? "TOO_MANY_REQUESTS" : "BAD_GATEWAY",
        message: error.message,
      });
    throw new TRPCError({
      code: "INTERNAL_SERVER_ERROR",
      message: "The operation could not be completed. Retry or reload the record.",
    });
  }
}
export function createRouter(d: ApiDependencies) {
  const categorisation = () => {
    if (!d.categorisation) throw new InputError("Categorisation is unavailable.");
    return d.categorisation;
  };
  const analysis = () => {
    if (!d.analysis) throw new InputError("Analysis is unavailable.");
    return d.analysis;
  };
  const insights = () => {
    if (!d.insights) throw new InputError("Insights are unavailable.");
    return d.insights;
  };
  const endute = () => {
    if (!d.endute) throw new InputError("Endute tracking is unavailable.");
    return d.endute;
  };
  const monzo = () => {
    if (!d.monzo) throw new InputError("Monzo tracking is unavailable.");
    return d.monzo;
  };
  const tokens = () => {
    if (!d.tokens) throw new InputError("Access tokens are unavailable.");
    return d.tokens;
  };
  return router({
    health: publicProcedure.query(async () => ({
      api: "ready" as const,
      database: (await d.isDatabaseReady()) ? ("ready" as const) : ("unavailable" as const),
    })),
    session: publicProcedure.query(({ ctx }) =>
      ctx.user?.profile ? { name: ctx.user.profile.name, email: ctx.user.profile.email } : null,
    ),
    bootstrap: protectedProcedure.query(({ ctx }) =>
      run(async () => ({
        ...(await d.wealth.bootstrap(ctx.user.userId)),
        currentMonth: currentMonth(new Date()),
      })),
    ),
    appearance: router({
      get: protectedProcedure
        .meta({ mcp: "The app colour mode (dark or light) and its version." })
        .query(({ ctx }) => run(() => d.wealth.appearance(ctx.user.userId))),
      save: protectedProcedure
        .meta({
          mcp: "Set the app colour mode. expectedVersion is the version from appearance_get.",
        })
        .input(z.object({ mode: z.enum(["dark", "light"]), expectedVersion }))
        .mutation(({ ctx, input }) =>
          run(() => d.wealth.saveAppearance(ctx.user.userId, input.mode, input.expectedVersion)),
        ),
    }),
    overview: router({
      get: protectedProcedure
        .meta({
          mcp: "Current position: manual accounts with working balances, investment and bank connections, the latest recorded monthly snapshot, the months that have snapshots, the budget summary, savings projections, the app-wide asset setting (whether pensions count towards totals) and the investment types the user chose. Start here: the ids and versions other tools need come from this.",
        })
        .query(({ ctx }) =>
          run(async () => {
            const data = await d.wealth.bootstrap(ctx.user.userId);
            return {
              currentMonth: currentMonth(new Date()),
              accounts: data.accounts,
              connections: data.connections,
              bankConnections: data.bankConnections,
              latestSnapshot: data.snapshots.at(-1) ?? null,
              recordedMonths: data.snapshots.map((snapshot) => snapshot.month),
              budgetSummary: data.budgetSummary,
              projections: data.projections,
              overview: data.overview,
              investmentTypes: data.investmentTypes,
            };
          }),
        ),
      save: protectedProcedure
        .meta({
          mcp: "Choose which asset classes count towards the totals shown across the app. Send the full list: all three to count pensions, or cash and investments to leave pensions out. subtractCommitted, when sent, sets the Free cash only switch on Accounts: on, debts and the regular payments still due this month are taken off the cash and totals shown there rather than marked on the cash; leave it out to keep the current choice.",
        })
        .input(
          z.object({
            netWorthAssets: z
              .array(z.enum(netWorthAssets))
              .min(1)
              .refine(
                (assets) => new Set(assets).size === assets.length,
                "Choose each asset once.",
              ),
            subtractCommitted: z.boolean().optional(),
          }),
        )
        .mutation(({ ctx, input }) =>
          run(() =>
            d.wealth.saveOverview(ctx.user.userId, {
              netWorthAssets: input.netWorthAssets,
              ...(input.subtractCommitted === undefined
                ? {}
                : { subtractCommitted: input.subtractCommitted }),
            }),
          ),
        ),
    }),
    preferences: router({
      list: protectedProcedure
        .meta({ mcp: "Saved table layouts in the app, each with its id and version." })
        .query(({ ctx }) =>
          run(async () => (await d.wealth.bootstrap(ctx.user.userId)).preferences),
        ),
      save: protectedProcedure
        .meta({
          mcp: "Save the layout of one table in the app (column order, row order, grouping, sorting). expectedVersion is that table's version from preferences_list, or 0 if it has none.",
        })
        .input(preferencesInput)
        .mutation(({ ctx, input }) =>
          run(() =>
            d.wealth.savePreferences(
              ctx.user.userId,
              input.id,
              input.preferences,
              input.expectedVersion,
            ),
          ),
        ),
    }),
    accounts: router({
      save: protectedProcedure
        .meta({
          mcp: 'Create a manual account (new UUID as id, expectedVersion 0) or update one (its current version). Sends the whole account: name, kind, archived and optionally workingBalance in pence; omit workingBalance to keep it. Debts are kind "debt" with a negative balance. Only cash and debt can be switched after creation. An account synced from a bank connection cannot be edited here. Archive instead of deleting; history is preserved.',
        })
        .input(accountInput)
        .mutation(({ ctx, input }) => run(() => d.wealth.saveAccount(ctx.user.userId, input))),
      rename: protectedProcedure
        .meta({
          mcp: "Rename any account, including one synced from a bank connection. expectedVersion is the account's current version.",
        })
        .input(renameAccountInput)
        .mutation(({ ctx, input }) => run(() => d.wealth.renameAccount(ctx.user.userId, input))),
    }),
    investments: router({
      saveTypes: protectedProcedure
        .meta({
          mcp: "Set what kind of investment each holding is (shares, bonds, crypto, commodities, cash or other), which the app uses to split investments by type. Holdings without a choice get a type guessed from their name. Sends the whole set; read investmentTypes from overview_get first, change it, and pass its version as expectedVersion.",
        })
        .input(investmentTypesInput)
        .mutation(({ ctx, input }) =>
          run(() =>
            d.wealth.saveInvestmentTypes(ctx.user.userId, input.types, input.expectedVersion),
          ),
        ),
    }),
    budget: router({
      get: protectedProcedure
        .meta({
          mcp: 'The budget plan with its version, the calculated summary, and "budgetTargets": the account and connection ids a budget line may use as destinationId.',
        })
        .query(({ ctx }) =>
          run(async () => {
            const data = await d.wealth.bootstrap(ctx.user.userId);
            return {
              budget: data.budget,
              budgetSummary: data.budgetSummary,
              budgetTargets: data.budgetTargets,
            };
          }),
        ),
      save: protectedProcedure
        .meta({
          mcp: "Replace the whole budget plan. Read budget_get first, change what is needed and send the complete plan back with its version as expectedVersion (0 if there is no budget yet); anything omitted is reset to its default. Line ids are UUIDs; destinationId must be one of budgetTargets or null.",
        })
        .input(budgetInput)
        .mutation(({ ctx, input }) =>
          run(() => d.wealth.saveBudget(ctx.user.userId, input.plan, input.expectedVersion)),
        ),
    }),
    snapshots: router({
      list: protectedProcedure
        .meta({
          mcp: "Recorded monthly net-worth snapshots (cash, investments, pensions, per-account balances, notes) with the inferred savings metrics for each month. Optionally limit to a range of months.",
        })
        .input(monthRangeInput)
        .query(({ ctx, input }) =>
          run(async () => {
            const data = await d.wealth.bootstrap(ctx.user.userId);
            const within = (month: string) =>
              (!input.from || month >= input.from) && (!input.to || month <= input.to);
            return {
              snapshots: data.snapshots.filter((snapshot) => within(snapshot.month)),
              metrics: data.metrics.filter((metric) => within(metric.month)),
            };
          }),
        ),
      inlineCorrect: protectedProcedure
        .meta({
          mcp: 'Change a single field of a recorded month. "notes" works on any snapshot; "balance" (with accountId) on a manual account in a live-recorded month; "cash", "investmentTotal" and "pensions" on historical-total months; "periodIncome" and "cashPensionContributions" on live-recorded months. expectedVersion is the snapshot\'s version. The previous revision is kept.',
        })
        .input(inlineCorrectionInput)
        .mutation(({ ctx, input }) => run(() => d.snapshots.inlineCorrect(ctx.user.userId, input))),

      record: protectedProcedure
        .meta({
          mcp: "Record this month's net-worth snapshot. Steps: (1) call overview_get; (2) use its currentMonth as month; (3) for every account that is not archived and is not synced (no automation, or automation.unsynced), send a balance, starting from its workingBalance and confirming the figures with the user; (4) set periodIncome and cashPensionContributions as their field descriptions say, confirming with the user; (5) if latestSnapshot is for this month, pass its version as expectedVersion and ask the user before setting replaceConfirmed true, otherwise send 0 and false. The server fetches investment connections and synced bank accounts live during this call, so do not send them and do not refresh connections first (a refresh just beforehand can make this call fail with a wait-and-retry error). Each balance sent also becomes that account's workingBalance, and each investment connection keeps the valuation fetched here. If any live fetch fails nothing is saved; report the error and retry later with the same operationId.",
        })
        .input(currentSnapshotInput)
        .mutation(({ ctx, input }) =>
          run(async () => {
            const snapshot = await d.snapshots.record(ctx.user.userId, input);
            // New balances are what the insights are written from. The snapshot is saved either way.
            await d.insights?.request(ctx.user.userId, "snapshot").catch(() => undefined);
            return snapshot;
          }),
        ),
      historical: protectedProcedure
        .meta({
          mcp: "Record totals for a month before the current one when no per-account detail exists: cash, investments and pensions in pence. If snapshots_list shows the month already has a snapshot, pass its version as expectedVersion and ask the user before setting replaceConfirmed true; otherwise send 0 and false.",
        })
        .input(historicalSnapshotInput)
        .mutation(({ ctx, input }) => run(() => d.snapshots.historical(ctx.user.userId, input))),
      correct: protectedProcedure
        .meta({
          mcp: 'Correct a month that was recorded live (source "current"). Read it with snapshots_list, then resend every balance that has no automation, plus notes, periodIncome and cashPensionContributions, changing only what is wrong. Captured investment and synced-bank values are kept as recorded. expectedVersion is the snapshot\'s version and replaceConfirmed must be true. The previous revision is kept. To change a single field, snapshots_inline_correct is simpler.',
        })
        .input(correctionInput)
        .mutation(({ ctx, input }) => run(() => d.snapshots.correct(ctx.user.userId, input))),
      revisions: protectedProcedure
        .meta({ mcp: "Every saved revision of one month's snapshot, newest first." })
        .input(z.object({ month: period }))
        .query(({ ctx, input }) => run(() => d.wealth.revisions(ctx.user.userId, input.month))),
    }),
    analysis: router({
      status: protectedProcedure
        .meta({
          mcp: "State of the bank transaction import: per-account progress, last sync time and any error. Needs a Monzo or Endute bank connection.",
        })
        .query(({ ctx }) => run(() => analysis().status(ctx.user.userId))),
      transactions: protectedProcedure
        .input(transactionPageInput.default({}))
        .query(({ ctx, input }) =>
          run(() =>
            d.categorisation
              ? d.categorisation.list(
                  ctx.user.userId,
                  input.cursor,
                  input.from && input.to ? { from: input.from, to: input.to } : undefined,
                )
              : analysis()
                  .list(
                    ctx.user.userId,
                    input.cursor,
                    input.from && input.to ? { from: input.from, to: input.to } : undefined,
                  )
                  .then((page) => ({
                    ...page,
                    rows: page.rows.map((row) => ({
                      ...row,
                      excluded: false,
                      customCategory: null,
                      countsAs: "spending" as const,
                      classification: null,
                      merchant: merchantName(row),
                      rule: null,
                      categorisationStatus: "pending",
                      review: null,
                    })),
                  })),
          ),
        ),
      list: protectedProcedure
        .meta({
          mcp: "Imported bank transactions between two dates (up to a year apart), newest first, 200 per page. amount is signed pence (negative is money out). Each row has its category, countsAs (spending, saving or ignored, taken from its category: only spending counts towards spending and budget figures), whether it is excluded from analysis, and classificationVersion for categories_assign. categorisationStatus says who chose the category: manual (the user, on this transaction), rule, complete (automatic), pending or failed. review is set when an automatic category is worth checking with the user: unsure (the model called it a guess), differs (not where this merchant's transactions usually go) or new (a first, large payment to a merchant); assigning a category by hand, even the same one, settles it. Pass nextCursor back as cursor to continue. Needs a Monzo or Endute bank connection.",
        })
        .input(transactionListInput)
        .query(({ ctx, input }) =>
          run(async () => {
            const page = await categorisation().list(
              ctx.user.userId,
              input.cursor,
              { from: input.from, to: input.to },
              200,
            );
            return {
              transactions: page.rows.map((row) => ({
                accountId: row.accountId,
                transactionId: row.id,
                date: row.booking_date,
                amount: new Decimal(row.amount).times(100).toNumber(),
                currency: row.currency,
                merchant: row.merchant,
                description: row.description,
                account: row.accountName,
                categoryId: row.classification?.categoryId ?? null,
                category: row.customCategory,
                countsAs: row.countsAs,
                categorisationStatus: row.categorisationStatus,
                ...(row.review ? { review: row.review } : {}),
                classificationVersion: row.classification?.version ?? 0,
                excluded: row.excluded,
                ...(row.sandbox ? { sandbox: true } : {}),
              })),
              nextCursor: page.nextCursor ?? null,
            };
          }),
        ),
      ledger: protectedProcedure
        .input(ledgerInput)
        .query(({ ctx, input }) =>
          run(() =>
            categorisation().ledger(
              ctx.user.userId,
              { from: input.from, to: input.to },
              input.cursor,
            ),
          ),
        ),
      refresh: protectedProcedure
        .meta({
          mcp: "Import new bank transactions from the connected Monzo and Endute feeds now instead of waiting for the schedule. Returns the import state.",
        })
        .mutation(({ ctx }) => run(() => analysis().sync(ctx.user.userId))),
      exclude: protectedProcedure
        .meta({
          mcp: "Exclude one transaction from analysis and budgets (for example a transfer between own accounts), or include it again. accountId and transactionId come from analysis_list.",
        })
        .input(
          z.object({
            accountId: transactionKeyPart,
            transactionId: transactionKeyPart,
            excluded: z.boolean(),
          }),
        )
        .mutation(({ ctx, input }) => run(() => analysis().exclude(ctx.user.userId, input))),
    }),
    categories: router({
      status: protectedProcedure
        .meta({
          mcp: "The user's transaction categories (id, name, linked budget category, and countsAs: spending, saving for money put away or invested, or ignored for transfers between own accounts) with their version, and the state of automatic categorisation. Needs a Monzo or Endute bank connection.",
        })
        .query(({ ctx }) => run(() => categorisation().status(ctx.user.userId))),
      save: protectedProcedure
        .meta({
          mcp: "Replace the whole list of transaction categories. Send every category to keep (existing ids unchanged, new ones with a new UUID); a category left out is deleted. countsAs sets how a category's transactions are treated: spending (the default for a new category), saving (left out of spending and budgets but counted as saved) or ignored (left out of everything); leave it out to keep a category's current value. expectedVersion is the version from categories_status. recategorise true re-runs automatic categorisation of all transactions, which takes a while and uses the AI quota, so only set it when the user asks.",
        })
        .input(categoriesInput)
        .mutation(({ ctx, input }) => run(() => categorisation().save(ctx.user.userId, input))),
      recategorise: protectedProcedure
        .meta({
          mcp: "Re-run automatic categorisation of every transaction against the current categories. Takes a while and costs money, so only do this when the user asks, and tell them what categories_estimate says first. expectedVersion is the version from categories_status.",
        })
        .input(z.object({ expectedVersion }))
        .mutation(({ ctx, input }) =>
          run(() => categorisation().recategorise(ctx.user.userId, input.expectedVersion)),
        ),
      estimate: protectedProcedure
        .meta({
          mcp: "What re-running automatic categorisation over every transaction would involve: how many transactions would be sent to the model, how many are answered for nothing from the user's own earlier choices for the same merchant (remembered), how many manual choices are kept, and the rough cost range in US dollars (null when the model's price is unknown). more true means the history goes back further than was counted.",
        })
        .query(({ ctx }) => run(() => categorisation().estimate(ctx.user.userId))),
      assign: protectedProcedure
        .meta({
          mcp: "Assign a category to one transaction by hand, or pass categoryId null to clear the manual choice. A manual choice overrides rules and automatic categorisation, and the user's consistent choices for a merchant are reused for its later transactions. expectedVersion is the transaction's classificationVersion from analysis_list.",
        })
        .input(
          z.object({
            accountId: transactionKeyPart,
            transactionId: transactionKeyPart,
            categoryId: z.uuid().nullable(),
            expectedVersion,
          }),
        )
        .mutation(({ ctx, input }) => run(() => categorisation().manual(ctx.user.userId, input))),
    }),
    rules: router({
      list: protectedProcedure
        .meta({
          mcp: "Rules that categorise or exclude transactions by merchant, optional description and direction. Each has an id and version.",
        })
        .query(({ ctx }) => run(() => categorisation().rules(ctx.user.userId))),
      save: protectedProcedure
        .meta({
          mcp: 'Categorise or exclude every transaction from a merchant, optionally narrowed by an exact description and by direction ("in", "out" or "any"). Saving a rule with the same merchant, description and direction replaces the existing one. Returns the rule id.',
        })
        .input(ruleInput)
        .mutation(({ ctx, input }) => run(() => categorisation().saveRule(ctx.user.userId, input))),
      delete: protectedProcedure
        .meta({ mcp: "Delete a transaction rule by the id and version from rules_list." })
        .input(z.object({ id: z.string().regex(/^[0-9a-f]{32}$/), expectedVersion }))
        .mutation(({ ctx, input }) =>
          run(() => categorisation().deleteRule(ctx.user.userId, input.id, input.expectedVersion)),
        ),
    }),
    insights: router({
      get: protectedProcedure
        .meta({
          mcp: 'The "Worth knowing" insights Gemini wrote from the user\'s balances, budget and transactions: each has a tone (good, bad or neutral), a title, a detail and the app page it relates to. Also when and for which month they were written, whether a new set is being generated (status "generating") and any error from the last attempt. insights is null until the first generation.',
        })
        .query(({ ctx }) => run(() => insights().get(ctx.user.userId))),
      regenerate: protectedProcedure
        .meta({
          mcp: "Have Gemini write a fresh set of insights from the current data. This happens by itself whenever a snapshot is recorded, takes a minute or two and uses the AI quota, so only do it when the user asks. Returns straight away with status generating; read insights_get for the result.",
        })
        .mutation(({ ctx }) => run(() => insights().request(ctx.user.userId, "manual"))),
    }),
    endute: router({
      connect: protectedProcedure
        .input(
          z.object({
            apiKey: z
              .string()
              .trim()
              .regex(/^edk_[A-Za-z0-9_-]{8}_[A-Za-z0-9_-]{43}$/, "Enter a valid Endute API key."),
            expectedVersion,
          }),
        )
        .mutation(({ ctx, input }) => run(() => endute().connect(ctx.user.userId, input))),
      refresh: protectedProcedure
        .meta({
          mcp: "Fetch the latest account list and balances from Endute for a bank connection. id is the bank connection id from overview_get.",
        })
        .input(z.object({ id: identifier }))
        .mutation(({ ctx, input }) => run(() => endute().refresh(ctx.user.userId, input.id))),
      select: protectedProcedure
        .meta({
          mcp: "Choose which Endute accounts are tracked. externalIds is the full list to track; an account left out stops syncing and becomes a manual account. expectedVersion is the bank connection's version.",
        })
        .input(
          z.object({ id: identifier, externalIds: z.array(identifier).max(80), expectedVersion }),
        )
        .mutation(({ ctx, input }) =>
          run(() =>
            endute().select(ctx.user.userId, input.id, input.externalIds, input.expectedVersion),
          ),
        ),
      disconnect: protectedProcedure
        .meta({
          mcp: "Disconnect Endute. Its API key is deleted, tracked accounts become manual accounts and history is kept; reconnecting needs the key entered in the app. Confirm with the user first. expectedVersion is the bank connection's version.",
        })
        .input(z.object({ id: identifier, expectedVersion }))
        .mutation(({ ctx, input }) =>
          run(() => endute().disconnect(ctx.user.userId, input.id, input.expectedVersion)),
        ),
    }),
    monzo: router({
      start: protectedProcedure
        .input(
          z.object({
            clientId: z.string().trim().min(1).max(512),
            clientSecret: z.string().trim().min(1).max(512),
            connectionId: identifier.optional(),
          }),
        )
        .mutation(({ ctx, input }) =>
          run(() => monzo().start(ctx.user.userId, ctx.sessionHash ?? "", input)),
        ),
      refresh: protectedProcedure
        .meta({
          mcp: "Fetch the latest accounts, pots and balances from Monzo for a bank connection. id is the bank connection id from overview_get.",
        })
        .input(z.object({ id: identifier }))
        .mutation(({ ctx, input }) => run(() => monzo().refresh(ctx.user.userId, input.id))),
      select: protectedProcedure
        .meta({
          mcp: "Choose which Monzo accounts and pots are tracked. externalIds is the full list to track; one left out stops syncing and becomes a manual account. expectedVersion is the bank connection's version.",
        })
        .input(
          z.object({ id: identifier, externalIds: z.array(identifier).max(80), expectedVersion }),
        )
        .mutation(({ ctx, input }) =>
          run(() =>
            monzo().select(ctx.user.userId, input.id, input.externalIds, input.expectedVersion),
          ),
        ),
      disconnect: protectedProcedure
        .meta({
          mcp: "Disconnect Monzo. Access is revoked, tracked accounts become manual accounts and history is kept; reconnecting must be done in the app. Confirm with the user first. expectedVersion is the bank connection's version.",
        })
        .input(z.object({ id: identifier, expectedVersion }))
        .mutation(({ ctx, input }) =>
          run(() => monzo().disconnect(ctx.user.userId, input.id, input.expectedVersion)),
        ),
    }),
    // Session-only: an access token can never list, mint or revoke tokens.
    tokens: router({
      list: protectedProcedure.query(({ ctx }) => run(() => tokens().list(ctx.user.userId))),
      create: protectedProcedure
        .input(
          z.object({ name: z.string().trim().min(1).max(60), scope: z.enum(["read", "write"]) }),
        )
        .mutation(({ ctx, input }) => run(() => tokens().create(ctx.user.userId, input))),
      revoke: protectedProcedure
        .input(z.object({ id: z.uuid() }))
        .mutation(({ ctx, input }) => run(() => tokens().revoke(ctx.user.userId, input.id))),
    }),
    connections: router({
      setDisplayMode: protectedProcedure
        .meta({
          mcp: "Show a Trading 212 connection as one account or as its individual holdings. expectedVersion is the connection's version.",
        })
        .input(z.object({ id: identifier, displayMode: connectionDisplayMode, expectedVersion }))
        .mutation(({ ctx, input }) =>
          run(() =>
            d.connections.setDisplayMode(
              ctx.user.userId,
              input.id,
              input.displayMode,
              input.expectedVersion,
            ),
          ),
        ),
      connect: protectedProcedure
        .input(connectionInput)
        .mutation(({ ctx, input }) => run(() => d.connections.connect(ctx.user.userId, input))),
      disconnect: protectedProcedure
        .meta({
          mcp: "Disconnect a Trading 212 connection. Its credentials are deleted and history is kept; reconnecting needs the API key entered in the app. Confirm with the user first. version is the connection's current version.",
        })
        .input(z.object({ id: identifier, version: z.number().int().positive() }))
        .mutation(({ ctx, input }) =>
          run(() => d.connections.disconnect(ctx.user.userId, input.id, input.version)),
        ),
      refresh: protectedProcedure
        .meta({ mcp: "Fetch the current value and holdings of a Trading 212 connection." })
        .input(z.object({ id: identifier }))
        .mutation(({ ctx, input }) =>
          run(() => d.connections.refreshValue(ctx.user.userId, input.id)),
        ),
      historyStart: protectedProcedure
        .meta({
          mcp: "Restart the import of a Trading 212 connection's cash history from the beginning. The import then advances with connections_history_step.",
        })
        .input(z.object({ id: identifier }))
        .mutation(({ ctx, input }) =>
          run(() => d.connections.restartHistory(ctx.user.userId, input.id)),
        ),
      historyStep: protectedProcedure
        .meta({
          mcp: "Advance a Trading 212 cash-history import by one bounded, rate-limited step. Returns the connection; repeat until history.completedAt is set, waiting until history.retryAt when it is present.",
        })
        .input(z.object({ id: identifier }))
        .mutation(({ ctx, input }) =>
          run(() => d.connections.advanceHistory(ctx.user.userId, input.id)),
        ),
    }),
  });
}
