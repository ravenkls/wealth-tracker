import { z } from "zod";
import {
  month,
  pence,
  payFrequencies,
  manualAccountKinds,
  investmentTypes,
  validateForecastAssumptions,
  defaultForecastAssumptions,
} from "@wealth/domain";
export const amount = z.number().int().safe().transform(pence);
export const nonnegative = amount.refine((value) => value >= 0, "Amount cannot be negative.");
export const period = z.string().transform((value, ctx) => {
  try {
    return month(value);
  } catch {
    ctx.addIssue({ code: "custom", message: "Use a valid YYYY-MM month." });
    return z.NEVER;
  }
});
export const identifier = z.string().min(1).max(200);
export const expectedVersion = z.number().int().min(0);
const accountName = z.string().trim().min(1).max(100);
export const renameAccountInput = z.object({ id: z.uuid(), name: accountName, expectedVersion });
export const accountInput = z.object({
  id: z.uuid(),
  name: accountName,
  kind: z.enum(manualAccountKinds),
  archived: z.boolean(),
  workingBalance: amount.nullable().optional(),
  expectedVersion,
});
export const investmentTypesInput = z.object({
  types: z
    .record(z.string().min(1).max(120), z.enum(investmentTypes))
    .refine((types) => Object.keys(types).length <= 500, "Choose at most 500 types.")
    .describe(
      'The whole set of chosen types, replacing the last one. Each key is a holding: a broker ticker as it appears in a connection\'s positions, or "account:" followed by the id of a manual investment account. A holding left out goes back to the type guessed from its name.',
    ),
  expectedVersion,
});
const line = z.object({
  essential: z.boolean().default(false),
  category: z
    .string()
    .trim()
    .max(100)
    .nullable()
    .optional()
    .transform((value) => value || null),
  id: z.uuid(),
  name: z.string().trim().min(1).max(100),
  amount: nonnegative,
  frequency: z.enum(["monthly", "annual"]),
  destinationId: identifier.nullable(),
});
const forecastAssumptions = z
  .object({
    spendingLow: amount,
    spendingUsual: amount,
    spendingHigh: amount,
    annualGrowth: z.number().finite(),
    annualVolatility: z.number().finite(),
  })
  .superRefine((value, context) => {
    try {
      validateForecastAssumptions(value);
    } catch (error) {
      context.addIssue({
        code: "custom",
        message: error instanceof Error ? error.message : "Invalid forecast assumptions.",
      });
    }
  });
export const budgetInput = z.object({
  expectedVersion,
  plan: z.object({
    forecastAssumptions: forecastAssumptions.default({ ...defaultForecastAssumptions }),
    emergencyAccountIds: z.array(z.uuid()).max(200).default([]),
    liveBudgetExclusions: z.array(z.string().trim().min(1).max(80)).max(200).default([]),
    liveBudgetRollovers: z
      .array(
        z.object({
          category: z.string().trim().min(1).max(80),
          since: period,
          opening: amount,
          cleared: z
            .object({
              on: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use the day as YYYY-MM-DD."),
              amount,
            })
            .optional(),
        }),
      )
      .max(200)
      .default([]),
    liveBudgetPeriod: z.enum(["week", "month"]).default("month"),
    liveBudgetMoves: z
      .array(
        z.object({
          period: z
            .string()
            .regex(/^\d{4}-\d{2}(-\d{2})?$/, "Use a YYYY-MM month or a YYYY-MM-DD Monday."),
          from: z.string().trim().min(1).max(80),
          to: z.string().trim().min(1).max(80),
          amount: nonnegative,
          received: nonnegative.optional(),
          month: period.optional(),
        }),
      )
      .max(500)
      .default([]),
    liveBudgetHolds: z
      .array(
        z.object({
          period: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use the week's Monday as YYYY-MM-DD."),
          category: z.string().trim().min(1).max(80),
          amount: nonnegative,
        }),
      )
      .max(500)
      .default([]),
    salary: nonnegative,
    payFrequency: z.enum(payFrequencies),
    sideIncome: nonnegative,
    expenses: z.array(line).max(200),
    savingsAllocations: z.array(line).max(200),
    emergencyMonths: z.number().finite().min(0).max(120).nullable(),
    targetCashShare: z.number().min(0).max(1).nullable(),
    aggressiveness: z.union([z.literal(1), z.literal(2), z.literal(3)]),
    cashDestinationId: identifier.nullable(),
    investmentDestinationId: identifier.nullable(),
    cashGoal: nonnegative.nullable(),
    endOfYearGoal: nonnegative.nullable(),
    depositGoal: nonnegative.nullable(),
    depositInvestmentFraction: z.number().min(0).max(1).nullable(),
    depositSavingsFraction: z.number().min(0).max(1).nullable(),
    jobStartMonth: period.nullable(),
  }),
});
const baseSnapshot = {
  month: period.describe("The month being saved, YYYY-MM."),
  expectedVersion: expectedVersion.describe(
    "Version of the snapshot already saved for this month, or 0 if there is none.",
  ),
  operationId: z
    .uuid()
    .describe(
      "A new UUID for this change. Sending the same call again with the same UUID returns the original result instead of saving twice.",
    ),
  notes: z.string().max(2000).describe("Free-text note for the month; empty string for none."),
  replaceConfirmed: z
    .boolean()
    .describe("Must be true to overwrite a month that already has a snapshot; otherwise false."),
};
const manualBalances = z
  .array(
    z.object({
      accountId: z.uuid(),
      balance: amount.describe("Balance in pence; negative for a debt."),
    }),
  )
  .max(200);
