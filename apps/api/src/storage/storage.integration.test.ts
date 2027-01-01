import { randomUUID } from "node:crypto";
import { CreateTableCommand, DeleteTableCommand } from "@aws-sdk/client-dynamodb";
import { DynamoDBDocumentClient } from "@aws-sdk/lib-dynamodb";
import { afterAll, beforeAll, expect, it } from "vitest";
import { createLocalDatabase } from "../local/database";
import { DynamoAuthStore } from "../auth/store";
import { AccessTokenService, DynamoAccessTokenStore } from "../auth/access-tokens";
import { WealthStore } from "./records";
import { hasErrorName } from "./errors";
import { month, pence } from "@wealth/domain";
import type { Snapshot } from "@wealth/domain";
const database = createLocalDatabase(`http://127.0.0.1:${process.env.DYNAMODB_PORT ?? 8000}`);
const client = DynamoDBDocumentClient.from(database, {
  marshallOptions: { removeUndefinedValues: true },
});
const table = `wealth-test-${randomUUID()}`;
const auth = new DynamoAuthStore(client, table);
const store = new WealthStore(client, table);
beforeAll(async () => {
  await database.send(
    new CreateTableCommand({
      TableName: table,
      BillingMode: "PAY_PER_REQUEST",
      KeySchema: [
        { AttributeName: "pk", KeyType: "HASH" },
        { AttributeName: "sk", KeyType: "RANGE" },
      ],
      AttributeDefinitions: [
        { AttributeName: "pk", AttributeType: "S" },
        { AttributeName: "sk", AttributeType: "S" },
      ],
    }),
  );
});
afterAll(async () => {
  await database.send(new DeleteTableCommand({ TableName: table }));
  database.destroy();
});
it("expires sessions on read, slides valid sessions and never revives logout", async () => {
  await auth.saveSession({ tokenHash: "token", userId: "user", expiresAt: 200, createdAt: "now" });
  expect(await auth.validateSession("token", 201, true)).toBeNull();
  await auth.saveSession({ tokenHash: "valid", userId: "user", expiresAt: 200, createdAt: "now" });
  const session = await auth.validateSession("valid", 100, true);
  expect(session?.expiresAt).toBe(100 + 45 * 86400);
  await auth.deleteSession("valid");
  expect(await auth.validateSession("valid", 101, true)).toBeNull();
});
it("consumes a bound OAuth attempt only once", async () => {
  await auth.saveAttempt({
    stateHash: "oauth",
    bindingHash: "browser",
    nonce: "nonce",
    verifier: "secret",
    expiresAt: 200,
  });
  expect(await auth.consumeAttempt("oauth", "wrong-browser", 100)).toBeNull();
  expect((await auth.consumeAttempt("oauth", "browser", 100))?.verifier).toBe("secret");
  expect(await auth.consumeAttempt("oauth", "browser", 100)).toBeNull();
});
it("authenticates access tokens per owner until they are revoked", async () => {
  let now = new Date("2026-12-01T10:00:00Z");
  const accessStore = new DynamoAccessTokenStore(client, table);
  const tokens = new AccessTokenService(accessStore, () => now);
  const reader = await tokens.create("token-owner", { name: "Reader", scope: "read" });
  now = new Date("2026-12-01T10:05:00Z");
  const writer = await tokens.create("token-owner", { name: "Writer", scope: "write" });
  expect(await tokens.list("someone-else")).toEqual([]);
  expect(await tokens.authenticate(writer.token)).toEqual({
    userId: "token-owner",
    scope: "write",
  });
  expect(await tokens.authenticate(`wealth_${"x".repeat(43)}`)).toBeNull();
  expect(await tokens.list("token-owner")).toEqual([
    {
      id: reader.id,
      name: "Reader",
      scope: "read",
      createdAt: "2026-12-01T10:00:00.000Z",
      lastUsedAt: null,
    },
    {
      id: writer.id,
      name: "Writer",
      scope: "write",
      createdAt: "2026-12-01T10:05:00.000Z",
      lastUsedAt: "2026-12-01T10:05:00.000Z",
    },
  ]);
  await expect(tokens.revoke("someone-else", writer.id)).rejects.toThrow("not found");
  await tokens.revoke("token-owner", writer.id);
  expect(await tokens.authenticate(writer.token)).toBeNull();
  // Recording use of a revoked token must not bring its grant back.
  expect(await accessStore.list("token-owner")).toHaveLength(1);
  await expect(accessStore.touch("0".repeat(64), now.toISOString())).rejects.toThrow(
    "conditional request failed",
  );
  expect(await accessStore.grant("0".repeat(64))).toBeNull();
  expect(await tokens.authenticate(reader.token)).toEqual({ userId: "token-owner", scope: "read" });
});
it("enforces user isolation, atomic monthly revisions and retry identity", async () => {
  const first: Snapshot = {
    month: month("2026-08"),
    version: 1,
    source: "historical",
    capturedAt: null,
    createdAt: "2026-09-28T12:00:00Z",
    updatedAt: "2026-09-28T12:00:00Z",
    balances: [],
    investments: [],
    cash: pence(10000),
    investmentTotal: pence(0),
    pensions: pence(0),
    total: pence(10000),
    notes: "",
    periodIncome: null,
    cashPensionContributions: null,
  };
  await store.saveSnapshot("user", first, 0, "op1", "digest1");
  expect(await store.snapshots.get("other", "2026-08")).toBeNull();
  const second = { ...first, version: 2, cash: pence(20000), total: pence(20000) };
  const outcomes = await Promise.allSettled([
    store.saveSnapshot("user", second, 1, "op2", "digest2"),
    store.saveSnapshot("user", second, 1, "op3", "digest3"),
  ]);
  expect(outcomes.filter((result) => result.status === "fulfilled")).toHaveLength(1);
  expect(await store.snapshots.list("user")).toHaveLength(1);
  expect(await store.revisions.list("user/2026-08")).toHaveLength(2);
  expect((await store.saveSnapshot("user", first, 0, "op1", "digest1")).version).toBe(1);
  expect((await store.snapshots.get("user", "2026-08"))?.version).toBe(2);
  await expect(store.receipt("user", "op1", "different")).rejects.toThrow("different inputs");
});

it("blocks valuation failures, replays committed saves and keeps provider values frozen in corrections", async () => {
  const { SnapshotService } = await import("../application/snapshot-service");
  const { LocalCredentialCipher } = await import("../auth/encryption");
  const owner = "snapshot-service-test",
    accountId = randomUUID();
  const cipher = new LocalCredentialCipher(Buffer.alloc(32, 2).toString("base64"));
  const provider: import("../integrations/trading212").InvestmentProvider = {
    value: async () => ({
      providerId: "212",
      total: pence(50000),
      cash: pence(10000),
      positions: [],
      fetchedAt: "2026-09-28T12:00:00Z",
    }),
    transactions: async () => ({ events: [], nextPage: null }),
    dividends: async () => ({ events: [], nextPage: null }),
  };
  const service = new SnapshotService(
    store,
    provider,
    cipher,
    () => new Date("2026-09-28T12:00:00Z"),
  );
  await store.accounts.save(
    owner,
    accountId,
    { id: accountId, name: "Cash", kind: "cash", archived: false, version: 1 },
    0,
  );
  const { ConnectionService } = await import("../application/connection-service");
  await new ConnectionService(store, provider, cipher).connect(owner, {
    name: "Invest",
    accountType: "invest",
    apiKey: "test",
    apiSecret: "test",
  });
  const input = {
    month: month("2026-09"),
    expectedVersion: 0,
    operationId: randomUUID(),
    replaceConfirmed: false,
    notes: "",
    balances: [{ accountId, balance: pence(-10000) }],
    periodIncome: pence(300000),
    cashPensionContributions: pence(0),
  };
  const value = provider.value;
  provider.value = async () => {
    throw new Error("Provider unavailable");
  };
  await expect(service.record(owner, input)).rejects.toThrow("Provider unavailable");
  expect(await store.snapshots.list(owner)).toHaveLength(0);
  provider.value = value;
  const saved = await service.record(owner, input);
  expect(saved.total).toBe(40000);
  provider.value = async () => {
    throw new Error("Never fetch on replay or correction");
  };
  expect(await service.record(owner, input)).toEqual(saved);
  await expect(
    service.correct(owner, { ...input, expectedVersion: 1, operationId: randomUUID() }),
  ).rejects.toThrow("Confirm replacing");
  const corrected = await service.correct(owner, {
    ...input,
    operationId: randomUUID(),
    expectedVersion: 1,
    replaceConfirmed: true,
    balances: [{ accountId, balance: pence(20000) }],
  });
  expect(corrected.total).toBe(70000);
  expect(corrected.investments).toEqual(saved.investments);
  expect(corrected.capturedAt).toBe(saved.capturedAt);
  expect(await store.revisions.list(`${owner}/2026-09`)).toHaveLength(2);
});

it("makes recorded balances the accounts' working balances and keeps the fetched valuation", async () => {
  const { SnapshotService } = await import("../application/snapshot-service");
  const { ConnectionService } = await import("../application/connection-service");
  const { LocalCredentialCipher } = await import("../auth/encryption");
  const owner = "recorded-balances-test",
    typed = randomUUID(),
    archived = randomUUID();
  const cipher = new LocalCredentialCipher(Buffer.alloc(32, 3).toString("base64"));
  const valuation = { total: pence(50000), fetchedAt: "2026-09-01T12:00:00Z" };
  const provider: import("../integrations/trading212").InvestmentProvider = {
    value: async () => ({
      providerId: "recorded-212",
      cash: pence(1000),
      positions: [
        { ticker: "ABC", name: "Example", quantity: 1, value: pence(valuation.total - 1000) },
      ],
      ...valuation,
    }),
    transactions: async () => ({ events: [], nextPage: null }),
    dividends: async () => ({ events: [], nextPage: null }),
  };
  await store.accounts.save(
    owner,
    typed,
    {
      id: typed,
      name: "Pot",
      kind: "cash",
      archived: false,
      workingBalance: pence(900),
      version: 1,
    },
    0,
  );
  await store.accounts.save(
    owner,
    archived,
    {
      id: archived,
      name: "Old",
      kind: "cash",
      archived: true,
      workingBalance: pence(7),
      version: 1,
    },
    0,
  );
  await new ConnectionService(store, provider, cipher).connect(owner, {
    name: "Invest",
    accountType: "invest",
    apiKey: "test",
    apiSecret: "test",
  });
  Object.assign(valuation, { total: pence(42000), fetchedAt: "2026-09-28T12:00:00Z" });
  const service = new SnapshotService(
    store,
    provider,
    cipher,
    () => new Date("2026-09-28T12:00:00Z"),
  );
  const input = {
    month: month("2026-09"),
    expectedVersion: 0,
    operationId: randomUUID(),
    replaceConfirmed: false,
    notes: "",
    balances: [{ accountId: typed, balance: pence(2500) }],
    periodIncome: null,
    cashPensionContributions: null,
  };
  const saved = await service.record(owner, input);
  const account = (await store.accounts.get(owner, typed))!;
  expect(account).toMatchObject({ version: 2, updatedAt: saved.updatedAt });
  expect(account.data).toMatchObject({ workingBalance: 2500, version: 2, name: "Pot" });
  expect((await store.accounts.get(owner, archived))!).toMatchObject({
    version: 1,
    data: { workingBalance: 7 },
  });
  const connection = (await store.connections.get(owner, "recorded-212"))!;
  expect(connection.data.valuation).toMatchObject({
    name: "Invest",
    total: 42000,
    cash: 1000,
    fetchedAt: "2026-09-28T12:00:00Z",
    positions: [{ ticker: "ABC", value: 41000 }],
  });
  expect(connection.data.encryptedCredentials).toBeTruthy();
  // A retry of the same save returns the stored snapshot and writes nothing again.
  await service.record(owner, input);
  expect((await store.accounts.get(owner, typed))!.version).toBe(2);
  expect((await store.connections.get(owner, "recorded-212"))!.version).toBe(connection.version);
});

it("resumes provider history after rate limiting without losing its completed pages", async () => {
  const { ConnectionService } = await import("../application/connection-service");
  const { LocalCredentialCipher } = await import("../auth/encryption");
  const { Trading212Error } = await import("../integrations/trading212");
  let now = new Date("2026-09-28T12:00:00Z");
  let attempts = 0;
  const paths: (string | undefined)[] = [];
  const provider: import("../integrations/trading212").InvestmentProvider = {
    value: async () => ({
      providerId: "history",
      total: pence(100),
      cash: pence(100),
      positions: [],
      fetchedAt: now.toISOString(),
    }),
    transactions: async (_credentials, path) => {
      paths.push(path);
      if (++attempts === 2) throw new Trading212Error("Rate limited", 60);
      return {
        events: [
          {
            reference: attempts === 1 ? "a" : "b",
            source: "transaction",
            type: "DEPOSIT",
            amount: pence(100),
            occurredAt: now.toISOString(),
          },
        ],
        nextPage: attempts === 1 ? "/api/v0/equity/history/transactions?cursor=next" : null,
      };
    },
    dividends: async () => ({ events: [], nextPage: null }),
  };
  const service = new ConnectionService(
    store,
    provider,
    new LocalCredentialCipher(Buffer.alloc(32, 3).toString("base64")),
    () => now,
  );
  await service.connect("history-user", {
    name: "History",
    accountType: "invest",
    apiKey: "test",
    apiSecret: "test",
  });
  expect((await service.advanceHistory("history-user", "history")).history.transactionsDone).toBe(
    false,
  );
  await service.advanceHistory("history-user", "history");
  expect(paths).toHaveLength(1);
  now = new Date(now.getTime() + 11000);
  const limited = await service.advanceHistory("history-user", "history");
  expect(limited.history.error).toBe("Rate limited");
  now = new Date(now.getTime() + 61000);
  const finished = await service.advanceHistory("history-user", "history");
  expect(finished.history.completedAt).not.toBeNull();
  expect(paths).toEqual([
    undefined,
    "/api/v0/equity/history/transactions?cursor=next",
    "/api/v0/equity/history/transactions?cursor=next",
  ]);
  expect(await store.events.list("history-user/history")).toHaveLength(2);
});

