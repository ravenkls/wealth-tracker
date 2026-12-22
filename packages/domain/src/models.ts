import type { ManualAccountKind } from "./account-types";
import type { Month } from "./month";
import type { Pence } from "./money";
import type { PayFrequency } from "./budget-rules";

export interface ManualAccount {
  id: string;
  name: string;
  kind: ManualAccountKind;
  archived: boolean;
  workingBalance?: Pence | null;
  automation?: {
    provider: "monzo" | "endute";
    connectionId: string;
    externalId: string;
    // The provider stopped returning this account; its balance is entered manually until it returns.
    unsynced?: boolean;
    // The user chose this name, so refreshes keep it instead of the provider's.
    renamed?: boolean;
  };
  version: number;
}
export interface BudgetLine {
  essential?: boolean;
  category?: string | null;
  id: string;
  name: string;
  amount: Pence;
  frequency: "monthly" | "annual";
  destinationId: string | null;
}
export interface ForecastAssumptions {
  spendingLow: Pence;
  spendingUsual: Pence;
  spendingHigh: Pence;
  annualGrowth: number;
  annualVolatility: number;
}
// A budget category whose unspent money carries forward. `opening` is what it carried into
// `since`, the first month whose budget and spending count towards the pot. `cleared` is the
// last time the pot was reset to nothing: the day (YYYY-MM-DD) and what was added to get it
// there, which is positive for an overspend written off and stays in the pot from then on.
export interface BudgetRollover {
  category: string;
  since: Month;
  opening: Pence;
  cleared?: { on: string; amount: Pence } | undefined;
}
// Money moved from one resetting budget category to another for a single period: a week,
// named by its Monday (YYYY-MM-DD), or a month (YYYY-MM). It is gone when the period ends.
export interface BudgetMove {
  period: string;
  from: string;
  to: string;
  amount: Pence;
  // How much of it the receiver may spend in a week: all of it unless stated. A move made to
  // catch a month up adds only what clears that week's overspend, never fresh spending room.
  received?: Pence | undefined;
  // The month a week's move counts towards (YYYY-MM); the month of its Monday unless stated.
  month?: string | undefined;
}
// Money held back from one resetting budget category for one week, named by its Monday, so
// that its month gets back on pace.
export interface BudgetHold {
  period: string;
  category: string;
  amount: Pence;
}
export interface BudgetPlan {
  forecastAssumptions?: ForecastAssumptions;
  emergencyAccountIds?: string[];
  // Budget categories that are fixed bills: checked off, never paced.
  liveBudgetExclusions?: string[];
  liveBudgetRollovers?: BudgetRollover[];
  // Whether the resetting categories start again every Monday or on the 1st.
  liveBudgetPeriod?: "week" | "month";
  liveBudgetMoves?: BudgetMove[];
  liveBudgetHolds?: BudgetHold[];
  salary: Pence;
  payFrequency: PayFrequency;
  sideIncome: Pence;
  expenses: BudgetLine[];
  savingsAllocations: BudgetLine[];
  emergencyMonths: number | null;
  targetCashShare: number | null;
  aggressiveness: 1 | 2 | 3;
  cashDestinationId: string | null;
  investmentDestinationId: string | null;
  cashGoal: Pence | null;
  endOfYearGoal: Pence | null;
  depositGoal: Pence | null;
  depositInvestmentFraction: number | null;
  depositSavingsFraction: number | null;
  jobStartMonth: Month | null;
}
export interface Position {
  ticker: string;
  name: string;
  quantity: number;
  value: Pence;
}
export interface SavedInvestment {
  connectionId: string;
  name: string;
  accountType: "invest" | "isa";
  total: Pence;
  cash: Pence;
  fetchedAt: string;
  positions: Position[];
}
export interface Snapshot {
  month: Month;
  version: number;
  source: "current" | "historical";
  capturedAt: string | null;
  historicalSavings?: {
    readingDate: string;
    connectionIds: string[];
    cashCoverageId: string;
    assumedMonthlyIncome: Pence | null;
  };
  createdAt: string;
  updatedAt: string;
  balances: {
    accountId: string;
    name: string;
    kind: ManualAccountKind;
    balance: Pence;
    automation?: {
      provider: "monzo" | "endute";
      connectionId: string;
      externalId: string;
      fetchedAt: string;
    };
  }[];
  investments: SavedInvestment[];
  cash: Pence;
  investmentTotal: Pence;
  pensions: Pence;
  total: Pence;
  notes: string;
  periodIncome: Pence | null;
  cashPensionContributions: Pence | null;
}
export interface HistoryProgress {
  transactionsNext: string | null;
  dividendsNext: string | null;
  transactionsDone: boolean;
  dividendsDone: boolean;
  startedAt: string;
  completedAt: string | null;
  retryAt: string | null;
  error: string | null;
}
export type ConnectionDisplayMode = "account" | "holdings";
export interface Connection {
  displayMode?: ConnectionDisplayMode;
  id: string;
  name: string;
  accountType: "invest" | "isa";
  version: number;
  encryptedCredentials: string | null;
  disconnected: boolean;
  valuation: SavedInvestment;
  history: HistoryProgress;
}
export type PublicConnection = Omit<Connection, "encryptedCredentials">;
export interface BankBalance {
  fetchedAt?: string;
  sandbox?: boolean;
  id: string;
  parentAccountId: string;
  name: string;
  type: "account" | "pot";
  kind?: "cash" | "debt";
  balance: Pence;
}
export interface BankConnection {
  id: string;
  provider: "monzo" | "endute";
  version: number;
  encryptedCredentials: string | null;
  disconnected: boolean;
  status: "awaiting-approval" | "ready" | "reconnect";
  valuation: { balances: BankBalance[]; fetchedAt: string } | null;
  error: string | null;
  leaseUntil: number;
  refreshInFlight: boolean;
  retryAt?: string | null;
}
export type PublicBankConnection = Pick<
  BankConnection,
  "id" | "provider" | "version" | "status" | "valuation" | "error"
>;
export interface CashEvent {
  reference: string;
  amount: Pence;
  occurredAt: string;
  type: string;
  source: "transaction" | "dividend";
}

export interface TablePreferences {
  columnOrder: string[];
  rowOrder: string[];
  grouping: string[];
  sorting: { id: string; desc: boolean }[];
}