const periodIncome = nonnegative
  .nullable()
  .describe(
    "Income actually received, in pence, since the previous snapshot was captured. The budget's monthly income (budgetSummary.income) is the usual starting figure. null means unknown, which leaves this month's savings metrics unavailable.",
  );
const cashPensionContributions = nonnegative
  .nullable()
  .describe(
    "Pension payments made from cash, in pence, since the previous snapshot. Usually 0; employer and salary-sacrifice contributions do not count. null means unknown.",
  );
export const currentSnapshotInput = z.object({
  ...baseSnapshot,
  balances: manualBalances.describe(
    "One entry for every account that is not archived and is not synced (no automation, or automation.unsynced). Synced accounts and investment connections are fetched by the server and must not be listed.",
  ),
  periodIncome,
  cashPensionContributions,
});
export const historicalSnapshotInput = z.object({
  ...baseSnapshot,
  cash: amount.describe("Total cash in pence, net of debts."),
  investments: amount.describe("Total investments in pence."),
  pensions: amount.describe("Total pensions in pence."),
});
export const correctionInput = z.object({
  ...baseSnapshot,
  balances: manualBalances.describe(
    "One entry for every balance in the saved snapshot that has no automation, with its corrected value.",
  ),
  periodIncome,
  cashPensionContributions,
});
export const connectionDisplayMode = z.enum(["account", "holdings"]);
export const connectionInput = z.object({
  displayMode: connectionDisplayMode.default("account"),
  name: z.string().trim().min(1).max(100),
  accountType: z.enum(["invest", "isa"]),
  apiKey: z.string().trim().min(1).max(512),
  apiSecret: z.string().trim().min(1).max(512),
});
export type CurrentSnapshotInput = z.infer<typeof currentSnapshotInput>;
export type HistoricalSnapshotInput = z.infer<typeof historicalSnapshotInput>;
export type CorrectionInput = z.infer<typeof correctionInput>;

export const preferencesInput = z.object({
  id: z.enum([
    "accounts",
    "history",
    "expenses",
    "allocations",
    "connections",
    "analysis",
    "merchants",
    "recurring",
  ]),
  expectedVersion,
  preferences: z.object({
    columnOrder: z.array(identifier).max(50),
    rowOrder: z.array(identifier).max(500),
    grouping: z.array(identifier).max(5),
    sorting: z.array(z.object({ id: identifier, desc: z.boolean() })).max(10),
  }),
});
export const inlineCorrectionInput = z.object({
  month: period,
  expectedVersion,
  operationId: z.uuid(),
  change: z.discriminatedUnion("field", [
    z.object({ field: z.literal("notes"), value: z.string().max(2000) }),
    z.object({ field: z.enum(["cash", "investmentTotal", "pensions"]), value: amount }),
    z.object({
      field: z.enum(["periodIncome", "cashPensionContributions"]),
      value: nonnegative.nullable(),
    }),
    z.object({ field: z.literal("balance"), accountId: z.uuid(), value: amount }),
  ]),
});
export type InlineCorrectionInput = z.infer<typeof inlineCorrectionInput>;