it("autosaves user-scoped working balances and preferences without creating snapshots, rejecting stale edits", async () => {
  const { WealthService } = await import("../application/wealth-service");
  const service = new WealthService(store);
  const input = {
    id: randomUUID(),
    name: "Debt",
    kind: "cash" as const,
    archived: false,
    workingBalance: pence(-12345),
    expectedVersion: 0,
  };
  const first = await service.saveAccount("tables-user", input);
  expect(first.workingBalance).toBe(-12345);
  const edited = await service.saveAccount("tables-user", {
    ...input,
    name: "Renamed",
    workingBalance: undefined,
    expectedVersion: 1,
  });
  expect(edited.workingBalance).toBe(-12345);
  await expect(
    service.saveAccount("tables-user", { ...input, expectedVersion: 1 }),
  ).rejects.toThrow("changed");
  const prefs = {
    columnOrder: ["balance", "name"],
    rowOrder: [input.id],
    grouping: ["kind"],
    sorting: [],
  };
  await service.savePreferences("tables-user", "accounts", prefs, 0);
  expect((await service.bootstrap("tables-user")).preferences[0]?.preferences).toEqual(prefs);
  expect((await service.bootstrap("other-tables-user")).preferences).toEqual([]);
  expect(await store.snapshots.list("tables-user")).toEqual([]);
  await expect(service.savePreferences("tables-user", "accounts", prefs, 0)).rejects.toThrow(
    "changed",
  );
});

it("autosaves historical and individual balance corrections atomically while freezing provider valuations", async () => {
  const { SnapshotService } = await import("../application/snapshot-service");
  const { LocalCredentialCipher } = await import("../auth/encryption");
  const provider: import("../integrations/trading212").InvestmentProvider = {
    value: async () => {
      throw new Error("Corrections must not fetch");
    },
    transactions: async () => ({ events: [], nextPage: null }),
    dividends: async () => ({ events: [], nextPage: null }),
  };
  const service = new SnapshotService(
    store,
    provider,
    new LocalCredentialCipher(Buffer.alloc(32, 4).toString("base64")),
  );
  const original = (await store.snapshots.get("user", "2026-08"))!.data;
  const imported = { ...original, month: month("2026-09"), version: 1 };
  await store.saveSnapshot("inline", imported, 0, randomUUID(), "import");
  const input = {
    month: imported.month,
    expectedVersion: 1,
    operationId: randomUUID(),
    change: { field: "cash" as const, value: pence(-3000) },
  };
  const updated = await service.inlineCorrect("inline", input);
  expect(updated.total).toBe(-3000);
  expect(await service.inlineCorrect("inline", input)).toEqual(updated);
  expect(await store.revisions.list("inline/2026-09")).toHaveLength(2);
  await expect(
    service.inlineCorrect("inline", { ...input, operationId: randomUUID() }),
  ).rejects.toThrow("changed");
  await expect(service.inlineCorrect("another-user", input)).rejects.toThrow("changed");
  const recorded = (await store.snapshots.get("snapshot-service-test", "2026-09"))!.data;
  const base = {
    month: recorded.month,
    expectedVersion: recorded.version,
    operationId: randomUUID(),
  };
  await expect(
    service.inlineCorrect("snapshot-service-test", {
      ...base,
      change: { field: "investmentTotal", value: pence(1) },
    }),
  ).rejects.toThrow("read-only");
  const corrected = await service.inlineCorrect("snapshot-service-test", {
    ...base,
    change: { field: "balance", accountId: recorded.balances[0]!.accountId, value: pence(700) },
  });
  expect(corrected.investments).toEqual(recorded.investments);
  expect(corrected.capturedAt).toBe(recorded.capturedAt);
  expect(corrected.total).toBe(50700);
});

it("persists optional canonical budget categories through versioned saves", async () => {
  const { WealthService } = await import("../application/wealth-service");
  const { budgetInput } = await import("../application/schemas");
  const service = new WealthService(store);
  const base = {
    id: randomUUID(),
    name: "Food",
    amount: 10000,
    frequency: "monthly",
    destinationId: null,
  };
  const input = budgetInput.parse({
    expectedVersion: 0,
    plan: {
      salary: 300000,
      payFrequency: "monthly",
      sideIncome: 0,
      expenses: [
        { ...base, category: " Living " },
        { ...base, id: randomUUID() },
      ],
      savingsAllocations: [{ ...base, id: randomUUID(), category: "living" }],
      emergencyMonths: null,
      targetCashShare: null,
      aggressiveness: 1,
      cashDestinationId: null,
      investmentDestinationId: null,
      cashGoal: null,
      endOfYearGoal: null,
      depositGoal: null,
      depositInvestmentFraction: null,
      depositSavingsFraction: null,
      jobStartMonth: null,
    },
  });
  await service.saveBudget("categories-user", input.plan, 0);
  const saved = (await service.bootstrap("categories-user")).budget!;
  expect(saved.plan.expenses[0]?.category).toBe("Living");
  expect(saved.plan.expenses[1]?.category).toBeNull();
  expect(saved.plan.savingsAllocations[0]?.category).toBe("Living");
  expect((await service.bootstrap("other-categories-user")).budget).toBeNull();
  await expect(service.saveBudget("categories-user", input.plan, 0)).rejects.toThrow("changed");
});

it("persists theme per user and rejects stale preference writes", async () => {
  const { WealthService } = await import("../application/wealth-service");
  const service = new WealthService(store);
  expect(await service.appearance("theme-user")).toEqual({ mode: "dark", version: 0 });
  expect(await service.saveAppearance("theme-user", "light", 0)).toEqual({
    mode: "light",
    version: 1,
  });
  const reloaded = new WealthService(new WealthStore(client, table));
  expect(await reloaded.appearance("theme-user")).toEqual({ mode: "light", version: 1 });
  expect(await reloaded.appearance("other-theme-user")).toEqual({ mode: "dark", version: 0 });
  await expect(service.saveAppearance("theme-user", "dark", 0)).rejects.toThrow(
    "changed in another tab",
  );
  expect(await reloaded.appearance("theme-user")).toEqual({ mode: "light", version: 1 });
  expect(await service.saveAppearance("theme-user", "dark", 1)).toEqual({
    mode: "dark",
    version: 2,
  });
});

it("persists overview asset selection per user with the latest write winning", async () => {
  const { WealthService } = await import("../application/wealth-service");
  const service = new WealthService(store);
  expect((await service.bootstrap("overview-user")).overview).toBeNull();
  await service.saveOverview("overview-user", { netWorthAssets: ["cash"] });
  await service.saveOverview("overview-user", { netWorthAssets: ["cash", "pensions"] });
  const reloaded = new WealthService(new WealthStore(client, table));
  expect((await reloaded.bootstrap("overview-user")).overview).toEqual({
    netWorthAssets: ["cash", "pensions"],
  });
  // A choice left out of a save keeps what was stored.
  await service.saveOverview("overview-user", {
    netWorthAssets: ["cash"],
    subtractCommitted: true,
  });
  expect(
    await service.saveOverview("overview-user", { netWorthAssets: ["cash", "pensions"] }),
  ).toEqual({ netWorthAssets: ["cash", "pensions"], subtractCommitted: true });
  expect((await reloaded.bootstrap("other-overview-user")).overview).toBeNull();
});

it("persists chosen investment types per user and rejects stale writes", async () => {
  const { WealthService } = await import("../application/wealth-service");
  const service = new WealthService(store);
  expect((await service.bootstrap("types-user")).investmentTypes).toEqual({
    types: {},
    version: 0,
  });
  await service.saveInvestmentTypes("types-user", { VWRP: "shares", "account:a": "crypto" }, 0);
  const reloaded = new WealthService(new WealthStore(client, table));
  expect((await reloaded.bootstrap("types-user")).investmentTypes).toEqual({
    types: { VWRP: "shares", "account:a": "crypto" },
    version: 1,
  });
  await expect(service.saveInvestmentTypes("types-user", {}, 0)).rejects.toThrow("changed");
  expect(await service.saveInvestmentTypes("types-user", { VWRP: "bonds" }, 1)).toEqual({
    types: { VWRP: "bonds" },
    version: 2,
  });
  expect((await reloaded.bootstrap("other-types-user")).investmentTypes.version).toBe(0);
});

it("records all manual asset types, preserves old classifications and recomputes investment corrections", async () => {
  const { WealthService } = await import("../application/wealth-service");
  const { SnapshotService } = await import("../application/snapshot-service");
  const { ConnectionService } = await import("../application/connection-service");
  const { LocalCredentialCipher } = await import("../auth/encryption");
  const wealth = new WealthService(store);
  const owner = "manual-types";
  const cipher = new LocalCredentialCipher(Buffer.alloc(32, 4).toString("base64"));
  const provider: import("../integrations/trading212").InvestmentProvider = {
    value: async () => ({
      providerId: "auto",
      total: pence(50000),
      cash: pence(10000),
      positions: [],
      fetchedAt: "2026-09-28T12:00:00Z",
    }),
    transactions: async () => ({ events: [], nextPage: null }),
    dividends: async () => ({ events: [], nextPage: null }),
  };
  await new ConnectionService(store, provider, cipher).connect(owner, {
    name: "Automated",
    accountType: "invest",
    apiKey: "test",
    apiSecret: "test",
  });
  const definitions = [
    ["cash", 100000],
    ["debt", -20000],
    ["investment", 300000],
    ["pension", 400000],
  ] as const;
  const accounts = await Promise.all(
    definitions.map(([kind, value]) =>
      wealth.saveAccount(owner, {
        id: randomUUID(),
        name: kind,
        kind,
        archived: false,
        workingBalance: pence(value),
        expectedVersion: 0,
      }),
    ),
  );
  const snapshots = new SnapshotService(
    store,
    provider,
    cipher,
    () => new Date("2026-09-28T12:00:00Z"),
  );
  const input = {
    month: month("2026-09"),
    expectedVersion: 0,
    operationId: randomUUID(),
    replaceConfirmed: false,
    notes: "",
    periodIncome: pence(300000),
    cashPensionContributions: pence(0),
    balances: accounts.map((account) => ({
      accountId: account.id,
      balance: account.workingBalance!,
    })),
  };
  const recorded = await snapshots.record(owner, input);
  expect(recorded).toMatchObject({
    cash: 80000,
    investmentTotal: 350000,
    pensions: 400000,
    total: 830000,
  });
  const cash = accounts[0]!;
  // Recording saved each typed account once more.
  const debt = await wealth.saveAccount(owner, { ...cash, kind: "debt", expectedVersion: 2 });
  expect(debt.workingBalance).toBe(100000);
  expect(
    (await store.snapshots.get(owner, input.month))?.data.balances.find(
      (row) => row.accountId === cash.id,
    )?.kind,
  ).toBe("cash");
  await expect(
    wealth.saveAccount(owner, { ...debt, kind: "investment", expectedVersion: 3 }),
  ).rejects.toThrow("Only Cash and Debt");
  expect(
    (await wealth.saveAccount(owner, { ...debt, kind: "cash", expectedVersion: 3 })).kind,
  ).toBe("cash");
  provider.value = async () => {
    throw new Error("Do not refetch during corrections");
  };
  const corrected = await snapshots.inlineCorrect(owner, {
    month: input.month,
    expectedVersion: 1,
    operationId: randomUUID(),
    change: { field: "balance", accountId: accounts[2]!.id, value: pence(350000) },
  });
  expect(corrected).toMatchObject({
    cash: 80000,
    investmentTotal: 400000,
    pensions: 400000,
    total: 880000,
  });
  expect(corrected.investments).toEqual(recorded.investments);
  const fullCorrection = await snapshots.correct(owner, {
    ...input,
    operationId: randomUUID(),
    expectedVersion: 2,
    replaceConfirmed: true,
  });
  expect(fullCorrection).toMatchObject({ investmentTotal: 350000, total: 830000 });
  expect(fullCorrection.investments).toEqual(recorded.investments);
  expect(await wealth.revisions(owner, input.month)).toHaveLength(3);
  const budget: import("@wealth/domain").BudgetPlan = {
    salary: pence(300000),
    payFrequency: "monthly",
    sideIncome: pence(0),
    expenses: [
      {
        id: randomUUID(),
        name: "Card repayment",
        amount: pence(10000),
        frequency: "monthly",
        destinationId: accounts[1]!.id,
      },
    ],
    savingsAllocations: [],
    emergencyMonths: null,
    targetCashShare: null,
    aggressiveness: 1,
    cashDestinationId: null,
    investmentDestinationId: accounts[2]!.id,
    cashGoal: null,
    endOfYearGoal: null,
    depositGoal: null,
    depositInvestmentFraction: null,
    depositSavingsFraction: null,
    jobStartMonth: null,
  };
  expect((await wealth.saveBudget(owner, budget, 0)).data.investmentDestinationId).toBe(
    accounts[2]!.id,
  );
});

it("reconciles enriched history through bootstrap and preserves revisions when assumed income is corrected", async () => {
  const { prepareHistoricalSavings } = await import("../application/historical-savings");
  const { WealthService } = await import("../application/wealth-service");
  const { SnapshotService } = await import("../application/snapshot-service");
  const { LocalCredentialCipher } = await import("../auth/encryption");
  const owner = "enriched-history-user";
  const now = new Date("2026-09-28T12:00:00Z");
  const originals: Snapshot[] = ["2026-07", "2026-09"].map((value, index) => ({
    month: month(value),
    version: 1,
    source: "historical",
    capturedAt: null,
    createdAt: now.toISOString(),
    updatedAt: now.toISOString(),
    balances: [],
    investments: [],
    cash: pence(100000 + index * 10000),
    investmentTotal: pence(100000),
    pensions: pence(200000),
    total: pence(400000 + index * 10000),
    notes: "Imported",
    periodIncome: null,
    cashPensionContributions: null,
  }));
  for (const snapshot of originals)
    await store.saveSnapshot(owner, snapshot, 0, randomUUID(), snapshot.month);
  const enhanced = prepareHistoricalSavings(
    originals,
    { connectionIds: ["broker"], cashCoverageId: "same-cash", monthlyIncome: pence(300000) },
    now,
  );
  for (const snapshot of enhanced)
    await store.saveSnapshot(owner, snapshot, 1, randomUUID(), snapshot.month);
  const connection: import("@wealth/domain").Connection = {
    id: "broker",
    name: "Broker",
    accountType: "isa",
    version: 1,
    encryptedCredentials: null,
    disconnected: false,
    valuation: {
      connectionId: "broker",
      name: "Broker",
      accountType: "isa",
      total: pence(100000),
      cash: pence(0),
      fetchedAt: now.toISOString(),
      positions: [],
    },
    history: {
      transactionsNext: null,
      dividendsNext: null,
      transactionsDone: true,
      dividendsDone: true,
      startedAt: now.toISOString(),
      completedAt: now.toISOString(),
      retryAt: null,
      error: null,
    },
  };
  await store.connections.save(owner, "broker", connection, 0);
  await store.events.save(
    `${owner}/broker`,
    "deposit",
    {
      reference: "deposit",
      source: "transaction",
      type: "DEPOSIT",
      amount: pence(20000),
      occurredAt: "2026-08-01T12:00:00Z",
    },
    0,
  );
  const wealth = new WealthService(store);
  const before = await wealth.bootstrap(owner);
  expect(before.metrics[1]?.result).toMatchObject({
    status: "complete",
    saved: 30000,
    income: 600000,
    spending: 570000,
  });
  expect(before.projections?.eligibleIntervals).toBe(1);
  const provider: import("../integrations/trading212").InvestmentProvider = {
    value: async () => {
      throw new Error("Do not fetch a historical valuation");
    },
    transactions: async () => ({ events: [], nextPage: null }),
    dividends: async () => ({ events: [], nextPage: null }),
  };
  const snapshots = new SnapshotService(
    store,
    provider,
    new LocalCredentialCipher(Buffer.alloc(32, 7).toString("base64")),
    () => now,
  );
  const input = {
    month: month("2026-09"),
    expectedVersion: 2,
    operationId: randomUUID(),
    change: { field: "periodIncome" as const, value: pence(610000) },
  };
  const saved = await snapshots.inlineCorrect(owner, input);
  expect(saved.historicalSavings?.assumedMonthlyIncome).toBeNull();
  expect(saved.total).toBe(410000);
  expect((await wealth.bootstrap(owner)).metrics[1]?.result).toMatchObject({
    status: "complete",
    income: 610000,
  });
  expect(await snapshots.inlineCorrect(owner, input)).toEqual(saved);
  expect(
    (await store.revisions.get(`${owner}/2026-09`, "0000000002"))?.data.historicalSavings
      ?.assumedMonthlyIncome,
  ).toBe(300000);
  await expect(
    snapshots.inlineCorrect(owner, { ...input, operationId: randomUUID() }),
  ).rejects.toThrow("changed");
  await store.connections.save(
    owner,
    "broker",
    { ...connection, version: 2, history: { ...connection.history, completedAt: null } },
    1,
  );
  expect((await wealth.bootstrap(owner)).metrics[1]?.result.status).toBe("unavailable");
});

