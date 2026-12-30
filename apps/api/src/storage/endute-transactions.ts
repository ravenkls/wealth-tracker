import { hash } from "../auth/tokens";
import Decimal from "decimal.js";
import { createConversions } from "electrodb";
import type { EnduteTransaction } from "../integrations/endute";
import { InputError } from "../application/snapshot-service";
import { ConflictError, hasErrorName } from "./errors";
import { batches, committed, getAll } from "./electro";
import type { WealthService } from "./records";

export interface TransactionRange {
  from: string;
  to: string;
}

export interface StoredEnduteTransaction extends EnduteTransaction {
  accountId: string;
  accountName: string;
  institution: string;
  importedAt: string;
}
export interface AccountTransactionProgress {
  cycleStartedAt: string | null;
  next: string | null;
  from: string | null;
  lastCompletedAt: string | null;
  backfillDone: boolean;
}
export interface MonzoSyncState {
  accounts: Record<string, AccountTransactionProgress>;
  polledAt: string | null;
  retryAt: string | null;
  error: string | null;
}
/** Endute checks its stored key is unchanged; other feeds only that the bank is still connected. */
export type ImportGuard = string | { bankId: string };
export interface TransactionSyncState {
  // Endute's accounts and errors sit at the top level, where they were before Monzo imported too.
  accounts: Record<string, AccountTransactionProgress>;
  monzo?: MonzoSyncState;
  // Rows imported before aliases existed are indexed once, in pages.
  aliases?: { cursor: string | null; done: boolean };
  accountIndex: number;
  lastAttemptAt: string | null;
  lastSyncedAt: string | null;
  error: string | null;
  retryAt: string | null;
  leaseUntil: number;
  leaseToken: string | null;
}
export const emptySync = (): TransactionSyncState => ({
  accounts: {},
  accountIndex: 0,
  lastAttemptAt: null,
  lastSyncedAt: null,
  error: null,
  retryAt: null,
  leaseUntil: 0,
  leaseToken: null,
});

export class EnduteTransactionStore {
  private readonly e: WealthService["entities"];
  constructor(private readonly service: WealthService) {
    this.e = service.entities;
  }

