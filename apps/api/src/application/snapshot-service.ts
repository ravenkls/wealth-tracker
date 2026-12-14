import type { EnduteService } from "./endute-service";
import type { MonzoService } from "./monzo-service";
import type { InlineCorrectionInput } from "./schemas";
import {
  calculateNetWorth,
  calculateRecordedNetWorth,
  hasManualBalance,
  month,
} from "@wealth/domain";
import type { Snapshot } from "@wealth/domain";
import type { WealthStore } from "../storage/records";
import type { InvestmentProvider, TradingCredentials } from "../integrations/trading212";
import type { CredentialCipher } from "../auth/encryption";
import { hash } from "../auth/tokens";
import { ConflictError } from "../storage/errors";
import type { CurrentSnapshotInput, HistoricalSnapshotInput, CorrectionInput } from "./schemas";

export class InputError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "InputError";
  }
}
// A newer save elsewhere wins over a follow-up write; the snapshot itself is already stored.
async function unlessChangedElsewhere(write: Promise<unknown>) {
  try {
    await write;
  } catch (error) {
    if (!(error instanceof ConflictError)) throw error;
  }
}
function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
  if (value && typeof value === "object")
    return `{${Object.entries(value)
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([key, item]) => `${JSON.stringify(key)}:${canonical(item)}`)
      .join(",")}}`;
  return JSON.stringify(value);
}
export const operationDigest = (kind: string, value: unknown) =>
  hash(`${kind}:${canonical(value)}`);
export function currentMonth(now: Date) {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Europe/London",
    year: "numeric",
    month: "2-digit",
  }).formatToParts(now);
  return month(
    `${parts.find((part) => part.type === "year")!.value}-${parts.find((part) => part.type === "month")!.value}`,
  );
}