async function monzoFixture(owner = randomUUID()) {
  const { MonzoService } = await import("../application/monzo-service");
  const { LocalCredentialCipher } = await import("../auth/encryption");
  const { vi } = await import("vitest");
  let time = new Date("2026-09-28T12:00:00Z");
  const cipher = new LocalCredentialCipher(Buffer.alloc(32, 3).toString("base64"));
  const provider = {
    authorizeUrl: (_client: string, _redirect: string, state: string) =>
      `https://auth.monzo.com/?state=${state}`,
    exchange: vi.fn(async () => ({
      accessToken: "access",
      refreshToken: "refresh",
      expiresAt: "2026-09-28T18:00:00Z",
      userId: "monzo-user",
    })),
    refresh: vi.fn(async () => ({
      accessToken: "rotated-access",
      refreshToken: "rotated-refresh",
      expiresAt: "2026-09-29T00:00:00Z",
      userId: "monzo-user",
    })),
    value: vi.fn(async () => ({
      balances: [
        {
          id: "acc",
          parentAccountId: "acc",
          name: "Personal",
          type: "account" as const,
          balance: pence(69334),
        },
        {
          id: "pot",
          parentAccountId: "acc",
          name: "Savings",
          type: "pot" as const,
          balance: pence(20000),
        },
      ],
      fetchedAt: time.toISOString(),
    })),
    revoke: vi.fn(async () => {}),
  };
  const service = new MonzoService(store, provider, cipher, "https://wealth.example", () => time);
  const start = await service.start(owner, "session", {
    clientId: "client",
    clientSecret: "secret",
  });
  const state = new URL(start.url).searchParams.get("state")!;
  return {
    owner,
    cipher,
    provider,
    service,
    state,
    setTime: (value: string) => {
      time = new Date(value);
    },
  };
}
it("binds Monzo OAuth to user, session, expiry and one-use state; encrypts secrets", async () => {
  const f = await monzoFixture();
  await expect(f.service.complete("other-user", "session", f.state, "code")).rejects.toThrow(
    "expired",
  );
  await expect(f.service.complete(f.owner, "other-session", f.state, "code")).rejects.toThrow(
    "expired",
  );
  expect(f.provider.exchange).not.toHaveBeenCalled();
  const id = await f.service.complete(f.owner, "session", f.state, "code");
  await expect(f.service.complete(f.owner, "session", f.state, "code")).rejects.toThrow("expired");
  const record = await store.banks.get(f.owner, id);
  expect(record?.data.encryptedCredentials).not.toContain("secret");
  expect(await store.banks.get("other-user", id)).toBeNull();
  const expired = await monzoFixture();
  expired.setTime("2026-09-28T12:11:00Z");
  await expect(
    expired.service.complete(expired.owner, "session", expired.state, "code"),
  ).rejects.toThrow("expired");
});
it("selects individual Monzo balances as new accounts without exposing secrets, then converts on disconnect", async () => {
  const f = await monzoFixture();
  const id = await f.service.complete(f.owner, "session", f.state, "code");
  const bank = await f.service.refresh(f.owner, id);
  expect(JSON.stringify(bank)).not.toMatch(
    /encryptedCredentials|accessToken|refreshToken|clientSecret/,
  );
  await f.service.select(f.owner, id, ["pot"], bank.version);
  let accounts = await store.accounts.list(f.owner);
  expect(accounts).toHaveLength(1);
  expect(accounts[0]?.data).toMatchObject({
    kind: "cash",
    workingBalance: 20000,
    automation: { provider: "monzo", externalId: "pot" },
  });
  const selected = (await store.banks.get(f.owner, id))!;
  await expect(f.service.select(f.owner, id, ["acc"], bank.version)).rejects.toThrow(
    "changed in another tab",
  );
  expect(await store.accounts.list(f.owner)).toHaveLength(1);
  await f.service.disconnect(f.owner, id, selected.version);
  accounts = await store.accounts.list(f.owner);
  expect(accounts[0]?.id).toBe(accounts[0]?.data.id);
  expect(accounts[0]?.data.automation).toBeUndefined();
  expect(accounts[0]?.data.workingBalance).toBe(20000);
  expect((await store.banks.get(f.owner, id))?.data.encryptedCredentials).toBeNull();
  expect(f.provider.revoke).toHaveBeenCalledWith("access");
});
it("serializes Monzo refreshes across requests and persists rotated tokens", async () => {
  const f = await monzoFixture();
  const id = await f.service.complete(f.owner, "session", f.state, "code");
  f.setTime("2026-09-28T18:00:00Z");
  const results = await Promise.allSettled([
    f.service.refresh(f.owner, id),
    f.service.refresh(f.owner, id),
  ]);
  expect(results.filter((result) => result.status === "fulfilled")).toHaveLength(1);
  expect(f.provider.refresh).toHaveBeenCalledTimes(1);
  expect(f.provider.value).toHaveBeenCalledWith("rotated-access");
  await f.service.refresh(f.owner, id);
  expect(f.provider.refresh).toHaveBeenCalledTimes(1);
});
it("requires reconnection after an ambiguous one-use refresh failure instead of replaying it", async () => {
  const f = await monzoFixture();
  const id = await f.service.complete(f.owner, "session", f.state, "code");
  f.setTime("2026-09-28T18:00:00Z");
  f.provider.refresh.mockRejectedValue(new Error("network interrupted"));
  await expect(f.service.refresh(f.owner, id)).rejects.toThrow("network interrupted");
  expect((await store.banks.get(f.owner, id))?.data.status).toBe("reconnect");
  await expect(f.service.refresh(f.owner, id)).rejects.toThrow("Reconnect");
  expect(f.provider.refresh).toHaveBeenCalledTimes(1);
});
it("keeps a rate-limited Monzo's wait for the schedule and clears it on the next refresh", async () => {
  const f = await monzoFixture();
  const id = await f.service.complete(f.owner, "session", f.state, "code");
  await f.service.refresh(f.owner, id);
  const { MonzoError } = await import("../integrations/monzo");
  f.provider.value.mockRejectedValueOnce(new MonzoError("Rate limited", "rate-limit", 120));
  await expect(f.service.refresh(f.owner, id)).rejects.toThrow("Rate limited");
  expect((await store.banks.get(f.owner, id))?.data).toMatchObject({
    status: "ready",
    error: "Rate limited",
    retryAt: "2026-09-28T12:02:00.000Z",
  });
  f.provider.value.mockRejectedValueOnce(new MonzoError("Rate limited", "rate-limit"));
  await expect(f.service.refresh(f.owner, id)).rejects.toThrow("Rate limited");
  expect((await store.banks.get(f.owner, id))?.data.retryAt).toBe("2026-09-28T12:15:00.000Z");
  // Refresh by hand is not held back by the wait.
  await f.service.refresh(f.owner, id);
  expect((await store.banks.get(f.owner, id))?.data).toMatchObject({ error: null, retryAt: null });
});
it("unsyncs missing pots only after a successful complete refresh", async () => {
  const f = await monzoFixture();
  const id = await f.service.complete(f.owner, "session", f.state, "code");
  const bank = await f.service.refresh(f.owner, id);
  await f.service.select(f.owner, id, ["pot"], bank.version);
  f.provider.value.mockRejectedValueOnce(new Error("API unavailable"));
  await expect(f.service.refresh(f.owner, id)).rejects.toThrow("API unavailable");
  expect((await store.accounts.list(f.owner))[0]?.data.archived).toBe(false);
  f.provider.value.mockResolvedValue({ balances: [], fetchedAt: "2026-09-28T12:00:00Z" });
  await f.service.refresh(f.owner, id);
  const unsynced = (await store.accounts.list(f.owner))[0]!;
  expect(unsynced.data).toMatchObject({
    archived: false,
    automation: { unsynced: true },
    workingBalance: 20000,
  });
  await f.service.refresh(f.owner, id);
  expect((await store.accounts.list(f.owner))[0]).toEqual(unsynced);
});
it("records live Monzo cash, blocks failures, and prevents edits to recorded automated balances", async () => {
  const f = await monzoFixture();
  const id = await f.service.complete(f.owner, "session", f.state, "code");
  const bank = await f.service.refresh(f.owner, id);
  await f.service.select(f.owner, id, ["acc", "pot"], bank.version);
  const { SnapshotService } = await import("../application/snapshot-service");
  const provider: import("../integrations/trading212").InvestmentProvider = {
    value: async () => {
      throw new Error("Unused");
    },
    transactions: async () => ({ events: [], nextPage: null }),
    dividends: async () => ({ events: [], nextPage: null }),
  };
  const snapshots = new SnapshotService(
    store,
    provider,
    f.cipher,
    () => new Date("2026-09-28T12:00:00Z"),
    f.service,
  );
  const input = {
    month: month("2026-09"),
    expectedVersion: 0,
    operationId: randomUUID(),
    replaceConfirmed: false,
    notes: "",
    balances: [],
    periodIncome: pence(100000),
    cashPensionContributions: pence(0),
  };
  f.provider.value.mockRejectedValueOnce(new Error("Unavailable"));
  await expect(snapshots.record(f.owner, input)).rejects.toThrow("Unavailable");
  expect(await store.snapshots.list(f.owner)).toHaveLength(0);
  const saved = await snapshots.record(f.owner, input);
  expect(saved.cash).toBe(89334);
  expect(saved.total).toBe(89334);
  expect(saved.investmentTotal).toBe(0);
  expect(saved.balances.every((balance) => balance.automation?.provider === "monzo")).toBe(true);
  await expect(
    snapshots.inlineCorrect(f.owner, {
      month: input.month,
      expectedVersion: 1,
      operationId: randomUUID(),
      change: { field: "balance", accountId: saved.balances[0]!.accountId, value: pence(0) },
    }),
  ).rejects.toThrow("manual account");
  const corrected = await snapshots.correct(f.owner, {
    ...input,
    expectedVersion: 1,
    operationId: randomUUID(),
    replaceConfirmed: true,
    notes: "Correction",
  });
  expect(corrected.balances).toEqual(saved.balances);
  expect(corrected.total).toBe(saved.total);
});

it("preserves automated Flex as signed debt through selection, snapshots and disconnect", async () => {
  const f = await monzoFixture();
  const id = await f.service.complete(f.owner, "session", f.state, "code");
  const flex = {
    id: "flex",
    parentAccountId: "flex",
    name: "Monzo Flex",
    type: "account" as const,
    kind: "debt" as const,
    balance: pence(-12000),
  };
  f.provider.value.mockResolvedValue({ balances: [flex], fetchedAt: "2026-09-28T12:00:00Z" });
  const bank = await f.service.refresh(f.owner, id);
  await f.service.select(f.owner, id, ["flex"], bank.version);
  const accounts = (await store.accounts.list(f.owner)).map((record) => record.data);
  expect(accounts[0]).toMatchObject({ kind: "debt", workingBalance: -12000 });
  expect(await f.service.snapshotBalances(f.owner, accounts)).toEqual([
    expect.objectContaining({ kind: "debt", balance: -12000 }),
  ]);
  const current = (await store.banks.get(f.owner, id))!;
  await f.service.disconnect(f.owner, id, current.version);
  expect((await store.accounts.list(f.owner))[0]?.data).toMatchObject({
    kind: "debt",
    workingBalance: -12000,
  });
});

it("persists Trading 212 display choices without changing valuations and rejects stale or cross-user changes", async () => {
  const { ConnectionService } = await import("../application/connection-service");
  const { LocalCredentialCipher } = await import("../auth/encryption");
  const provider: import("../integrations/trading212").InvestmentProvider = {
    value: async () => ({
      providerId: "display",
      total: pence(12500),
      cash: pence(2500),
      positions: [{ ticker: "ABC", name: "Example", quantity: 2, value: pence(10000) }],
      fetchedAt: "2026-09-28T12:00:00Z",
    }),
    transactions: async () => ({ events: [], nextPage: null }),
    dividends: async () => ({ events: [], nextPage: null }),
  };
  const service = new ConnectionService(
    store,
    provider,
    new LocalCredentialCipher(Buffer.alloc(32, 9).toString("base64")),
  );
  const connected = await service.connect("display-user", {
    name: "Stocks ISA",
    accountType: "isa",
    apiKey: "test",
    apiSecret: "test",
    displayMode: "holdings",
  });
  expect(connected.displayMode).toBe("holdings");
  const updated = await service.setDisplayMode(
    "display-user",
    "display",
    "account",
    connected.version,
  );
  expect((await store.connections.get("display-user", "display"))?.data.displayMode).toBe(
    "account",
  );
  expect(updated.valuation).toEqual(connected.valuation);
  expect(updated.history).toEqual(connected.history);
  expect(updated).not.toHaveProperty("encryptedCredentials");
  await expect(
    service.setDisplayMode("display-user", "display", "holdings", connected.version),
  ).rejects.toThrow("changed in another tab");
  await expect(
    service.setDisplayMode("other-display-user", "display", "holdings", updated.version),
  ).rejects.toThrow("Connection not found");
  expect((await service.refreshValue("display-user", "display")).displayMode).toBe("account");
  expect(await store.snapshots.list("display-user")).toEqual([]);
  expect(await store.accounts.list("display-user")).toEqual([]);
  const latest = (await store.connections.get("display-user", "display"))!;
  await service.disconnect("display-user", "display", latest.version);
  await expect(
    service.setDisplayMode("display-user", "display", "holdings", latest.version + 1),
  ).rejects.toThrow("Connection not found");
});

