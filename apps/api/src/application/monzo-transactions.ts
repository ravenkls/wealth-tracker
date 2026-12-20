import Decimal from "decimal.js";
import type { BankConnection } from "@wealth/domain";
import type { EnduteTransaction } from "../integrations/endute";
import {
  MonzoError,
  type MonzoTransaction,
  type MonzoTransactionProvider,
} from "../integrations/monzo";
import type { WealthStore } from "../storage/records";
import type { TransactionSyncState } from "../storage/endute-transactions";
import type { MonzoService } from "./monzo-service";
import { InputError } from "./snapshot-service";

// Monzo publishes no rate limits, so a scheduled run reads it far less often than it is woken.
const pollInterval = 15 * 60000;
// Without a Retry-After, a rate-limited import waits this long.
const defaultBackoff = 15 * 60000;
// Monzo serves only the last 90 days once five minutes have passed since sign-in.
const historyDays = 89;
// Each read goes back this far again, for transactions that settled or changed amount since.
const overlapDays = 14;

const londonDate = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Europe/London",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});
/** A Monzo transaction in the shape imported rows are stored in. */
export function monzoRow(tx: MonzoTransaction, pots: ReadonlyMap<string, string>) {
  return {
    id: tx.id,
    booking_date: londonDate.format(new Date(tx.created)),
    value_date: tx.settled ? londonDate.format(new Date(tx.settled)) : null,
    amount: new Decimal(tx.amount).div(100).toFixed(2),
    currency: tx.currency,
    // A pot transfer's own description is the pot's ID, and a card payment's is the raw
    // terminal text; the names are what the bank's app, and rows from other feeds, show.
    description: tx.potId
      ? (pots.get(tx.potId) ?? "Pot transfer")
      : (tx.merchantName ?? tx.description),
    counterparty: tx.counterpartyName,
    enrichment: {
      merchant_name: tx.merchantName,
      category: tx.category,
      brand_domain: null,
      confidence: null,
      source: "monzo",
    },
    sandbox: false,
    // The same ID a feed reading Monzo through Open Banking reports, which is what stops
    // one transaction being stored twice.
    upstream_transaction_id: tx.id,
    proprietary_bank_transaction_code: tx.scheme,
  } satisfies EnduteTransaction;
}

export interface MonzoImportRun {
  background: boolean;
  startedAt: string;
  deadline: number;
  maxPages: number;
  leaseToken: string;
  checkpoint: () => Promise<void>;
}
export class MonzoTransactionImporter {
  constructor(
    private readonly store: WealthStore,
    private readonly provider: MonzoTransactionProvider,
    private readonly access: Pick<MonzoService, "accessToken">,
    private readonly now: () => Date = () => new Date(),
  ) {}

  /** Imports into `state.monzo`, recording its own failure there so other feeds still run. */
  async run(
    owner: string,
    banks: BankConnection[],
    state: TransactionSyncState,
    run: MonzoImportRun,
  ) {
    const monzo = (state.monzo ??= { accounts: {}, polledAt: null, retryAt: null, error: null });
    const now = this.now().getTime();
    if (monzo.retryAt && Date.parse(monzo.retryAt) > now) return;
    // Current accounts only. Flex is a debt account, left out until its transactions have been
    // checked against the current account's, so that nothing is counted twice.
    const accounts = banks.flatMap((bank) =>
      bank.status === "ready"
        ? (bank.valuation?.balances ?? [])
            .filter((balance) => balance.type === "account" && balance.kind !== "debt")
            .map((balance) => ({ bank, id: balance.id, name: balance.name }))
        : [],
    );
    const listed = new Set(
      banks.flatMap((bank) => (bank.valuation?.balances ?? []).map((balance) => balance.id)),
    );
    for (const id of Object.keys(monzo.accounts)) if (!listed.has(id)) delete monzo.accounts[id];
    const catchingUp =
      !state.aliases?.done ||
      accounts.some((account) => {
        const progress = monzo.accounts[account.id];
        return !progress?.backfillDone || !!progress.next;
      });
    if (
      run.background &&
      !catchingUp &&
      monzo.polledAt &&
      now - Date.parse(monzo.polledAt) < pollInterval
    )
      return;
    monzo.error = null;
    monzo.retryAt = null;
    const timeLeft = () => Date.now() < run.deadline - 2500;
    try {
      // Rows another feed imported before aliases existed must be indexed before any
      // Monzo row is stored, or the transactions both hold would be stored twice.
      state.aliases ??= { cursor: null, done: false };
      while (!state.aliases.done && timeLeft()) {
        const cursor = await this.store.transactions.indexAliases(owner, state.aliases.cursor);
        state.aliases = { cursor, done: !cursor };
        await run.checkpoint();
      }
      if (!state.aliases.done) return;
      const pots = new Map(
        banks.flatMap((bank) =>
          (bank.valuation?.balances ?? [])
            .filter((balance) => balance.type === "pot")
            .map((balance): [string, string] => [balance.id, balance.name]),
        ),
      );
      const tokens = new Map<string, string>();
      let pages = 0;
      let complete = true;
      for (const account of accounts) {
        const progress = (monzo.accounts[account.id] ??= {
          cycleStartedAt: null,
          next: null,
          from: null,
          lastCompletedAt: null,
          backfillDone: false,
        });
        for (;;) {
          if (pages >= run.maxPages || !timeLeft()) {
            complete = false;
            break;
          }
          if (!progress.next) {
            progress.cycleStartedAt = run.startedAt;
            progress.from = new Date(
              progress.backfillDone && progress.lastCompletedAt
                ? Date.parse(progress.lastCompletedAt) - overlapDays * 86400000
                : now - historyDays * 86400000,
            ).toISOString();
          }
          if (!tokens.has(account.bank.id))
            tokens.set(account.bank.id, await this.access.accessToken(owner, account.bank.id));
          const page = await this.provider.transactions(
            tokens.get(account.bank.id)!,
            account.id,
            progress.next ?? progress.from!,
            AbortSignal.timeout(Math.max(run.deadline - Date.now(), 1)),
          );
          const rows = page.results
            .filter((tx) => !tx.declined)
            .map((tx) => ({
              ...monzoRow(tx, pots),
              accountId: account.id,
              accountName: account.name,
              institution: "Monzo",
              importedAt: this.now().toISOString(),
            }));
          // A zero amount is a card check, unless it is a held payment that was released.
          const zero = rows.filter((row) => new Decimal(row.amount).isZero());
          const known = zero.length ? await this.store.transactions.known(owner, zero) : null;
          await this.store.transactions.putPage(
            owner,
            rows.filter((row) => !new Decimal(row.amount).isZero() || known!.has(row.id)),
            run.leaseToken,
            { bankId: account.bank.id },
          );
          pages++;
          progress.next = page.next;
          state.lastSyncedAt = this.now().toISOString();
          if (!page.next) {
            progress.backfillDone = true;
            progress.lastCompletedAt = progress.cycleStartedAt ?? run.startedAt;
            progress.from = null;
          }
          await run.checkpoint();
          if (!page.next) break;
        }
        if (!complete) break;
      }
      if (complete) monzo.polledAt = run.startedAt;
    } catch (error) {
      monzo.error =
        error instanceof MonzoError || error instanceof InputError
          ? error.message
          : "Monzo transactions could not be imported. Saved transactions are available; try again.";
      if (error instanceof MonzoError && error.kind === "rate-limit")
        monzo.retryAt = new Date(
          this.now().getTime() +
            (error.retryAfterSeconds ? error.retryAfterSeconds * 1000 : defaultBackoff),
        ).toISOString();
    }
  }
}