export class SnapshotService {
  constructor(
    private readonly store: WealthStore,
    private readonly provider: InvestmentProvider,
    private readonly cipher: CredentialCipher,
    private readonly now: () => Date = () => new Date(),
    private readonly banks?: Pick<MonzoService, "snapshotBalances">,
    private readonly endute?: Pick<EnduteService, "snapshotBalances">,
  ) {}
  private async existing(
    userId: string,
    input: { month: string; expectedVersion: number; replaceConfirmed: boolean },
  ) {
    const existing = await this.store.snapshots.get(userId, input.month);
    if ((existing?.version ?? 0) !== input.expectedVersion) throw new ConflictError();
    if (existing && !input.replaceConfirmed)
      throw new InputError("Confirm replacing this month before saving.");
    return existing?.data ?? null;
  }
  private async commit(
    userId: string,
    snapshot: Snapshot,
    input: { expectedVersion: number; operationId: string },
    digest: string,
    accounts: Parameters<WealthStore["saveSnapshot"]>[5] = [],
  ) {
    if (Buffer.byteLength(JSON.stringify(snapshot), "utf8") > 250000)
      throw new InputError(
        "This snapshot contains too much detail to save. Reduce the number of accounts or contact support.",
      );
    return this.store.saveSnapshot(
      userId,
      snapshot,
      input.expectedVersion,
      input.operationId,
      digest,
      accounts,
    );
  }
  async record(userId: string, input: CurrentSnapshotInput) {
    const digest = operationDigest("current", input);
    const replay = await this.store.receipt(userId, input.operationId, digest);
    if (replay) return replay;
    const now = this.now();
    if (input.month !== currentMonth(now))
      throw new InputError(
        "Live investment values can only be recorded for the current month. Use Add past month for history.",
      );
    const existing = await this.existing(userId, input);
    const accounts = (await this.store.accounts.list(userId))
      .map((record) => record.data)
      .filter((account) => !account.archived);
    const manualAccounts = accounts.filter(hasManualBalance);
    const syncedAccounts = accounts.filter((account) => !hasManualBalance(account));
    if (
      new Set(input.balances.map((row) => row.accountId)).size !== input.balances.length ||
      input.balances.length !== manualAccounts.length
    )
      throw new InputError("Account list changed. Reload before recording.");
    const balances: Snapshot["balances"] = manualAccounts.map((account) => {
      const row = input.balances.find((balance) => balance.accountId === account.id);
      if (!row) throw new InputError("Enter a balance for every active account.");
      return {
        accountId: account.id,
        name: account.name,
        kind: account.kind,
        balance: row.balance,
      };
    });
    if (syncedAccounts.some((account) => account.automation?.provider === "monzo") && !this.banks)
      throw new InputError("Monzo tracking is unavailable.");
    if (syncedAccounts.some((account) => account.automation?.provider === "endute") && !this.endute)
      throw new InputError("Endute tracking is unavailable.");
    const connections = (await this.store.connections.list(userId))
      .map((record) => record.data)
      .filter((connection) => !connection.disconnected);
    const [automaticBalances, investments] = await Promise.all([
      Promise.all([
        this.banks
          ? this.banks.snapshotBalances(
              userId,
              syncedAccounts.filter((account) => account.automation?.provider === "monzo"),
            )
          : Promise.resolve([]),
        this.endute
          ? this.endute.snapshotBalances(
              userId,
              syncedAccounts.filter((account) => account.automation?.provider === "endute"),
            )
          : Promise.resolve([]),
      ]).then((groups) => groups.flat()),
      Promise.all(
        connections.map(async (connection) => {
          const credentials = JSON.parse(
            await this.cipher.decrypt(
              connection.encryptedCredentials!,
              `${userId}/${connection.id}`,
            ),
          ) as TradingCredentials;
          const value = await this.provider.value(credentials);
          if (value.providerId !== connection.id)
            throw new InputError(
              "Trading 212 account identity changed. Reconnect it before recording.",
            );
          return {
            connectionId: connection.id,
            name: connection.name,
            accountType: connection.accountType,
            ...value,
            positions: [...value.positions],
          };
        }),
      ),
    ]);
    balances.push(...automaticBalances);
    const captured = this.now();
    if (input.month !== currentMonth(captured))
      throw new InputError(
        "The calendar month changed while fetching values. Reload and record the new month.",
      );
    const capturedAt = captured.toISOString();
    const totals = calculateRecordedNetWorth(balances, investments);
    const snapshot: Snapshot = {
      month: input.month,
      version: input.expectedVersion + 1,
      source: "current",
      capturedAt,
      createdAt: existing?.createdAt ?? capturedAt,
      updatedAt: capturedAt,
      balances,
      investments,
      cash: totals.cash,
      investmentTotal: totals.investments,
      pensions: totals.pensions,
      total: totals.total,
      notes: input.notes,
      periodIncome: input.periodIncome,
      cashPensionContributions: input.cashPensionContributions,
    };
    // A typed balance becomes that account's working balance, so Accounts shows what was just
    // recorded. Read again here: the bank refresh above may have saved these accounts.
    const confirmed = (await this.store.accounts.list(userId)).flatMap((record) => {
      const row = input.balances.find((balance) => balance.accountId === record.id);
      return row && !record.data.archived && hasManualBalance(record.data)
        ? [
            {
              expectedVersion: record.version,
              createdAt: record.createdAt,
              data: { ...record.data, workingBalance: row.balance, version: record.version + 1 },
            },
          ]
        : [];
    });
    // One transaction holds a limited number of records; any beyond that follow it.
    const saved = await this.commit(userId, snapshot, input, digest, confirmed.slice(0, 90));
    await Promise.all([
      ...confirmed
        .slice(90)
        .map((account) =>
          unlessChangedElsewhere(
            this.store.accounts.save(
              userId,
              account.data.id,
              account.data,
              account.expectedVersion,
            ),
          ),
        ),
      // Keep the valuation just fetched, so the connection is as current as the snapshot.
      ...investments.map(async (value) => {
        const current = await this.store.connections.get(userId, value.connectionId);
        if (!current || current.data.disconnected) return;
        await unlessChangedElsewhere(
          this.store.connections.save(
            userId,
            current.id,
            {
              ...current.data,
              version: current.version + 1,
              valuation: {
                ...current.data.valuation,
                total: value.total,
                cash: value.cash,
                fetchedAt: value.fetchedAt,
                positions: value.positions,
              },
            },
            current.version,
          ),
        );
      }),
    ]);
    return saved;
  }
  async historical(userId: string, input: HistoricalSnapshotInput) {
    const digest = operationDigest("historical", input);
    const replay = await this.store.receipt(userId, input.operationId, digest);
    if (replay) return replay;
    if (input.month >= currentMonth(this.now()))
      throw new InputError("Choose a past month for manual historical entry.");
    const existing = await this.existing(userId, input);
    const timestamp = this.now().toISOString();
    const totals = calculateNetWorth({
      cash: [input.cash],
      investments: [input.investments],
      pensions: [input.pensions],
    });
    const snapshot: Snapshot = {
      month: input.month,
      version: input.expectedVersion + 1,
      source: "historical",
      capturedAt: null,
      createdAt: existing?.createdAt ?? timestamp,
      updatedAt: timestamp,
      balances: [],
      investments: [],
      cash: input.cash,
      investmentTotal: input.investments,
      pensions: input.pensions,
      total: totals.total,
      notes: input.notes,
      periodIncome: null,
      cashPensionContributions: null,
    };
    return this.commit(userId, snapshot, input, digest);
  }
  async inlineCorrect(userId: string, input: InlineCorrectionInput) {
    const digest = operationDigest("inline-correction", input);
    const replay = await this.store.receipt(userId, input.operationId, digest);
    if (replay) return replay;
    const record = await this.store.snapshots.get(userId, input.month);
    if (!record || record.version !== input.expectedVersion) throw new ConflictError();
    const snapshot = structuredClone(record.data);
    const change = input.change;
    if (change.field === "balance") {
      const balance = snapshot.balances.find((row) => row.accountId === change.accountId);
      if (snapshot.source !== "current" || !balance || balance.automation)
        throw new InputError("Choose a recorded manual account.");
      balance.balance = change.value;
    } else if (
      change.field === "cash" ||
      change.field === "investmentTotal" ||
      change.field === "pensions"
    ) {
      if (snapshot.source !== "historical")
        throw new InputError(
          "Correct individual manual balances. Recorded automated investment valuations are read-only.",
        );
      snapshot[change.field] = change.value;
    } else if (change.field === "notes") {
      snapshot.notes = change.value;
    } else {
      if (snapshot.source !== "current" && !snapshot.historicalSavings)
        throw new InputError(
          "Add a historical reading date and account coverage before editing interval inputs.",
        );
      snapshot[change.field] = change.value;
      if (change.field === "periodIncome" && snapshot.historicalSavings)
        snapshot.historicalSavings.assumedMonthlyIncome = null;
    }
    const totals =
      snapshot.source === "current"
        ? calculateRecordedNetWorth(snapshot.balances, snapshot.investments)
        : calculateNetWorth({
            cash: [snapshot.cash],
            pensions: [snapshot.pensions],
            investments: [snapshot.investmentTotal],
          });
    return this.commit(
      userId,
      {
        ...snapshot,
        cash: totals.cash,
        investmentTotal: totals.investments,
        pensions: totals.pensions,
        total: totals.total,
        version: snapshot.version + 1,
        updatedAt: this.now().toISOString(),
      },
      input,
      digest,
    );
  }
  async correct(userId: string, input: CorrectionInput) {
    const digest = operationDigest("correction", input);
    const replay = await this.store.receipt(userId, input.operationId, digest);
    if (replay) return replay;
    const existing = await this.existing(userId, input);
    if (!existing || existing.source !== "current")
      throw new InputError("Use historical totals to edit this record.");
    if (
      input.balances.length !== existing.balances.filter((row) => !row.automation).length ||
      new Set(input.balances.map((row) => row.accountId)).size !== input.balances.length
    )
      throw new InputError("Correction must include the recorded accounts.");
    const balances = existing.balances.map((row) => {
      if (row.automation) return row;
      const updated = input.balances.find((item) => item.accountId === row.accountId);
      if (!updated) throw new InputError("Correction must include the recorded accounts.");
      return { ...row, balance: updated.balance };
    });
    const totals = calculateRecordedNetWorth(balances, existing.investments);
    return this.commit(
      userId,
      {
        ...existing,
        version: existing.version + 1,
        updatedAt: this.now().toISOString(),
        balances,
        cash: totals.cash,
        investmentTotal: totals.investments,
        pensions: totals.pensions,
        total: totals.total,
        notes: input.notes,
        periodIncome: input.periodIncome,
        cashPensionContributions: input.cashPensionContributions,
      },
      input,
      digest,
    );
  }
}