it("persists reserve settings and essential expenses without changing allocation rules, validating account ownership and kinds", async () => {
  const { WealthService } = await import("../application/wealth-service");
  const service = new WealthService(store);
  const { budgetInput } = await import("../application/schemas");
  const reserveId = randomUUID();
  await service.saveAccount("reserve-user", {
    id: reserveId,
    name: "Reserve",
    kind: "cash",
    archived: false,
    workingBalance: pence(123400),
    expectedVersion: 0,
  });
  const input = budgetInput.parse({
    expectedVersion: 0,
    plan: {
      forecastAssumptions: {
        spendingLow: -10000,
        spendingUsual: 20000,
        spendingHigh: 50000,
        annualGrowth: 0.05,
        annualVolatility: 0.18,
      },
      emergencyAccountIds: [reserveId],
      salary: 300000,
      payFrequency: "monthly",
      sideIncome: 0,
      expenses: [
        {
          id: randomUUID(),
          name: "Rent",
          amount: 100000,
          frequency: "monthly",
          destinationId: null,
          essential: true,
        },
      ],
      savingsAllocations: [],
      emergencyMonths: 3,
      targetCashShare: 0.2,
      aggressiveness: 1,
      cashDestinationId: null,
      investmentDestinationId: null,
      cashGoal: null,
      endOfYearGoal: null,
      depositGoal: null,
      depositInvestmentFraction: null,
      depositSavingsFraction: null,
      jobStartMonth: null,
    },
  });
  await service.saveBudget("reserve-user", input.plan, 0);
  const saved = (await service.bootstrap("reserve-user")).budget!;
  expect(saved.plan.emergencyAccountIds).toEqual([reserveId]);
  expect(saved.plan.forecastAssumptions).toEqual(input.plan.forecastAssumptions);
  expect(
    budgetInput.safeParse({
      ...input,
      plan: {
        ...input.plan,
        forecastAssumptions: { ...input.plan.forecastAssumptions, spendingLow: 60000 },
      },
    }).success,
  ).toBe(false);
  expect(
    budgetInput.safeParse({
      ...input,
      plan: {
        ...input.plan,
        forecastAssumptions: { ...input.plan.forecastAssumptions, annualGrowth: -1 },
      },
    }).success,
  ).toBe(false);
  expect(saved.plan.expenses[0]?.essential).toBe(true);
  await expect(service.saveBudget("other-reserve-user", input.plan, 0)).rejects.toThrow(
    "active cash accounts",
  );
  await expect(service.saveBudget("reserve-user", input.plan, 0)).rejects.toThrow(
    "changed in another tab",
  );
  await service.saveAccount("reserve-user", {
    id: reserveId,
    name: "Reserve",
    kind: "debt",
    archived: false,
    expectedVersion: 1,
  });
  await expect(service.saveBudget("reserve-user", input.plan, 1)).rejects.toThrow(
    "active cash accounts",
  );
  await service.saveBudget("reserve-user", { ...input.plan, emergencyAccountIds: [] }, 1);
  expect((await service.bootstrap("reserve-user")).budget?.plan.emergencyAccountIds).toEqual([]);
});

it("replaces archived budget destinations with automated Monzo accounts one at a time", async () => {
  const { WealthService } = await import("../application/wealth-service");
  const { budgetInput } = await import("../application/schemas");
  const service = new WealthService(store);
  const owner = "budget-destination-repair";
  const [oldCash, oldBills, monzoCash, monzoDebt] = [
    randomUUID(),
    randomUUID(),
    randomUUID(),
    randomUUID(),
  ] as const;
  for (const id of [oldCash, oldBills])
    await service.saveAccount(owner, {
      id,
      name: "Manual account",
      kind: "cash",
      archived: false,
      expectedVersion: 0,
    });
  for (const [id, kind] of [
    [monzoCash, "cash"],
    [monzoDebt, "debt"],
  ] as const)
    await store.accounts.save(
      owner,
      id,
      {
        id,
        name: `Monzo ${kind}`,
        kind,
        archived: false,
        version: 1,
        automation: { provider: "monzo", connectionId: "monzo-bank", externalId: id },
      },
      0,
    );
  const initial = budgetInput.parse({
    expectedVersion: 0,
    plan: {
      salary: 300000,
      payFrequency: "monthly",
      sideIncome: 0,
      expenses: [
        {
          id: randomUUID(),
          name: "Groceries",
          amount: 20000,
          frequency: "monthly",
          destinationId: oldCash,
        },
        {
          id: randomUUID(),
          name: "Rent",
          amount: 100000,
          frequency: "monthly",
          destinationId: oldBills,
        },
      ],
      savingsAllocations: [
        {
          id: randomUUID(),
          name: "Holiday",
          amount: 20000,
          frequency: "monthly",
          destinationId: oldBills,
        },
      ],
      emergencyMonths: 3,
      targetCashShare: 0.2,
      aggressiveness: 1,
      cashDestinationId: oldCash,
      investmentDestinationId: oldBills,
      cashGoal: null,
      endOfYearGoal: null,
      depositGoal: null,
      depositInvestmentFraction: null,
      depositSavingsFraction: null,
      jobStartMonth: null,
    },
  }).plan;
  await service.saveBudget(owner, initial, 0);
  for (const id of [oldCash, oldBills])
    await service.saveAccount(owner, {
      id,
      name: "Manual account",
      kind: "cash",
      archived: true,
      expectedVersion: 1,
    });
  const first = {
    ...initial,
    expenses: initial.expenses.map((line, index) =>
      index === 0 ? { ...line, destinationId: monzoCash } : line,
    ),
  };
  await service.saveBudget(owner, first, 1);
  const second = {
    ...first,
    expenses: first.expenses.map((line) => ({ ...line, essential: true })),
  };
  await service.saveBudget(owner, second, 2);
  expect((await service.bootstrap(owner)).budget?.plan.expenses).toMatchObject([
    { destinationId: monzoCash, essential: true },
    { destinationId: oldBills, essential: true },
  ]);
  const repaired = {
    ...second,
    cashDestinationId: monzoCash,
    investmentDestinationId: monzoCash,
    expenses: second.expenses.map((line) => ({ ...line, destinationId: monzoDebt })),
    savingsAllocations: second.savingsAllocations.map((line) => ({
      ...line,
      destinationId: monzoCash,
    })),
  };
  await service.saveBudget(owner, repaired, 3);
  expect((await service.bootstrap(owner)).budget?.plan.cashDestinationId).toBe(monzoCash);
  await expect(service.saveBudget(owner, repaired, 3)).rejects.toThrow("changed in another tab");
  await expect(
    service.saveBudget(
      owner,
      { ...repaired, expenses: [{ ...repaired.expenses[0]!, destinationId: oldCash }] },
      4,
    ),
  ).rejects.toThrow("Groceries: choose an active");
  await expect(
    service.saveBudget(
      owner,
      {
        ...repaired,
        expenses: [{ ...repaired.expenses[0]!, id: randomUUID(), destinationId: oldBills }],
      },
      4,
    ),
  ).rejects.toThrow("active cash or debt");
  await expect(
    service.saveBudget(
      owner,
      { ...repaired, expenses: [{ ...repaired.expenses[0]!, destinationId: randomUUID() }] },
      4,
    ),
  ).rejects.toThrow("active cash or debt");
  await expect(service.saveBudget("other-budget-owner", repaired, 0)).rejects.toThrow(
    "active cash or debt",
  );
});

it("allows investment and pension savings targets while protecting expense kinds, ownership and archived destinations", async () => {
  const { WealthService } = await import("../application/wealth-service");
  const { budgetInput } = await import("../application/schemas");
  const service = new WealthService(store);
  const owner = "planned-saving-targets";
  const investment = randomUUID(),
    pension = randomUUID(),
    broker = randomUUID();
  for (const [id, kind] of [
    [investment, "investment"],
    [pension, "pension"],
  ] as const)
    await service.saveAccount(owner, { id, name: kind, kind, archived: false, expectedVersion: 0 });
  const now = "2026-09-01T00:00:00Z";
  const connection: import("@wealth/domain").Connection = {
    id: broker,
    name: "ISA",
    accountType: "isa",
    version: 1,
    encryptedCredentials: null,
    disconnected: false,
    valuation: {
      connectionId: broker,
      name: "ISA",
      accountType: "isa",
      total: pence(0),
      cash: pence(0),
      fetchedAt: now,
      positions: [],
    },
    history: {
      transactionsNext: null,
      dividendsNext: null,
      transactionsDone: true,
      dividendsDone: true,
      startedAt: now,
      completedAt: now,
      retryAt: null,
      error: null,
    },
  };
  await store.connections.save(owner, broker, connection, 0);
  const plan = budgetInput.parse({
    expectedVersion: 0,
    plan: {
      salary: 300000,
      payFrequency: "monthly",
      sideIncome: 0,
      expenses: [],
      savingsAllocations: [investment, pension, broker].map((id) => ({
        id: randomUUID(),
        name: "Savings",
        amount: 10000,
        frequency: "monthly",
        destinationId: id,
      })),
      emergencyMonths: 3,
      targetCashShare: 0.2,
      aggressiveness: 1,
      cashDestinationId: null,
      investmentDestinationId: null,
      cashGoal: null,
      endOfYearGoal: null,
      depositGoal: null,
      depositInvestmentFraction: null,
      depositSavingsFraction: null,
      jobStartMonth: null,
    },
  }).plan;
  await service.saveBudget(owner, plan, 0);
  const saved = await service.bootstrap(owner);
  expect(saved.budget?.plan.savingsAllocations.map((line) => line.destinationId)).toEqual([
    investment,
    pension,
    broker,
  ]);
  expect(saved.budgetSummary).toMatchObject({ investmentSavings: 20000, pensionSavings: 10000 });
  expect(saved.budgetSummary?.plannedSavingsRate).toBeCloseTo(290000 / 300000);
  for (const id of [investment, pension, broker]) {
    await expect(
      service.saveBudget(
        owner,
        {
          ...plan,
          expenses: [{ ...plan.savingsAllocations[0]!, id: randomUUID(), destinationId: id }],
        },
        1,
      ),
    ).rejects.toThrow("active cash or debt");
    await expect(
      service.saveBudget(
        "other-saving-user",
        { ...plan, savingsAllocations: [{ ...plan.savingsAllocations[0]!, destinationId: id }] },
        0,
      ),
    ).rejects.toThrow("active account");
  }
  for (const [id, kind] of [
    [investment, "investment"],
    [pension, "pension"],
  ] as const)
    await service.saveAccount(owner, { id, name: kind, kind, archived: true, expectedVersion: 1 });
  await store.connections.save(owner, broker, { ...connection, disconnected: true, version: 2 }, 1);
  // Existing references remain editable one at a time, but no new line can select them.
  await service.saveBudget(owner, { ...plan, salary: pence(310000) }, 1);
  const retired = await service.bootstrap(owner);
  expect(retired.budgetTargets).toEqual(
    expect.arrayContaining([
      { id: investment, kind: "investment" },
      { id: pension, kind: "pension" },
      { id: broker, kind: "investment" },
    ]),
  );
  expect(retired.budgetSummary).toMatchObject({ investmentSavings: 20000, pensionSavings: 10000 });
  for (const id of [investment, pension, broker])
    await expect(
      service.saveBudget(
        owner,
        {
          ...plan,
          savingsAllocations: [
            { ...plan.savingsAllocations[0]!, id: randomUUID(), destinationId: id },
          ],
        },
        2,
      ),
    ).rejects.toThrow("active account");
  await service.saveBudget(
    owner,
    {
      ...plan,
      savingsAllocations: plan.savingsAllocations.map((line) => ({ ...line, destinationId: null })),
    },
    2,
  );
});

async function enduteFixture(owner = randomUUID()) {
  const { EnduteService } = await import("../application/endute-service");
  const { LocalCredentialCipher } = await import("../auth/encryption");
  const { vi } = await import("vitest");
  const cipher = new LocalCredentialCipher(Buffer.alloc(32, 5).toString("base64"));
  const value: import("../integrations/endute").EnduteValuation = {
    balances: [
      {
        id: "bank",
        parentAccountId: "bank",
        name: "Savings",
        type: "account",
        kind: "cash",
        balance: pence(120000),
        fetchedAt: "2026-09-27T10:00:00Z",
      },
      {
        id: "card",
        parentAccountId: "card",
        name: "Credit card",
        type: "account",
        kind: "debt",
        balance: pence(-10000),
        fetchedAt: "2026-09-28T09:00:00Z",
      },
    ],
    accountIds: ["bank", "card"],
    warnings: [],
    fetchedAt: "2026-09-27T10:00:00Z",
  };
  const provider = { value: vi.fn(async () => structuredClone(value)) };
  const service = new EnduteService(
    store,
    provider,
    cipher,
    () => new Date("2026-09-28T12:00:00Z"),
  );
  const bank = await service.connect(owner, { apiKey: "private-endute-key", expectedVersion: 0 });
  return { owner, service, provider, cipher, value, bank };
}

it("encrypts and isolates Endute keys, rotates in place, and reconnects after disconnection", async () => {
  const f = await enduteFixture();
  expect(f.bank).not.toHaveProperty("encryptedCredentials");
  const stored = (await store.banks.get(f.owner, "endute"))!;
  expect(stored.data.encryptedCredentials).not.toContain("private-endute-key");
  expect(
    await f.cipher.decrypt(stored.data.encryptedCredentials!, `${f.owner}/endute/endute`),
  ).toContain("private-endute-key");
  await expect(f.service.refresh("another-user", "endute")).rejects.toThrow("not found");
  await f.service.select(f.owner, "endute", ["bank", "card"], f.bank.version);
  const original = await store.accounts.list(f.owner);
  const rotated = await f.service.connect(f.owner, {
    apiKey: "replacement-key",
    expectedVersion: 2,
  });
  expect((await store.accounts.list(f.owner)).map((record) => record.id).sort()).toEqual(
    original.map((record) => record.id).sort(),
  );
  await f.service.refresh(f.owner, "endute");
  expect(f.provider.value).toHaveBeenLastCalledWith("replacement-key");
  await expect(f.service.disconnect(f.owner, "endute", rotated.version)).rejects.toThrow("changed");
  const latest = (await store.banks.get(f.owner, "endute"))!;
  await f.service.disconnect(f.owner, "endute", latest.version);
  expect((await store.banks.get(f.owner, "endute"))?.data.encryptedCredentials).toBeNull();
  for (const record of await store.accounts.list(f.owner)) {
    expect(record.data.automation).toBeUndefined();
    expect(record.data.workingBalance).toBe(
      original.find((old) => old.id === record.id)!.data.workingBalance,
    );
  }
  expect((await f.service.connect(f.owner, { apiKey: "new-key", expectedVersion: 0 })).status).toBe(
    "ready",
  );
});