  async register(owner: string) {
    await this.e.enduteJob.put({ owner }).go();
  }
  async unregister(owner: string) {
    await this.e.enduteJob.delete({ owner }).go();
  }
  async jobs(after?: string) {
    const page = await this.e.enduteJob.query
      .primary({})
      .go({ limit: 20, ...(after ? { cursor: after } : {}) });
    return { owners: page.data.map((item) => item.owner), next: page.cursor ?? undefined };
  }
  async state(owner: string): Promise<TransactionSyncState> {
    const { data } = await this.e.enduteSync.get({ owner }).go({ consistent: true });
    return {
      ...((data?.data as TransactionSyncState | undefined) ?? emptySync()),
      leaseUntil: data?.leaseUntil ?? 0,
    };
  }
  async acquire(owner: string, token: string, now: number): Promise<TransactionSyncState | null> {
    try {
      const { data } = await this.e.enduteSync
        .update({ owner })
        .set({ leaseUntil: now + 150000, leaseToken: token })
        .where((a, o) => `${o.notExists(a.leaseUntil)} OR ${o.lte(a.leaseUntil, now)}`)
        .go({ response: "all_new" });
      return {
        ...((data.data as TransactionSyncState | undefined) ?? emptySync()),
        leaseUntil: now + 150000,
        leaseToken: token,
      };
    } catch (error) {
      if (hasErrorName(error, "ConditionalCheckFailedException")) return null;
      throw error;
    }
  }
  async checkpoint(owner: string, state: TransactionSyncState, release: boolean) {
    const leaseUntil = release ? 0 : state.leaseUntil;
    await this.e.enduteSync
      .update({ owner })
      .set({ data: { ...state, leaseUntil, leaseToken: null }, leaseUntil })
      .where((a, o) => o.eq(a.leaseToken, state.leaseToken))
      .go();
  }
  async putPage(
    owner: string,
    rows: StoredEnduteTransaction[],
    token: string,
    guard?: ImportGuard,
  ) {
    const key = (row: StoredEnduteTransaction) => `${row.accountId}#${row.id}`;
    // Stable IDs deduplicate overlapping provider pages; date changes move the chronological row.
    const byKey = new Map(rows.map((row) => [key(row), row]));
    if (!byKey.size) return;
    // A bank's own ID belongs to the first row stored with it. The same transaction arriving
    // through another feed has another account ID, and is that row again, not a new one.
    const aliases = await this.aliases(
      owner,
      [...byKey.values()].flatMap((row) => row.upstream_transaction_id || []),
    );
    const claims = new Map<string, string>();
    const repeats: { target: string; row: StoredEnduteTransaction }[] = [];
    for (const row of byKey.values()) {
      const alias = row.upstream_transaction_id;
      if (!alias) continue;
      const holder = aliases.get(alias) ?? claims.get(alias);
      if (!holder) claims.set(alias, key(row));
      else if (holder !== key(row) && holder.split("#")[0] !== row.accountId)
        repeats.push({ target: holder, row });
    }
    if (repeats.length) {
      const held = await this.identities(
        owner,
        repeats.map((repeat) => repeat.target),
      );
      const stored = await this.readRows(
        owner,
        repeats.flatMap(({ target }) => {
          const bookingDate = held.get(target)?.bookingDate;
          return bookingDate ? [{ id: target, bookingDate }] : [];
        }),
      );
      for (const { target, row } of repeats) {
        const existing = stored.get(target);
        if (!existing) {
          // The row that held the ID is gone, so this one takes it over.
          claims.set(row.upstream_transaction_id!, key(row));
          continue;
        }
        byKey.delete(key(row));
        // The stored row keeps its categories and exclusion. Only a changed amount, such as
        // one that settled for a different sum, is carried over to it.
        if (
          existing.currency === row.currency &&
          !new Decimal(existing.amount).eq(row.amount) &&
          !byKey.has(target)
        )
          byKey.set(target, { ...existing, amount: row.amount });
      }
    }
    const unique = [...byKey.values()];
    const claimed = new Map([...claims].map(([alias, id]) => [id, alias]));
    const previous = await this.identities(owner, unique.map(key));
    const fingerprints = new Map(
      unique.map((row) => {
        const { importedAt: _importedAt, ...source } = row;
        return [key(row), hash(JSON.stringify(source))];
      }),
    );
    const changed = unique.filter(
      (row) => previous.get(key(row))?.digest !== fingerprints.get(key(row)),
    );
    // Five writes a row and two checks stay inside DynamoDB's limit of 100 a transaction.
    for (let offset = 0; offset < changed.length; offset += 16) {
      const result = await this.service.transaction
        .write((e) => [
          e.enduteSync
            .check({ owner })
            .where((a, o) => o.eq(a.leaseToken, token))
            .commit(),
          ...(guard
            ? [
                e.bankConnection
                  .check({ owner, id: typeof guard === "string" ? "endute" : guard.bankId })
                  .where((a, o) =>
                    typeof guard === "string"
                      ? `${o.name(a.data)}.encryptedCredentials = ${o.value(a.data, guard as never)} AND ${o.name(a.data)}.disconnected = ${o.value(a.data, false as never)}`
                      : `${o.name(a.data)}.disconnected = ${o.value(a.data, false as never)}`,
                  )
                  .commit(),
              ]
            : []),
          ...changed.slice(offset, offset + 16).flatMap((row) => {
            const id = key(row);
            const digest = fingerprints.get(id)!;
            const old = previous.get(id)?.bookingDate;
            const alias = claimed.get(id);
            return [
              ...(old && old !== row.booking_date
                ? [e.enduteTransaction.delete({ owner, bookingDate: old, id }).commit()]
                : []),
              // Update keeps user-set attributes such as exclusion across re-imports.
              e.enduteTransactionId
                .update({ owner, id })
                .set({ bookingDate: row.booking_date, digest })
                .commit(),
              e.enduteTransaction
                .put({ owner, bookingDate: row.booking_date, id, data: row })
                .commit(),
              e.categoryPending
                .put({ owner, id, bookingDate: row.booking_date, digest, attempts: 0 })
                .commit(),
              ...(alias ? [e.transactionAlias.put({ owner, alias, id }).commit()] : []),
            ];
          }),
        ])
        .go();
      if (!committed(result)) throw new ConflictError();
    }
    // An unchanged row can still lack its alias, when it was stored before aliases were kept.
    const written = new Set(changed.map(key));
    await this.putAliases(
      owner,
      [...claims].flatMap(([alias, id]) => (written.has(id) ? [] : [{ alias, id }])),
    );
  }
  async aliases(owner: string, upstream: string[]) {
    const items = await getAll(
      (keys) => this.e.transactionAlias.get(keys).go({ consistent: true }),
      [...new Set(upstream)].map((alias) => ({ owner, alias })),
      "Transaction identities could not be read.",
    );
    return new Map(items.map((item) => [item.alias, item.id]));
  }
  private async putAliases(owner: string, entries: { alias: string; id: string }[]) {
    let pending = entries.map((entry) => ({ owner, ...entry }));
    for (let attempt = 0; pending.length && attempt < 5; attempt++) {
      if (attempt) await new Promise((resolve) => setTimeout(resolve, 50 * 2 ** attempt));
      const { unprocessed } = await this.e.transactionAlias.put(pending).go();
      pending = pending.filter((entry) => unprocessed.some((key) => key.alias === entry.alias));
    }
    if (pending.length) throw new Error("Transaction identities could not be saved.");
  }
  /** Indexes one page of rows stored before aliases were kept; returns the next cursor. */
  async indexAliases(owner: string, cursor: string | null) {
    const page = await this.list(owner, cursor ?? undefined, 500);
    const found = new Map(
      page.rows.flatMap((row): [string, string][] =>
        row.upstream_transaction_id
          ? [[row.upstream_transaction_id, `${row.accountId}#${row.id}`]]
          : [],
      ),
    );
    const taken = await this.aliases(owner, [...found.keys()]);
    await this.putAliases(
      owner,
      [...found].flatMap(([alias, id]) => (taken.has(alias) ? [] : [{ alias, id }])),
    );
    return page.nextCursor;
  }
  /** The given rows that are already stored, under their own key or another feed's. */
  async known(owner: string, rows: Pick<StoredEnduteTransaction, "accountId" | "id">[]) {
    const [own, aliased] = await Promise.all([
      this.identities(
        owner,
        rows.map((row) => `${row.accountId}#${row.id}`),
      ),
      this.aliases(
        owner,
        rows.map((row) => row.id),
      ),
    ]);
    return new Set(
      rows
        .filter((row) => own.has(`${row.accountId}#${row.id}`) || aliased.has(row.id))
        .map((row) => row.id),
    );
  }
  async identities(owner: string, ids: string[]) {
    const items = await getAll(
      (keys) => this.e.enduteTransactionId.get(keys).go({ consistent: true, concurrent: batches }),
      [...new Set(ids)].map((id) => ({ owner, id })),
      "Transaction identities could not be read.",
    );
    return new Map(
      items.map((item) => [
        item.id,
        { bookingDate: item.bookingDate, digest: item.digest, excluded: item.excluded ?? null },
      ]),
    );
  }
  async exclude(owner: string, id: string, excluded: boolean) {
    try {
      await this.e.enduteTransactionId.patch({ owner, id }).set({ excluded }).go();
    } catch (error) {
      if (hasErrorName(error, "ConditionalCheckFailedException"))
        throw new InputError("Transaction not found.");
      throw error;
    }
  }
  async readRows(owner: string, keys: { id: string; bookingDate: string }[]) {
    const items = await getAll(
      (batch) => this.e.enduteTransaction.get(batch).go({ consistent: true }),
      [...new Map(keys.map(({ id, bookingDate }) => [id, { owner, id, bookingDate }])).values()],
      "Transaction data could not be read.",
    );
    return new Map(items.map((item) => [item.id, item.data as StoredEnduteTransaction]));
  }
  async list(owner: string, cursor?: string, limit = 50, range?: TransactionRange) {
    if (cursor) {
      try {
        // Cursors are client-supplied, so they must stay inside this owner's requested range.
        const start = createConversions(this.e.enduteTransaction).fromCursor.toComposite(cursor);
        if (
          start?.owner !== owner.toLowerCase() ||
          !start.bookingDate ||
          (range && (start.bookingDate < range.from || start.bookingDate > range.to))
        )
          throw new Error();
      } catch {
        throw new InputError("Invalid transaction page cursor. Return to the first page.");
      }
    }
    const query = this.e.enduteTransaction.query.primary({ owner });
    // The upper bound sorts after every transaction key on the final day.
    const page = await (
      range
        ? query.between({ bookingDate: range.from }, { bookingDate: `${range.to}\uffff` })
        : query
    ).go({
      order: "desc",
      consistent: true,
      limit: Math.min(Math.max(limit, 1), 500),
      ...(cursor ? { cursor } : {}),
    });
    return {
      rows: page.data.map((item) => item.data as StoredEnduteTransaction),
      nextCursor: page.cursor ?? null,
    };
  }
}