it("preserves Endute identity on deselection, rejects changed ownership and cross-provider requests", async () => {
  const f = await enduteFixture();
  await f.service.select(f.owner, "endute", ["bank"], f.bank.version);
  const account = (await store.accounts.list(f.owner))[0]!;
  await f.service.select(f.owner, "endute", [], 2);
  expect((await store.accounts.get(f.owner, account.id))?.data.archived).toBe(true);
  await f.service.select(f.owner, "endute", ["bank"], 3);
  expect((await store.accounts.get(f.owner, account.id))?.data.archived).toBe(false);
  f.provider.value.mockResolvedValueOnce({ ...f.value, accountIds: ["someone-else"] });
  await expect(
    f.service.connect(f.owner, { apiKey: "wrong-owner", expectedVersion: 4 }),
  ).rejects.toThrow("does not expose");
  const monzo = await monzoFixture(f.owner);
  await expect(monzo.service.refresh(f.owner, "endute")).rejects.toThrow("not found");
  const monzoId = await monzo.service.complete(f.owner, "session", monzo.state, "code");
  await expect(f.service.disconnect(f.owner, monzoId, 1)).rejects.toThrow("not found");
});

it("retains balances on incomplete Endute data and unsyncs only truly absent accounts", async () => {
  const f = await enduteFixture();
  await f.service.select(f.owner, "endute", ["bank"], 1);
  const original = (await store.accounts.list(f.owner))[0]!;
  f.provider.value.mockResolvedValueOnce({ ...f.value, balances: [] });
  await expect(f.service.refresh(f.owner, "endute")).rejects.toThrow("no supported GBP balance");
  expect((await store.accounts.get(f.owner, original.id))?.data).toEqual(original.data);
  f.provider.value.mockResolvedValueOnce({ ...f.value, balances: [], accountIds: [] });
  await f.service.refresh(f.owner, "endute");
  const unsynced = (await store.accounts.get(f.owner, original.id))!;
  expect(unsynced.data).toMatchObject({
    archived: false,
    automation: { unsynced: true },
    workingBalance: 120000,
  });
  // A later refresh has nothing new for it, so it is not saved again and keeps its timestamp.
  f.provider.value.mockResolvedValueOnce({ ...f.value, balances: [], accountIds: [] });
  await f.service.refresh(f.owner, "endute");
  expect(await store.accounts.get(f.owner, original.id)).toEqual(unsynced);
  const { WealthService } = await import("../application/wealth-service");
  await new WealthService(store).saveAccount(f.owner, {
    ...unsynced.data,
    workingBalance: pence(5000),
    expectedVersion: unsynced.version,
  });
  expect((await store.accounts.get(f.owner, original.id))?.data.workingBalance).toBe(5000);
  await f.service.refresh(f.owner, "endute");
  const resynced = (await store.accounts.get(f.owner, original.id))!.data;
  expect(resynced.automation?.unsynced).toBeUndefined();
  expect(resynced.workingBalance).toBe(120000);
});

it("keeps a renamed Endute account's name through refresh and reselection", async () => {
  const f = await enduteFixture();
  await f.service.select(f.owner, "endute", ["bank"], 1);
  const account = (await store.accounts.list(f.owner))[0]!;
  const { WealthService } = await import("../application/wealth-service");
  await new WealthService(store).renameAccount(f.owner, {
    id: account.id,
    name: "Joint account",
    expectedVersion: account.version,
  });
  await f.service.refresh(f.owner, "endute");
  await f.service.select(
    f.owner,
    "endute",
    [],
    (await store.banks.get(f.owner, "endute"))!.version,
  );
  await f.service.select(
    f.owner,
    "endute",
    ["bank"],
    (await store.banks.get(f.owner, "endute"))!.version,
  );
  expect((await store.accounts.get(f.owner, account.id))?.data).toMatchObject({
    name: "Joint account",
    archived: false,
    automation: { renamed: true },
  });
});

it("persists Endute throttling and prevents concurrent refresh or disconnect", async () => {
  const f = await enduteFixture();
  const { EnduteError } = await import("../integrations/endute");
  f.provider.value.mockRejectedValueOnce(new EnduteError("Rate limited", "throttled", 42));
  await expect(f.service.refresh(f.owner, "endute")).rejects.toThrow("Rate limited");
  expect((await store.banks.get(f.owner, "endute"))?.data.retryAt).toBe("2026-09-28T12:00:42.000Z");
  const calls = f.provider.value.mock.calls.length;
  await expect(f.service.refresh(f.owner, "endute")).rejects.toThrow("Wait until");
  expect(f.provider.value).toHaveBeenCalledTimes(calls);
  const stored = (await store.banks.get(f.owner, "endute"))!;
  await store.banks.save(
    f.owner,
    "endute",
    {
      ...stored.data,
      version: stored.version + 1,
      retryAt: null,
      leaseUntil: Date.parse("2026-09-28T12:05:00Z"),
    },
    stored.version,
  );
  await expect(f.service.refresh(f.owner, "endute")).rejects.toThrow("being refreshed");
  await expect(f.service.disconnect(f.owner, "endute", stored.version + 1)).rejects.toThrow("Wait");
});

it("polls Endute on the schedule without a lease, saving only what changed", async () => {
  const f = await enduteFixture();
  await f.service.select(f.owner, "endute", ["bank"], 1);
  const bank = (await store.banks.get(f.owner, "endute"))!;
  const account = (await store.accounts.list(f.owner))[0]!;
  // Nothing moved, so neither the connection nor its account is saved again.
  expect((await f.service.poll(f.owner, "endute"))?.version).toBe(bank.version);
  expect(await store.banks.get(f.owner, "endute")).toEqual(bank);
  expect(await store.accounts.get(f.owner, account.id)).toEqual(account);
  const moved = {
    ...f.value,
    balances: [
      { ...f.value.balances[0]!, balance: pence(125000), fetchedAt: "2026-09-28T11:00:00Z" },
      f.value.balances[1]!,
    ],
  };
  f.provider.value.mockResolvedValue(moved);
  await f.service.poll(f.owner, "endute");
  const saved = (await store.banks.get(f.owner, "endute"))!;
  expect(saved.version).toBe(bank.version + 1);
  expect(saved.data).toMatchObject({ leaseUntil: 0, status: "ready", error: null });
  expect(saved.data.valuation?.balances[0]).toMatchObject({
    balance: 125000,
    fetchedAt: "2026-09-28T11:00:00Z",
  });
  expect((await store.accounts.get(f.owner, account.id))?.data.workingBalance).toBe(125000);
  // A change made while Endute was being read wins, and the read is dropped.
  f.provider.value.mockImplementationOnce(async () => {
    await store.banks.save(
      f.owner,
      "endute",
      { ...saved.data, version: saved.version + 1 },
      saved.version,
    );
    return { ...moved, balances: [{ ...moved.balances[0]!, balance: pence(1) }] };
  });
  expect(await f.service.poll(f.owner, "endute")).toBeNull();
  expect((await store.accounts.get(f.owner, account.id))?.data.workingBalance).toBe(125000);
  // A failure is saved once, with any wait Endute asked for, and not again while it repeats.
  const { EnduteError } = await import("../integrations/endute");
  f.provider.value.mockRejectedValue(new EnduteError("Endute could not be reached."));
  await expect(f.service.poll(f.owner, "endute")).rejects.toThrow("could not be reached");
  const failed = (await store.banks.get(f.owner, "endute"))!;
  expect(failed.data).toMatchObject({ error: "Endute could not be reached.", status: "ready" });
  await expect(f.service.poll(f.owner, "endute")).rejects.toThrow("could not be reached");
  expect((await store.banks.get(f.owner, "endute"))?.version).toBe(failed.version);
  f.provider.value.mockRejectedValueOnce(new EnduteError("Rate limited", "throttled", 42));
  await expect(f.service.poll(f.owner, "endute")).rejects.toThrow("Rate limited");
  expect((await store.banks.get(f.owner, "endute"))?.data.retryAt).toBe("2026-09-28T12:00:42.000Z");
  f.provider.value.mockRejectedValueOnce(new EnduteError("Key revoked", "invalid_api_key"));
  await expect(f.service.poll(f.owner, "endute")).rejects.toThrow("Key revoked");
  expect((await store.banks.get(f.owner, "endute"))?.data.status).toBe("reconnect");
  // The next good read clears what the failures left.
  f.provider.value.mockResolvedValue(moved);
  await f.service.poll(f.owner, "endute");
  expect((await store.banks.get(f.owner, "endute"))?.data).toMatchObject({
    status: "ready",
    error: null,
    retryAt: null,
  });
});

it("records mixed bank snapshots with per-account Endute timestamps and blocks failed reads", async () => {
  const f = await enduteFixture();
  await f.service.select(f.owner, "endute", ["bank", "card"], 1);
  const monzo = await monzoFixture(f.owner);
  const monzoId = await monzo.service.complete(f.owner, "session", monzo.state, "code");
  const bank = await monzo.service.refresh(f.owner, monzoId);
  await monzo.service.select(f.owner, monzoId, ["pot"], bank.version);
  const { SnapshotService } = await import("../application/snapshot-service");
  const snapshots = new SnapshotService(
    store,
    {
      value: async () => {
        throw new Error("Unused");
      },
      transactions: async () => ({ events: [], nextPage: null }),
      dividends: async () => ({ events: [], nextPage: null }),
    },
    f.cipher,
    () => new Date("2026-09-28T12:00:00Z"),
    monzo.service,
    f.service,
  );
  const input = {
    month: month("2026-09"),
    expectedVersion: 0,
    operationId: randomUUID(),
    replaceConfirmed: false,
    notes: "",
    balances: [],
    periodIncome: null,
    cashPensionContributions: null,
  };
  f.provider.value.mockRejectedValueOnce(new Error("Unavailable"));
  await expect(snapshots.record(f.owner, input)).rejects.toThrow("Unavailable");
  expect(await store.snapshots.list(f.owner)).toHaveLength(0);
  // Promise.all's other bank refresh must finish before retrying the failed snapshot.
  for (let attempt = 0; attempt < 20; attempt++) {
    if ((await store.banks.get(f.owner, monzoId))!.data.leaseUntil === 0) break;
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  const saved = await snapshots.record(f.owner, input);
  expect(saved.total).toBe(130000);
  expect(saved.balances.find((value) => value.automation?.externalId === "card")).toMatchObject({
    kind: "debt",
    balance: -10000,
    automation: { provider: "endute", fetchedAt: "2026-09-28T09:00:00Z" },
  });
  expect(
    saved.balances.find((value) => value.automation?.externalId === "bank")?.automation?.fetchedAt,
  ).toBe("2026-09-27T10:00:00Z");
  f.provider.value.mockResolvedValue({
    ...f.value,
    balances: f.value.balances.map((value) => ({ ...value, balance: pence(0) })),
  });
  await f.service.refresh(f.owner, "endute");
  expect((await store.snapshots.get(f.owner, input.month))?.data.total).toBe(130000);
});

function enduteTransaction(index: number, date = "2026-09-28") {
  return {
    id: `00000000-0000-4000-8000-${String(index).padStart(12, "0")}`,
    booking_date: date,
    value_date: date,
    amount: "-12.80",
    currency: "GBP",
    description: `Transaction ${index}`,
    counterparty: null,
    enrichment: {
      merchant_name: "Shop",
      category: "Shopping",
      brand_domain: null,
      confidence: null,
      source: null,
    },
    sandbox: false,
  };
}
async function analysisFixture() {
  const f = await enduteFixture();
  const { EnduteTransactionsService } = await import("../application/endute-transactions");
  const { vi } = await import("vitest");
  let time = new Date("2026-09-28T12:00:00Z");
  const provider = {
    accounts: vi.fn<import("../integrations/endute").EnduteTransactionProvider["accounts"]>(
      async () => [{ id: "bank", name: "Savings", institution: "Bank" }],
    ),
    transactions: vi.fn<import("../integrations/endute").EnduteTransactionProvider["transactions"]>(
      async () => ({ results: [enduteTransaction(1)], next: null }),
    ),
  };
  const service = new EnduteTransactionsService(store, provider, f.cipher, () => time);
  return {
    ...f,
    transactionProvider: provider,
    transactions: service,
    setTime: (stamp: string) => {
      time = new Date(stamp);
    },
  };
}
it("imports transactions idempotently, moves corrected dates and paginates server-side with owner isolation", async () => {
  const f = await analysisFixture();
  const rows = Array.from({ length: 65 }, (_, i) => enduteTransaction(i + 1));
  f.transactionProvider.transactions.mockResolvedValue({ results: rows, next: null });
  const result = await f.transactions.sync(f.owner);
  expect(result).toMatchObject({ error: null, backfilling: false });
  const first = await f.transactions.list(f.owner);
  expect(first.rows).toHaveLength(50);
  expect(first.nextCursor).not.toBeNull();
  const next = await f.transactions.list(f.owner, first.nextCursor!);
  expect(next.rows).toHaveLength(15);
  const ids = [...first.rows, ...next.rows].map((row) => row.id);
  expect(new Set(ids).size).toBe(65);
  expect(first.rows[0]).toMatchObject({
    accountId: "bank",
    accountName: "Savings",
    institution: "Bank",
    amount: "-12.80",
  });
  f.setTime("2026-09-28T12:05:00Z");
  await f.transactions.sync(f.owner);
  expect((await store.transactions.list(f.owner, undefined, 100)).rows).toHaveLength(65);
  expect(f.transactionProvider.transactions.mock.calls.at(-1)?.[3]).toBe("2026-09-21");
  f.transactionProvider.transactions.mockResolvedValue({
    results: [
      {
        ...enduteTransaction(1, "2026-09-29"),
        description: "Corrected",
        enrichment: { ...enduteTransaction(1).enrichment, category: "Groceries" },
      },
    ],
    next: null,
  });
  f.setTime("2026-09-28T12:10:00Z");
  await f.transactions.sync(f.owner);
  const corrected = await store.transactions.list(f.owner, undefined, 100);
  expect(corrected.rows).toHaveLength(65);
  expect(corrected.rows[0]).toMatchObject({
    id: enduteTransaction(1).id,
    booking_date: "2026-09-29",
    description: "Corrected",
    enrichment: { category: "Groceries" },
  });
  expect((await store.transactions.list("another-user")).rows).toEqual([]);
  await expect(store.transactions.list("another-user", first.nextCursor!)).rejects.toThrow(
    "Invalid transaction page",
  );
  await expect(f.transactions.list(f.owner, "invalid-cursor")).rejects.toThrow(
    "Invalid transaction page",
  );
});

it("resumes bounded history imports and retains the original window across a long backfill", async () => {
  const f = await analysisFixture();
  f.transactionProvider.accounts.mockResolvedValue([
    { id: "bank", name: "Savings", institution: "Bank" },
    { id: "other", name: "Other", institution: "Bank" },
  ]);
  f.transactionProvider.transactions.mockImplementation(async (_key, account, path) => {
    if (account === "other") return { results: [enduteTransaction(999)], next: null };
    const index = path ? Number(path.split("=")[1]) : 1;
    return { results: [enduteTransaction(index)], next: index < 12 ? `next=${index + 1}` : null };
  });
  const first = await f.transactions.sync(f.owner);
  expect(first?.backfilling).toBe(true);
  expect(f.transactionProvider.transactions).toHaveBeenCalledTimes(10);
  expect((await store.transactions.list(f.owner, undefined, 100)).rows).toHaveLength(10);
  const progress = await store.transactions.state(f.owner);
  expect(progress.accounts.bank?.next).toBe("next=10");
  f.setTime("2026-10-12T12:00:00Z");
  await f.transactions.sync(f.owner);
  expect((await store.transactions.state(f.owner)).accounts.bank).toMatchObject({
    backfillDone: true,
    lastCompletedAt: "2026-09-28T12:00:00.000Z",
  });
  f.transactionProvider.transactions.mockResolvedValue({ results: [], next: null });
  f.setTime("2026-10-12T12:05:00Z");
  await f.transactions.sync(f.owner);
  expect(
    f.transactionProvider.transactions.mock.calls.some(
      (call) => call[1] === "bank" && call[3] === "2026-09-21",
    ),
  ).toBe(true);
});

it("serializes manual and scheduled imports, obeys Retry-After and resumes after provider failure", async () => {
  const f = await analysisFixture();
  const state = await store.transactions.acquire(
    f.owner,
    "busy",
    Date.parse("2026-09-28T12:00:00Z"),
  );
  expect((await f.transactions.sync(f.owner))?.syncing).toBe(true);
  expect(f.transactionProvider.accounts).not.toHaveBeenCalled();
  await store.transactions.checkpoint(f.owner, state!, true);
  const { EnduteError } = await import("../integrations/endute");
  f.transactionProvider.transactions.mockRejectedValueOnce(
    new EnduteError("Rate limited", "throttled", 42),
  );
  expect(await f.transactions.sync(f.owner)).toMatchObject({
    error: "Rate limited",
    retryAt: "2026-09-28T12:00:42.000Z",
    syncing: false,
  });
  const calls = f.transactionProvider.accounts.mock.calls.length;
  await f.transactions.sync(f.owner, true);
  expect(f.transactionProvider.accounts).toHaveBeenCalledTimes(calls);
  f.setTime("2026-09-28T12:01:00Z");
  expect((await f.transactions.sync(f.owner))?.error).toBeNull();
  expect((await f.transactions.list(f.owner)).rows).toHaveLength(1);
});

it("stops transaction access and scheduled imports on disconnect, without deleting saved records", async () => {
  const f = await analysisFixture();
  await f.transactions.sync(f.owner);
  expect((await store.transactions.jobs()).owners).toContain(f.owner);
  await f.service.disconnect(f.owner, "endute", f.bank.version);
  expect((await store.transactions.jobs()).owners).not.toContain(f.owner);
  await expect(f.transactions.status(f.owner)).rejects.toThrow("Connect Monzo or Endute");
  await expect(f.transactions.list(f.owner)).rejects.toThrow("Connect Monzo or Endute");
  await expect(f.transactions.sync(f.owner)).rejects.toThrow("Connect Monzo or Endute");
  expect(await f.transactions.sync(f.owner, true)).toBeNull();
  expect((await store.transactions.list(f.owner)).rows).toHaveLength(1);
});

it("rejects imports from expired leases and keys rotated during a transaction read", async () => {
  const f = await analysisFixture();
  const old = await store.transactions.acquire(f.owner, "old", 100);
  const newer = await store.transactions.acquire(f.owner, "new", 150101);
  const row = {
    ...enduteTransaction(1),
    accountId: "bank",
    accountName: "Bank",
    institution: "Bank",
    importedAt: "2026-09-28T12:00:00Z",
  };
  await expect(store.transactions.putPage(f.owner, [row], "old")).rejects.toHaveProperty(
    "name",
    "ConflictError",
  );
  await expect(store.transactions.checkpoint(f.owner, old!, true)).rejects.toSatisfy((error) =>
    hasErrorName(error, "ConditionalCheckFailedException"),
  );
  await store.transactions.checkpoint(f.owner, newer!, true);
  f.transactionProvider.transactions.mockImplementationOnce(async () => {
    await f.service.connect(f.owner, { apiKey: "rotated", expectedVersion: f.bank.version });
    return { results: [enduteTransaction(1)], next: null };
  });
  expect((await f.transactions.sync(f.owner))?.error).toContain("could not finish");
  expect((await store.transactions.list(f.owner)).rows).toHaveLength(0);
});

it("categorises queued imports, preserves manual choices and rejects stale batch results", async () => {
  const { CategorisationService } = await import("../application/categorisation");
  const { emptySync } = await import("./endute-transactions");
  const { GeminiError } = await import("../integrations/gemini");
  const owner = `category-${randomUUID()}`,
    accountId = randomUUID(),
    transactionId = randomUUID();
  const category = { id: randomUUID(), name: "Groceries", description: "Supermarkets" };
  await store.banks.save(
    owner,
    "endute",
    {
      id: "endute",
      provider: "endute",
      name: "Endute",
      encryptedCredentials: "encrypted",
      disconnected: false,
      version: 1,
      accountIds: [],
      selectedExternalIds: [],
      lastRefreshedAt: null,
    } as unknown as import("@wealth/domain").BankConnection,
    0,
  );
  const row: import("./endute-transactions").StoredEnduteTransaction = {
    id: transactionId,
    accountId,
    accountName: "Monzo",
    institution: "Monzo",
    booking_date: "2026-09-30",
    value_date: null,
    amount: "-12.00",
    currency: "GBP",
    description: "Tesco",
    counterparty: null,
    enrichment: {
      merchant_name: "Tesco",
      category: "Old provider label",
      brand_domain: null,
      confidence: null,
      source: null,
    },
    sandbox: false,
    importedAt: "2026-09-30T12:00:00Z",
  };
  const lease = (await store.transactions.acquire(owner, "import", Date.now()))!;
  await store.transactions.putPage(owner, [row], "import");
  await store.transactions.checkpoint(owner, { ...emptySync(), ...lease }, true);
  expect((await store.categorisation.pending(owner)).items).toHaveLength(1);
  let done = false,
    submissions = 0;
  const provider: import("../integrations/gemini").CategorisationProvider = {
    submit: async () => {
      submissions++;
      return `batches/job${submissions}`;
    },
    get: async (name) => ({ name, done, failed: false, results: new Map([["tx_0", category.id]]) }),
    find: async () => null,
  };
  const service = new CategorisationService(store, provider, true);
  await service.save(owner, {
    categories: [{ ...category, budgetCategory: " Food " }],
    expectedVersion: 0,
    recategorise: false,
  });
  expect((await store.categorisation.config(owner)).categories).toEqual([
    { id: category.id, name: category.name, budgetCategory: "Food" },
  ]);
  expect((await service.status(owner)).categories).toEqual([
    { id: category.id, name: category.name, budgetCategory: "Food", countsAs: "spending" },
  ]);
  await service.work(owner);
  expect(submissions).toBe(1);
  expect((await service.status(owner)).processing).toBe(1);
  done = true;
  await service.work(owner);
  const first = (await service.list(owner)).rows[0]!;
  expect(first.customCategory).toBe("Groceries");
  expect(first.enrichment.category).toBe("Old provider label");
  expect(first.categorisationStatus).toBe("complete");
  expect((await store.categorisation.pending(owner)).items).toHaveLength(0);
  expect(await service.list("other-owner").catch(() => null)).toBeNull();
  await service.manual(owner, {
    accountId,
    transactionId,
    categoryId: category.id,
    expectedVersion: first.classification!.version,
  });
  await service.recategorise(owner, 1);
  await service.work(owner);
  expect(submissions).toBe(1);
  expect((await service.list(owner)).rows[0]!.categorisationStatus).toBe("manual");

  // Another shop: a second Tesco payment would follow the choice just made by hand.
  const second = {
    ...row,
    id: randomUUID(),
    description: "Sainsbury",
    enrichment: { ...row.enrichment, merchant_name: "Sainsbury's" },
  };
  const secondLease = (await store.transactions.acquire(owner, "import2", Date.now()))!;
  await store.transactions.putPage(owner, [second], "import2");
  await store.transactions.checkpoint(owner, secondLease, true);
  done = false;
  await service.work(owner);
  expect(submissions).toBe(2);
  await service.save(owner, {
    categories: [{ ...category, name: "Food" }],
    expectedVersion: 2,
    recategorise: true,
  });
  done = true;
  await service.work(owner);
  expect(
    (await service.list(owner)).rows.find((r) => r.id === second.id)!.classification,
  ).toBeNull();
  await service.work(owner);
  expect((await service.list(owner)).rows.find((r) => r.id === second.id)!.customCategory).toBe(
    "Food",
  );

  const third = {
    ...row,
    id: randomUUID(),
    description: "Unknown",
    enrichment: { ...row.enrichment, merchant_name: "Corner Shop" },
  };
  const thirdLease = (await store.transactions.acquire(owner, "import3", Date.now()))!;
  await store.transactions.putPage(owner, [third], "import3");
  await store.transactions.checkpoint(owner, thirdLease, true);
  provider.submit = async () => {
    submissions++;
    throw new GeminiError("timeout", true);
  };
  await service.work(owner);
  const count = submissions;
  await service.work(owner);
  expect(submissions).toBe(count);
  expect((await service.status(owner)).uncertain).toBe(true);
  // Reconciling the accepted submission resumes collection without another POST.
  provider.find = async () => "batches/reconciled";
  await service.work(owner);
  expect(submissions).toBe(count);
  expect((await service.list(owner)).rows.find((r) => r.id === third.id)!.customCategory).toBe(
    "Food",
  );
});

it("reuses the user's choice for a merchant, sends the rest with its history and flags answers worth a check", async () => {
  const { CategorisationService } = await import("../application/categorisation");
  const { emptySync } = await import("./endute-transactions");
  const owner = `memory-${randomUUID()}`,
    accountId = randomUUID();
  const groceries = { id: randomUUID(), name: "Groceries" };
  const pubs = { id: randomUUID(), name: "Pubs" };
  await store.banks.save(
    owner,
    "endute",
    {
      id: "endute",
      provider: "endute",
      name: "Endute",
      encryptedCredentials: "encrypted",
      disconnected: false,
      version: 1,
      accountIds: [],
      selectedExternalIds: [],
      lastRefreshedAt: null,
    } as unknown as import("@wealth/domain").BankConnection,
    0,
  );
  const payment = (
    description: string,
    amount: string,
    merchant: string | null,
    counterparty: string | null = null,
  ): import("./endute-transactions").StoredEnduteTransaction => ({
    id: randomUUID(),
    accountId,
    accountName: "Monzo",
    institution: "Monzo",
    booking_date: "2026-12-10",
    value_date: null,
    amount,
    currency: "GBP",
    description,
    counterparty,
    enrichment: {
      merchant_name: merchant,
      category: null,
      brand_domain: null,
      confidence: null,
      source: null,
    },
    sandbox: false,
    importedAt: "2026-12-10T12:00:00Z",
  });
  let imports = 0;
  const bring = async (...rows: import("./endute-transactions").StoredEnduteTransaction[]) => {
    const token = `import-${imports++}`;
    const lease = (await store.transactions.acquire(owner, token, Date.now()))!;
    await store.transactions.putPage(owner, rows, token);
    await store.transactions.checkpoint(owner, { ...emptySync(), ...lease }, true);
  };
  // What the model answers for each description, and which answers it calls a guess.
  const answers: Record<string, { categoryId: string | null; unsure?: boolean }> = {};
  const sent: import("../integrations/gemini").ClassificationInput[][] = [];
  const provider: import("../integrations/gemini").CategorisationProvider = {
    submit: async (_name, _categories, rows) => {
      sent.push(rows);
      return `batches/job${sent.length}`;
    },
    get: async (name) => {
      const rows = sent.at(-1)!;
      return {
        name,
        done: true,
        failed: false,
        results: new Map(
          rows.map(({ key, row }) => [key, answers[row.description]?.categoryId ?? null]),
        ),
        unsure: new Set(
          rows.filter(({ row }) => answers[row.description]?.unsure).map(({ key }) => key),
        ),
      };
    },
    find: async () => null,
  };
  const service = new CategorisationService(store, provider, true);
  await service.save(owner, {
    categories: [
      { ...groceries, budgetCategory: null },
      { ...pubs, budgetCategory: null },
    ],
    expectedVersion: 0,
    recategorise: false,
  });
  const find = async (description: string) =>
    (await service.list(owner)).rows.find((row) => row.description === description)!;
  // Each round is one run to send the batch and one to collect it.
  const run = async () => {
    await service.work(owner);
    await service.work(owner);
  };

  await bring(
    payment("Lighterman lunch", "-29.00", "The Lighterman"),
    payment("Rahul dinner", "-41.95", null, "Rahul Basi"),
  );
  answers["Lighterman lunch"] = { categoryId: groceries.id };
  answers["Rahul dinner"] = { categoryId: null };
  await run();
  expect(sent).toHaveLength(1);
  // Nothing is known about either merchant yet, and neither is large enough to flag.
  expect(sent[0]!.every((input) => !input.history)).toBe(true);
  expect(await find("Lighterman lunch")).toMatchObject({
    customCategory: "Groceries",
    categorisationStatus: "complete",
    review: null,
  });
  for (const description of ["Lighterman lunch", "Rahul dinner"]) {
    const row = await find(description);
    await service.manual(owner, {
      accountId,
      transactionId: row.id,
      categoryId: pubs.id,
      expectedVersion: row.classification!.version,
    });
  }

  // The shop follows the choice made by hand without asking. A person is asked about again,
  // with the choice alongside, and an answer that goes against it is flagged.
  await bring(
    payment("Lighterman drinks", "-32.50", "The Lighterman"),
    payment("Rahul tickets", "-60.00", null, "Rahul Basi"),
    payment("World Duty Free", "-180.39", "World Duty Free"),
    payment("Medusa", "-8.14", "Medusa"),
    payment("Lighterman refund", "29.00", "The Lighterman"),
  );
  answers["Rahul tickets"] = { categoryId: groceries.id };
  answers["World Duty Free"] = { categoryId: groceries.id };
  answers["Medusa"] = { categoryId: pubs.id, unsure: true };
  answers["Lighterman refund"] = { categoryId: pubs.id };
  await run();
  expect(sent).toHaveLength(2);
  const asked = new Map(sent[1]!.map((input) => [input.row.description, input.history]));
  expect([...asked.keys()].sort()).toEqual([
    "Lighterman refund",
    "Medusa",
    "Rahul tickets",
    "World Duty Free",
  ]);
  expect(asked.get("Rahul tickets")).toEqual({
    same: [{ categoryId: pubs.id, count: 1, byUser: true }],
    payments: [],
  });
  expect(asked.get("Lighterman refund")).toEqual({
    same: [],
    payments: [{ categoryId: pubs.id, count: 1, byUser: true }],
  });
  expect(asked.get("Medusa")).toBeUndefined();
  const drinks = await find("Lighterman drinks");
  expect(drinks).toMatchObject({
    customCategory: "Pubs",
    categorisationStatus: "complete",
    review: null,
  });
  expect(
    (await store.categorisation.classifications(owner, [`${accountId}#${drinks.id}`])).get(
      `${accountId}#${drinks.id}`,
    ),
  ).toMatchObject({ source: "memory", model: null });
  expect(await find("Rahul tickets")).toMatchObject({
    customCategory: "Groceries",
    review: "differs",
  });
  expect(await find("World Duty Free")).toMatchObject({ review: "new" });
  expect(await find("Medusa")).toMatchObject({ customCategory: "Pubs", review: "unsure" });
  expect(await find("Lighterman refund")).toMatchObject({ customCategory: "Pubs", review: null });
  const ledger = await service.ledger(owner, { from: "2026-12-01", to: "2026-12-31" });
  expect(
    Object.fromEntries(ledger.entries.map((entry) => [entry.description, entry.review ?? null])),
  ).toMatchObject({ "Rahul tickets": "differs", Medusa: "unsure", "Lighterman drinks": null });

  // Keeping a flagged category by hand settles it.
  const medusa = await find("Medusa");
  await service.manual(owner, {
    accountId,
    transactionId: medusa.id,
    categoryId: pubs.id,
    expectedVersion: medusa.classification!.version,
  });
  expect(await find("Medusa")).toMatchObject({ categorisationStatus: "manual", review: null });

  // A recategorise keeps the three manual choices, answers the shops the user has settled from
  // memory and would send the rest.
  expect(await service.estimate(owner)).toMatchObject({
    model: "gemini-3.8-flash",
    configured: true,
    kept: 3,
    remembered: 1,
    transactions: 3,
    more: false,
    cost: { low: expect.any(Number), high: expect.any(Number) },
  });
});

it("rejects classification for a changed transaction and enforces a global batch limit", async () => {
  const owner = `category-race-${randomUUID()}`,
    accountId = randomUUID(),
    transactionId = randomUUID();
  const category = { id: randomUUID(), name: "Food", description: "" };
  const row: import("./endute-transactions").StoredEnduteTransaction = {
    id: transactionId,
    accountId,
    accountName: "Bank",
    institution: "Bank",
    booking_date: "2026-09-30",
    value_date: null,
    amount: "-12.00",
    currency: "GBP",
    description: "Shop",
    counterparty: null,
    enrichment: {
      merchant_name: null,
      category: null,
      brand_domain: null,
      confidence: null,
      source: null,
    },
    sandbox: false,
    importedAt: "now",
  };
  const config = await store.categorisation.save(owner, [category], 0, false);
  const lease = (await store.transactions.acquire(owner, "race", Date.now()))!;
  await store.transactions.putPage(owner, [row], "race");
  const pending = (await store.categorisation.pending(owner)).items[0]!;
  const batch: import("./categorisation").ClassificationBatch = {
    id: randomUUID(),
    displayName: "race",
    providerName: null,
    phase: "prepared",
    version: config.version,
    generation: config.generation,
    model: "gemini-3.1-flash-lite",
    createdAt: "now",
    items: [pending],
  };
  await store.transactions.putPage(owner, [{ ...row, amount: "-15.00" }], "race");
  expect(await store.categorisation.apply(owner, batch, pending, category.id)).toBe(false);
  expect((await store.categorisation.pending(owner)).items[0]!.digest).not.toBe(pending.digest);
  await store.transactions.checkpoint(owner, lease, true);
  const reserved: string[] = [];
  for (let index = 0; index < 10; index++) {
    const id = randomUUID();
    expect(await store.categorisation.reserve(owner, { ...batch, id })).toBe(true);
    reserved.push(id);
  }
  expect(await store.categorisation.reserve("another-user", { ...batch, id: randomUUID() })).toBe(
    false,
  );
  for (const id of reserved) await store.categorisation.finish(owner, id);
});

it("queries the selected month across pages without leaking adjacent dates or another owner's cursors", async () => {
  const f = await analysisFixture();
  f.transactionProvider.transactions.mockResolvedValue({
    results: [
      ...Array.from({ length: 65 }, (_, i) =>
        enduteTransaction(i + 1, i === 0 ? "2026-09-01" : "2026-09-30"),
      ),
      enduteTransaction(900, "2026-08-31"),
      enduteTransaction(901, "2026-10-01"),
    ],
    next: null,
  });
  await f.transactions.sync(f.owner);
  const range = { from: "2026-09-01", to: "2026-09-30" };
  const first = await f.transactions.list(f.owner, undefined, range);
  const second = await f.transactions.list(f.owner, first.nextCursor!, range);
  expect([...first.rows, ...second.rows]).toHaveLength(65);
  expect(second.nextCursor).toBeNull();
  expect(second.rows.some((row) => row.booking_date === "2026-09-01")).toBe(true);
  expect(first.rows.every((row) => row.booking_date === "2026-09-30")).toBe(true);
  await expect(
    store.transactions.list("another-owner", first.nextCursor!, 50, range),
  ).rejects.toThrow("Invalid transaction page");
  await expect(
    store.transactions.list(f.owner, first.nextCursor!, 50, {
      from: "2026-08-01",
      to: "2026-08-31",
    }),
  ).rejects.toThrow("Invalid transaction page");
  const { CategorisationService } = await import("../application/categorisation");
  const service = new CategorisationService(
    store,
    {
      submit: async () => "",
      get: async () => ({ name: "", done: false, failed: false, results: new Map() }),
      find: async () => null,
    },
    false,
  );
  const excluded = enduteTransaction(1, "2026-09-01");
  const exclusion = { accountId: "bank", transactionId: excluded.id, excluded: true };
  await expect(f.transactions.exclude("another-owner", exclusion)).rejects.toThrow(
    "Connect Monzo or Endute",
  );
  await expect(
    store.transactions.exclude("another-owner", `bank#${excluded.id}`, true),
  ).rejects.toThrow("Transaction not found");
  await f.transactions.exclude(f.owner, exclusion);
  // A changed re-import must keep the user's exclusion.
  f.transactionProvider.transactions.mockResolvedValue({
    results: [{ ...excluded, description: "Changed" }],
    next: null,
  });
  await f.transactions.sync(f.owner);
  const ledger = await service.ledger(f.owner, range);
  expect(ledger.nextCursor).toBeNull();
  expect(ledger.entries).toHaveLength(64);
  expect(ledger.entries.every((entry) => entry.amount === -1280)).toBe(true);
  expect(ledger.entries.some((entry) => entry.key === `bank#${excluded.id}`)).toBe(false);
  const changed = (await service.list(f.owner, undefined, range, 100)).rows.find(
    (row) => row.id === excluded.id,
  );
  expect(changed).toMatchObject({ description: "Changed", excluded: true });
  expect(ledger.entries[0]).toMatchObject({ categoryId: null, category: null });
  await expect(service.ledger("another-owner", range)).rejects.toThrow("Connect Monzo or Endute");

  const groceries = {
    id: "11111111-1111-4111-8111-111111111111",
    name: "Groceries",
    budgetCategory: null,
  };
  await store.categorisation.save(f.owner, [groceries], 0, false);
  await expect(
    service.saveRule(f.owner, {
      merchant: "Shop",
      description: null,
      action: { type: "category", categoryId: "22222222-2222-4222-8222-222222222222" },
    }),
  ).rejects.toThrow("existing category");
  await service.saveRule(f.owner, {
    merchant: " shop ",
    description: null,
    action: { type: "category", categoryId: groceries.id },
  });
  const third = enduteTransaction(3, "2026-09-01");
  await service.saveRule(f.owner, {
    merchant: "Shop",
    description: "transaction  3",
    action: { type: "exclude" },
  });
  const fourth = enduteTransaction(4, "2026-09-01");
  await service.manual(f.owner, {
    accountId: "bank",
    transactionId: fourth.id,
    categoryId: null,
    expectedVersion: 0,
  });
  const ruled = async () =>
    new Map((await service.list(f.owner, undefined, range, 100)).rows.map((row) => [row.id, row]));
  let rows = await ruled();
  expect(rows.get(enduteTransaction(2, "2026-09-01").id)).toMatchObject({
    customCategory: "Groceries",
    categorisationStatus: "rule",
    excluded: false,
  });
  // The more specific rule wins, and a manual choice beats any rule.
  expect(rows.get(third.id)).toMatchObject({ excluded: true, customCategory: null });
  expect(rows.get(fourth.id)).toMatchObject({
    customCategory: null,
    categorisationStatus: "manual",
  });
  expect(rows.get(excluded.id)).toMatchObject({ excluded: true, customCategory: "Groceries" });
  await f.transactions.exclude(f.owner, {
    accountId: "bank",
    transactionId: third.id,
    excluded: false,
  });
  expect((await ruled()).get(third.id)).toMatchObject({ excluded: false });
  await service.saveRule(f.owner, {
    merchant: "Shop",
    description: null,
    direction: "in",
    action: { type: "exclude" },
  });
  expect((await ruled()).get(enduteTransaction(2, "2026-09-01").id)).toMatchObject({
    excluded: false,
    customCategory: "Groceries",
  });
  const saved = await service.rules(f.owner);
  expect(saved.map((rule) => [rule.merchant, rule.description, rule.direction]).sort()).toEqual([
    ["Shop", null, "in"],
    ["Shop", "transaction  3", "any"],
    ["shop", null, "any"],
  ]);
  for (const rule of saved) await service.deleteRule(f.owner, rule.id, rule.version);
  rows = await ruled();
  expect(rows.get(enduteTransaction(2, "2026-09-01").id)).toMatchObject({
    customCategory: null,
    categorisationStatus: "pending",
  });
  await expect(service.rules("another-owner")).rejects.toThrow("Connect Monzo or Endute");

  // What a category counts as travels with its transactions and survives saves that omit it.
  await service.saveRule(f.owner, {
    merchant: "Shop",
    description: null,
    action: { type: "category", categoryId: groceries.id },
  });
  const version = async () => (await service.status(f.owner)).version;
  await service.save(f.owner, {
    categories: [{ ...groceries, countsAs: "saving" }],
    expectedVersion: await version(),
  });
  expect((await service.status(f.owner)).categories).toEqual([
    { ...groceries, countsAs: "saving" },
  ]);
  const ruledId = enduteTransaction(2, "2026-09-01").id;
  expect((await ruled()).get(ruledId)).toMatchObject({ countsAs: "saving" });
  // A manual "no category" has nothing to inherit from, so it stays spending.
  expect((await ruled()).get(fourth.id)).toMatchObject({ countsAs: "spending" });
  expect(
    (await service.ledger(f.owner, range)).entries.find((entry) => entry.id === ruledId),
  ).toMatchObject({ countsAs: "saving" });
  await service.save(f.owner, { categories: [groceries], expectedVersion: await version() });
  expect((await service.status(f.owner)).categories[0]).toMatchObject({ countsAs: "saving" });
  await service.save(f.owner, {
    categories: [{ ...groceries, countsAs: "spending" }],
    expectedVersion: await version(),
  });
  expect((await store.categorisation.config(f.owner)).categories).toEqual([groceries]);
});

function monzoTransaction(
  id: string,
  patch: Partial<import("../integrations/monzo").MonzoTransaction> = {},
): import("../integrations/monzo").MonzoTransaction {
  return {
    id,
    created: "2026-09-27T23:30:00.000Z",
    settled: null,
    amount: -510,
    currency: "GBP",
    description: "ALDI STORES   LONDON  GBR",
    merchantName: "Aldi",
    counterpartyName: null,
    category: "groceries",
    scheme: "mastercard",
    potId: null,
    declined: false,
    ...patch,
  };
}
async function monzoAnalysisFixture(endute?: Awaited<ReturnType<typeof enduteFixture>>) {
  const f = await monzoFixture(endute?.owner);
  const { EnduteTransactionsService } = await import("../application/endute-transactions");
  const { MonzoTransactionImporter } = await import("../application/monzo-transactions");
  const { vi } = await import("vitest");
  const bankId = await f.service.complete(f.owner, "session", f.state, "code");
  await f.service.refresh(f.owner, bankId);
  let time = new Date("2026-09-28T12:00:00Z");
  const setTime = (stamp: string) => {
    time = new Date(stamp);
    f.setTime(stamp);
  };
  const monzoProvider = {
    transactions: vi.fn<import("../integrations/monzo").MonzoTransactionProvider["transactions"]>(
      async () => ({ results: [monzoTransaction("tx_A")], next: null }),
    ),
  };
  const enduteProvider = {
    accounts: vi.fn<import("../integrations/endute").EnduteTransactionProvider["accounts"]>(
      async () => [{ id: "endute-account", name: "Current Account", institution: "Monzo" }],
    ),
    transactions: vi.fn<import("../integrations/endute").EnduteTransactionProvider["transactions"]>(
      async () => ({ results: [], next: null }),
    ),
  };
  const transactions = new EnduteTransactionsService(
    store,
    enduteProvider,
    // The Endute key is read with the cipher it was stored under.
    endute?.cipher ?? f.cipher,
    () => time,
    new MonzoTransactionImporter(store, monzoProvider, f.service, () => time),
  );
  return { ...f, bankId, monzoProvider, enduteProvider, transactions, setTime };
}

it("imports Monzo transactions with no Endute connection and re-reads only a recent window", async () => {
  const f = await monzoAnalysisFixture();
  f.monzoProvider.transactions.mockResolvedValue({
    results: [
      monzoTransaction("tx_A"),
      monzoTransaction("tx_Pot", { amount: -10000, merchantName: null, potId: "pot" }),
      monzoTransaction("tx_Declined", { declined: true }),
      monzoTransaction("tx_CardCheck", { amount: 0 }),
    ],
    next: null,
  });
  expect(await f.transactions.sync(f.owner)).toMatchObject({
    error: null,
    backfilling: false,
    accounts: 1,
  });
  // Monzo serves only the last 90 days once sign-in is five minutes old.
  expect(f.monzoProvider.transactions.mock.calls[0]?.slice(0, 3)).toEqual([
    "access",
    "acc",
    "2026-07-01T12:00:00.000Z",
  ]);
  const rows = (await f.transactions.list(f.owner)).rows;
  expect(rows.map((row) => row.id).sort()).toEqual(["tx_A", "tx_Pot"]);
  // 23:30 UTC in September is already the next day in London.
  expect(rows.find((row) => row.id === "tx_A")).toMatchObject({
    accountId: "acc",
    accountName: "Personal",
    institution: "Monzo",
    booking_date: "2026-09-28",
    amount: "-5.10",
    description: "Aldi",
    upstream_transaction_id: "tx_A",
  });
  expect(rows.find((row) => row.id === "tx_Pot")).toMatchObject({
    amount: "-100.00",
    description: "Savings",
  });
  await f.transactions.exclude(f.owner, {
    accountId: "acc",
    transactionId: "tx_A",
    excluded: true,
  });
  // A scheduled run inside the polling interval leaves Monzo alone.
  f.setTime("2026-09-28T12:05:00Z");
  await f.transactions.sync(f.owner, true);
  expect(f.monzoProvider.transactions).toHaveBeenCalledTimes(1);
  // A held payment that settles for another sum, or is released, updates its row in place.
  f.monzoProvider.transactions.mockResolvedValue({
    results: [
      monzoTransaction("tx_A", { amount: -600, settled: "2026-09-29T10:00:00Z" }),
      monzoTransaction("tx_Pot", { amount: 0, merchantName: null, potId: "pot" }),
    ],
    next: null,
  });
  f.setTime("2026-09-28T12:20:00Z");
  await f.transactions.sync(f.owner, true);
  expect(f.monzoProvider.transactions.mock.calls.at(-1)?.[2]).toBe("2026-09-14T12:00:00.000Z");
  const updated = (await f.transactions.list(f.owner)).rows;
  expect(updated.find((row) => row.id === "tx_A")).toMatchObject({
    amount: "-6.00",
    value_date: "2026-09-29",
  });
  expect(updated.find((row) => row.id === "tx_Pot")?.amount).toBe("0.00");
  expect(
    (await store.transactions.identities(f.owner, ["acc#tx_A"])).get("acc#tx_A"),
  ).toMatchObject({ excluded: true });
  // Reading transactions does not touch the connection while its token has time left.
  const before = (await store.banks.get(f.owner, f.bankId))!.version;
  f.setTime("2026-09-28T12:40:00Z");
  await f.transactions.sync(f.owner);
  expect((await store.banks.get(f.owner, f.bankId))!.version).toBe(before);
  expect(f.provider.refresh).not.toHaveBeenCalled();
  // Within ten minutes of expiry the one-use refresh grant is spent under the balance lease.
  f.setTime("2026-09-28T17:55:00Z");
  await f.transactions.sync(f.owner);
  expect(f.provider.refresh).toHaveBeenCalledTimes(1);
  expect(f.monzoProvider.transactions.mock.calls.at(-1)?.[0]).toBe("rotated-access");
  expect((await store.banks.get(f.owner, f.bankId))?.data).toMatchObject({
    status: "ready",
    leaseUntil: 0,
    refreshInFlight: false,
  });
});

it("pages through a long Monzo history across runs", async () => {
  const f = await monzoAnalysisFixture();
  f.monzoProvider.transactions.mockImplementation(async (_token, _account, since) => {
    const index = since.startsWith("tx_") ? Number(since.slice(3)) + 1 : 1;
    return { results: [monzoTransaction(`tx_${index}`)], next: index < 9 ? `tx_${index}` : null };
  });
  expect(await f.transactions.sync(f.owner)).toMatchObject({ backfilling: true, error: null });
  expect(f.monzoProvider.transactions).toHaveBeenCalledTimes(6);
  expect((await store.transactions.state(f.owner)).monzo?.accounts.acc?.next).toBe("tx_6");
  // A scheduled run carries on at once, whatever the polling interval.
  f.setTime("2026-09-28T12:01:00Z");
  expect(await f.transactions.sync(f.owner, true)).toMatchObject({ backfilling: false });
  expect((await store.transactions.list(f.owner, undefined, 100)).rows).toHaveLength(9);
  expect((await store.transactions.state(f.owner)).monzo).toMatchObject({
    polledAt: "2026-09-28T12:01:00.000Z",
    accounts: { acc: { backfillDone: true, lastCompletedAt: "2026-09-28T12:00:00.000Z" } },
  });
});

it("stores a transaction once when Monzo and Endute both report it", async () => {
  const endute = await enduteFixture();
  const f = await monzoAnalysisFixture(endute);
  const fromEndute = (index: number, upstream: string) => ({
    ...enduteTransaction(index),
    upstream_transaction_id: upstream,
  });
  f.enduteProvider.transactions.mockResolvedValue({
    results: [fromEndute(1, "tx_A"), fromEndute(2, "tx_B")],
    next: null,
  });
  // Rows from before aliases were kept have none: import with no Monzo feed, then drop them.
  const { EnduteTransactionsService } = await import("../application/endute-transactions");
  await new EnduteTransactionsService(
    store,
    f.enduteProvider,
    endute.cipher,
    () => new Date("2026-09-28T11:00:00Z"),
  ).sync(f.owner);
  const { DeleteCommand } = await import("@aws-sdk/lib-dynamodb");
  for (const alias of ["tx_a", "tx_b"])
    await client.send(
      new DeleteCommand({
        TableName: table,
        Key: { pk: `$wealth#owner_${f.owner}`, sk: `$transactionalias_1#alias_${alias}` },
      }),
    );
  expect(await store.transactions.aliases(f.owner, ["tx_A", "tx_B"])).toEqual(new Map());
  const kept = `endute-account#${enduteTransaction(2).id}`;
  await f.transactions.exclude(f.owner, {
    accountId: "endute-account",
    transactionId: enduteTransaction(2).id,
    excluded: true,
  });
  f.monzoProvider.transactions.mockResolvedValue({
    results: [
      monzoTransaction("tx_A", { amount: -1280 }),
      // Settled for a different sum than Endute last saw.
      monzoTransaction("tx_B", { amount: -1500 }),
      monzoTransaction("tx_C"),
    ],
    next: null,
  });
  expect((await f.transactions.sync(f.owner))?.error).toBeNull();
  const keys = async () =>
    (await store.transactions.list(f.owner, undefined, 100)).rows
      .map((row) => `${row.accountId}#${row.id}`)
      .sort();
  const expected = [`endute-account#${enduteTransaction(1).id}`, kept, "acc#tx_C"].sort();
  expect(await keys()).toEqual(expected);
  expect((await store.transactions.state(f.owner)).aliases).toEqual({ cursor: null, done: true });
  const rows = (await store.transactions.list(f.owner, undefined, 100)).rows;
  expect(rows.find((row) => row.upstream_transaction_id === "tx_A")?.amount).toBe("-12.80");
  expect(rows.find((row) => row.upstream_transaction_id === "tx_B")).toMatchObject({
    accountId: "endute-account",
    amount: "-15.00",
    description: "Transaction 2",
  });
  expect((await store.transactions.identities(f.owner, [kept])).get(kept)?.excluded).toBe(true);
  // The other way round: Endute later reports a transaction Monzo stored first.
  f.enduteProvider.transactions.mockResolvedValue({
    results: [fromEndute(1, "tx_A"), fromEndute(2, "tx_B"), fromEndute(3, "tx_C")],
    next: null,
  });
  f.setTime("2026-09-28T12:30:00Z");
  expect((await f.transactions.sync(f.owner))?.error).toBeNull();
  expect(await keys()).toEqual(expected);
  // Monzo is read after Endute, so the bank's own figure for tx_B is the one left standing.
  expect(
    (await store.transactions.list(f.owner, undefined, 100)).rows.find(
      (row) => row.upstream_transaction_id === "tx_B",
    )?.amount,
  ).toBe("-15.00");
});

it("serves the ledger several stored pages at a time, newest first and each entry once", async () => {
  const f = await analysisFixture();
  const day = (index: number) => `2026-09-${String(1 + (index % 28)).padStart(2, "0")}`;
  f.transactionProvider.transactions.mockResolvedValue({
    results: Array.from({ length: 2100 }, (_, i) => enduteTransaction(i + 1, day(i))),
    next: null,
  });
  await f.transactions.sync(f.owner);
  const { CategorisationService } = await import("../application/categorisation");
  const service = new CategorisationService(
    store,
    {
      submit: async () => "",
      get: async () => ({ name: "", done: false, failed: false, results: new Map() }),
      find: async () => null,
    },
    false,
  );
  const range = { from: "2026-09-01", to: "2026-09-30" };
  const first = await service.ledger(f.owner, range);
  expect(first.entries).toHaveLength(2000);
  const second = await service.ledger(f.owner, range, first.nextCursor!);
  expect(second.entries).toHaveLength(100);
  expect(second.nextCursor).toBeNull();
  const entries = [...first.entries, ...second.entries];
  expect(new Set(entries.map((entry) => entry.key)).size).toBe(2100);
  expect(entries.map((entry) => entry.date)).toEqual(
    entries.map((entry) => entry.date).sort((a, b) => b.localeCompare(a)),
  );
}, 60000);

it("keeps an owner with only an investment connection on the schedule and reads it there", async () => {
  const { ConnectionService } = await import("../application/connection-service");
  const { EnduteTransactionsService } = await import("../application/endute-transactions");
  const { ScheduledBalances } = await import("../application/balance-refresh");
  const { WealthService } = await import("../application/wealth-service");
  const { LocalCredentialCipher } = await import("../auth/encryption");
  const owner = randomUUID();
  const cipher = new LocalCredentialCipher(Buffer.alloc(32, 6).toString("base64"));
  let total = 50000;
  let time = new Date("2026-09-28T12:00:00Z");
  const provider: import("../integrations/trading212").InvestmentProvider = {
    value: async () => ({
      providerId: "212-scheduled",
      total: pence(total),
      cash: pence(10000),
      positions: [],
      fetchedAt: time.toISOString(),
    }),
    transactions: async () => ({ events: [], nextPage: null }),
    dividends: async () => ({ events: [], nextPage: null }),
  };
  const connections = new ConnectionService(store, provider, cipher, () => time);
  const none = async (): Promise<never> => {
    throw new Error("No bank is connected.");
  };
  const transactions = new EnduteTransactionsService(
    store,
    { accounts: none, transactions: none },
    cipher,
  );
  const unused = { refresh: none, poll: none };
  const balances = new ScheduledBalances(store, unused, unused, connections, () => time);
  const wealth = new WealthService(store);
  expect((await store.transactions.jobs()).owners).not.toContain(owner);
  const connection = await connections.connect(owner, {
    name: "ISA",
    accountType: "isa",
    apiKey: "key",
    apiSecret: "secret",
  });
  await wealth.bootstrap(owner);
  expect((await store.transactions.jobs()).owners).toContain(owner);
  // There is no bank to import from, and that no longer takes the owner off the schedule.
  expect(await transactions.sync(owner, true)).toBeNull();
  expect((await store.transactions.jobs()).owners).toContain(owner);
  total = 51000;
  time = new Date("2026-09-28T12:05:00Z");
  await balances.run(owner);
  expect((await store.connections.get(owner, connection.id))?.data.valuation.total).toBe(50000);
  time = new Date("2026-09-28T12:15:00Z");
  await balances.run(owner);
  expect((await store.connections.get(owner, connection.id))?.data.valuation).toMatchObject({
    total: 51000,
    fetchedAt: "2026-09-28T12:15:00.000Z",
  });
  await connections.disconnect(owner, connection.id, connection.version + 1);
  expect(await transactions.sync(owner, true)).toBeNull();
  expect((await store.transactions.jobs()).owners).not.toContain(owner);
});

it("backs off a rate-limited Monzo without holding up Endute, and stops when disconnected", async () => {
  const endute = await enduteFixture();
  const f = await monzoAnalysisFixture(endute);
  const { MonzoError } = await import("../integrations/monzo");
  f.enduteProvider.transactions.mockResolvedValue({ results: [enduteTransaction(1)], next: null });
  f.monzoProvider.transactions.mockRejectedValueOnce(
    new MonzoError("Monzo is rate limiting requests. Wait before retrying.", "rate-limit", 120),
  );
  expect(await f.transactions.sync(f.owner)).toMatchObject({
    error: "Monzo is rate limiting requests. Wait before retrying.",
    retryAt: null,
  });
  expect((await store.transactions.state(f.owner)).monzo?.retryAt).toBe("2026-09-28T12:02:00.000Z");
  expect((await store.transactions.list(f.owner)).rows).toHaveLength(1);
  f.setTime("2026-09-28T12:01:00Z");
  await f.transactions.sync(f.owner);
  expect(f.monzoProvider.transactions).toHaveBeenCalledTimes(1);
  f.setTime("2026-09-28T12:03:00Z");
  expect((await f.transactions.sync(f.owner))?.error).toBeNull();
  expect((await store.transactions.list(f.owner)).rows).toHaveLength(2);
  const bank = (await store.banks.get(f.owner, f.bankId))!;
  await f.service.disconnect(f.owner, f.bankId, bank.version);
  f.setTime("2026-09-28T13:00:00Z");
  await f.transactions.sync(f.owner);
  expect(f.monzoProvider.transactions).toHaveBeenCalledTimes(2);
  expect((await store.transactions.state(f.owner)).monzo).toBeUndefined();
  await endute.service.disconnect(
    f.owner,
    "endute",
    (await store.banks.get(f.owner, "endute"))!.version,
  );
  await expect(f.transactions.list(f.owner)).rejects.toThrow("Connect Monzo or Endute");
});
