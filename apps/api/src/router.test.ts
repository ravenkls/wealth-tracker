import type { AccessTokenService } from "./auth/access-tokens";
import type { WealthService } from "./application/wealth-service";
import type { ConnectionService } from "./application/connection-service";
import type { SnapshotService } from "./application/snapshot-service";
import type { InsightsService } from "./application/insights-service";
import { expect, it, vi } from "vitest";
import { createRouter } from "./router";
import { readLocalConfig } from "./local/config";
import { createLocalDatabase } from "./local/database";

it("reports database unavailability without pretending the stack is ready", async () => {
  const caller = createRouter({
    ...mockServices(),
    isDatabaseReady: async () => false,
  }).createCaller({
    user: null,
    trustedOrigin: true,
  });
  expect(await caller.health()).toEqual({ api: "ready", database: "unavailable" });
});
it("reports a ready database", async () => {
  const caller = createRouter({
    ...mockServices(),
    isDatabaseReady: async () => true,
  }).createCaller({
    user: null,
    trustedOrigin: true,
  });
  expect(await caller.health()).toEqual({ api: "ready", database: "ready" });
});
it("refuses production and nonlocal database endpoints", () => {
  expect(() => readLocalConfig({ NODE_ENV: "production" })).toThrow("cannot run in production");
  expect(() => createLocalDatabase("https://dynamodb.eu-west-2.amazonaws.com")).toThrow(
    "loopback HTTP endpoint",
  );
  expect(() => readLocalConfig({ API_PORT: "invalid" })).toThrow("API_PORT");
});

function mockServices() {
  return {
    wealth: {
      appearance: vi.fn<WealthService["appearance"]>(),
      saveAppearance: vi.fn<WealthService["saveAppearance"]>(),
      saveOverview: vi.fn<WealthService["saveOverview"]>(),
      saveInvestmentTypes: vi.fn<WealthService["saveInvestmentTypes"]>(),
      bootstrap: vi.fn<WealthService["bootstrap"]>(),
      savePreferences: vi.fn<WealthService["savePreferences"]>(),
      saveAccount: vi.fn<WealthService["saveAccount"]>(),
      renameAccount: vi.fn<WealthService["renameAccount"]>(),
      saveBudget: vi.fn<WealthService["saveBudget"]>(),
      revisions: vi.fn<WealthService["revisions"]>(),
    },
    connections: {
      setDisplayMode: vi.fn<ConnectionService["setDisplayMode"]>(),
      connect: vi.fn<ConnectionService["connect"]>(),
      disconnect: vi.fn<ConnectionService["disconnect"]>(),
      refreshValue: vi.fn<ConnectionService["refreshValue"]>(),
      restartHistory: vi.fn<ConnectionService["restartHistory"]>(),
      advanceHistory: vi.fn<ConnectionService["advanceHistory"]>(),
    },
    snapshots: {
      record: vi.fn<SnapshotService["record"]>(),
      historical: vi.fn<SnapshotService["historical"]>(),
      inlineCorrect: vi.fn<SnapshotService["inlineCorrect"]>(),
      correct: vi.fn<SnapshotService["correct"]>(),
    },
  };
}
it("rejects unauthenticated private reads", async () => {
  const caller = createRouter({
    ...mockServices(),
    isDatabaseReady: async () => true,
  }).createCaller({ user: null, trustedOrigin: true });
  await expect(caller.bootstrap()).rejects.toThrow("Sign in");
});
it("rejects cross-origin mutations before touching records", async () => {
  const services = mockServices();
  const caller = createRouter({ ...services, isDatabaseReady: async () => true }).createCaller({
    user: { userId: "user", profile: { name: "User", email: "user@example.test" } },
    trustedOrigin: false,
  });
  await expect(
    caller.accounts.save({
      id: "d287475a-ad26-42f5-bbef-59668b38c78f",
      name: "Cash",
      kind: "cash",
      archived: false,
      expectedVersion: 0,
    }),
  ).rejects.toThrow("origin");
  expect(services.wealth.saveAccount).not.toHaveBeenCalled();
});

it("protects appearance preferences and validates theme choices", async () => {
  const services = mockServices();
  const router = createRouter({ ...services, isDatabaseReady: async () => true });
  const anonymous = router.createCaller({ user: null, trustedOrigin: true });
  await expect(anonymous.appearance.get()).rejects.toThrow("Sign in");
  await expect(anonymous.appearance.save({ mode: "light", expectedVersion: 0 })).rejects.toThrow(
    "Sign in",
  );
  const user = { userId: "theme-user", profile: { name: "User", email: "user@example.test" } };
  const untrusted = router.createCaller({ user, trustedOrigin: false });
  await expect(untrusted.appearance.save({ mode: "light", expectedVersion: 0 })).rejects.toThrow(
    "origin",
  );
  const caller = router.createCaller({ user, trustedOrigin: true });
  await expect(
    caller.appearance.save({ mode: "system" as "light", expectedVersion: 0 }),
  ).rejects.toThrow("Invalid option");
  expect(services.wealth.saveAppearance).not.toHaveBeenCalled();
  services.wealth.saveAppearance.mockResolvedValue({ mode: "light", version: 1 });
  expect(await caller.appearance.save({ mode: "light", expectedVersion: 0 })).toEqual({
    mode: "light",
    version: 1,
  });
  expect(services.wealth.saveAppearance).toHaveBeenCalledWith("theme-user", "light", 0);
});

it("saves chosen investment types and refuses ones it does not know", async () => {
  const services = mockServices();
  const user = { userId: "types-user", profile: { name: "User", email: "user@example.test" } };
  const caller = createRouter({ ...services, isDatabaseReady: async () => true }).createCaller({
    user,
    trustedOrigin: true,
  });
  await expect(
    caller.investments.saveTypes({ types: { VWRP: "equity" as "shares" }, expectedVersion: 0 }),
  ).rejects.toThrow("Invalid option");
  expect(services.wealth.saveInvestmentTypes).not.toHaveBeenCalled();
  services.wealth.saveInvestmentTypes.mockResolvedValue({ types: { VWRP: "bonds" }, version: 1 });
  expect(
    await caller.investments.saveTypes({ types: { VWRP: "bonds" }, expectedVersion: 0 }),
  ).toEqual({ types: { VWRP: "bonds" }, version: 1 });
  expect(services.wealth.saveInvestmentTypes).toHaveBeenCalledWith(
    "types-user",
    { VWRP: "bonds" },
    0,
  );
});
it("protects overview settings and validates net-worth asset choices", async () => {
  const services = mockServices();
  const router = createRouter({ ...services, isDatabaseReady: async () => true });
  const user = { userId: "overview-user", profile: { name: "User", email: "user@example.test" } };
  await expect(
    router
      .createCaller({ user: null, trustedOrigin: true })
      .overview.save({ netWorthAssets: ["cash"] }),
  ).rejects.toThrow("Sign in");
  await expect(
    router.createCaller({ user, trustedOrigin: false }).overview.save({ netWorthAssets: ["cash"] }),
  ).rejects.toThrow("origin");
  const caller = router.createCaller({ user, trustedOrigin: true });
  for (const [netWorthAssets, message] of [
    [[], "Too small"],
    [["cash", "cash"], "Choose each asset once"],
    [["property"], "Invalid option"],
  ] as const)
    await expect(
      caller.overview.save({ netWorthAssets: [...netWorthAssets] as never }),
    ).rejects.toThrow(message);
  expect(services.wealth.saveOverview).not.toHaveBeenCalled();
  services.wealth.saveOverview.mockResolvedValue({ netWorthAssets: ["cash", "pensions"] });
  await caller.overview.save({ netWorthAssets: ["cash", "pensions"] });
  expect(services.wealth.saveOverview).toHaveBeenCalledWith("overview-user", {
    netWorthAssets: ["cash", "pensions"],
  });
  await caller.overview.save({ netWorthAssets: ["cash"], subtractCommitted: true });
  expect(services.wealth.saveOverview).toHaveBeenLastCalledWith("overview-user", {
    netWorthAssets: ["cash"],
    subtractCommitted: true,
  });
});

it("protects Endute mutations and accepts only the single-key credential contract", async () => {
  const endute = {
    connect: vi.fn<import("./application/endute-service").EnduteService["connect"]>(),
    refresh: vi.fn<import("./application/endute-service").EnduteService["refresh"]>(),
    select: vi.fn<import("./application/endute-service").EnduteService["select"]>(),
    disconnect: vi.fn<import("./application/endute-service").EnduteService["disconnect"]>(),
  };
  const app = createRouter({ ...mockServices(), endute, isDatabaseReady: async () => true });
  const key = `edk_12345678_${"a".repeat(43)}`;
  const input = { apiKey: key, expectedVersion: 0 };
  const user = { userId: "user", profile: { name: "User", email: "user@example.test" } };
  await expect(
    app.createCaller({ user: null, trustedOrigin: true }).endute.connect(input),
  ).rejects.toThrow("Sign in");
  await expect(
    app.createCaller({ user, trustedOrigin: false }).endute.connect(input),
  ).rejects.toThrow("origin");
  const caller = app.createCaller({ user, trustedOrigin: true });
  await expect(caller.endute.connect({ ...input, apiKey: "bad" })).rejects.toThrow("valid Endute");
  expect(endute.connect).not.toHaveBeenCalled();
  await caller.endute.connect(input);
  expect(endute.connect).toHaveBeenCalledWith("user", input);
  const { EnduteError } = await import("./integrations/endute");
  endute.refresh.mockRejectedValueOnce(new EnduteError("Wait before retrying", "throttled", 42));
  await expect(caller.endute.refresh({ id: "endute" })).rejects.toMatchObject({
    code: "TOO_MANY_REQUESTS",
  });
});

it("guards Analysis reads and refreshes and keeps pagination scoped to the signed-in user", async () => {
  const analysis = {
    status:
      vi.fn<import("./application/endute-transactions").EnduteTransactionsService["status"]>(),
    list: vi.fn<import("./application/endute-transactions").EnduteTransactionsService["list"]>(
      async () => ({ rows: [], nextCursor: null }),
    ),
    sync: vi.fn<import("./application/endute-transactions").EnduteTransactionsService["sync"]>(),
    exclude:
      vi.fn<import("./application/endute-transactions").EnduteTransactionsService["exclude"]>(),
  };
  const app = createRouter({ ...mockServices(), analysis, isDatabaseReady: async () => true });
  const user = { userId: "owner", profile: { name: "User", email: "user@example.test" } };
  await expect(
    app.createCaller({ user: null, trustedOrigin: true }).analysis.transactions({}),
  ).rejects.toThrow("Sign in");
  await expect(app.createCaller({ user, trustedOrigin: false }).analysis.refresh()).rejects.toThrow(
    "origin",
  );
  expect(analysis.list).not.toHaveBeenCalled();
  expect(analysis.sync).not.toHaveBeenCalled();
  const caller = app.createCaller({ user, trustedOrigin: true });
  await caller.analysis.transactions({ cursor: "page" });
  expect(analysis.list).toHaveBeenCalledWith("owner", "page", undefined);
  await caller.analysis.transactions({ from: "2026-09-01", to: "2026-09-30" });
  expect(analysis.list).toHaveBeenLastCalledWith("owner", undefined, {
    from: "2026-09-01",
    to: "2026-09-30",
  });
  await expect(caller.analysis.transactions({ from: "2026-09-01" })).rejects.toThrow(
    "Choose a date range",
  );
  await expect(caller.analysis.ledger({ from: "2026-10-01", to: "2026-09-01" })).rejects.toThrow(
    "Choose a date range",
  );
  await expect(
    app
      .createCaller({ user: null, trustedOrigin: true })
      .analysis.ledger({ from: "2026-09-01", to: "2026-09-30" }),
  ).rejects.toThrow("Sign in");
  await caller.analysis.refresh();
  expect(analysis.sync).toHaveBeenCalledWith("owner");
  // Monzo's IDs are not UUIDs, and no ID may carry the separator a stored key is built with.
  const monzo = {
    accountId: "acc_00009237aqC8c5umZmrRdh",
    transactionId: "tx_00008zIcpb1TB4yeIFXMzx",
  };
  await caller.analysis.exclude({ ...monzo, excluded: true });
  expect(analysis.exclude).toHaveBeenCalledWith("owner", { ...monzo, excluded: true });
  await expect(
    caller.analysis.exclude({ ...monzo, transactionId: "tx_1#other", excluded: true }),
  ).rejects.toThrow("transactionId");
  expect(analysis.exclude).toHaveBeenCalledTimes(1);
});
it("manages access tokens only for a signed-in session on the app origin", async () => {
  const tokens = {
    list: vi.fn<AccessTokenService["list"]>(),
    create: vi.fn<AccessTokenService["create"]>(),
    revoke: vi.fn<AccessTokenService["revoke"]>(),
  };
  tokens.create.mockResolvedValue({
    id: "id",
    name: "Claude",
    scope: "read",
    createdAt: "2026-12-01T00:00:00.000Z",
    token: "wealth_secret",
  });
  const router = createRouter({ ...mockServices(), tokens, isDatabaseReady: async () => true });
  const user = { userId: "token-user", profile: { name: "User", email: "user@example.test" } };
  await expect(
    router.createCaller({ user: null, trustedOrigin: true }).tokens.list(),
  ).rejects.toThrow("Sign in");
  await expect(
    router
      .createCaller({ user, trustedOrigin: false })
      .tokens.create({ name: "Claude", scope: "read" }),
  ).rejects.toThrow("origin");
  const caller = router.createCaller({ user, trustedOrigin: true });
  await expect(caller.tokens.create({ name: " ", scope: "read" })).rejects.toThrow("Too small");
  await expect(caller.tokens.create({ name: "Claude", scope: "admin" as never })).rejects.toThrow(
    "Invalid option",
  );
  expect(tokens.create).not.toHaveBeenCalled();
  expect((await caller.tokens.create({ name: " Claude ", scope: "read" })).token).toBe(
    "wealth_secret",
  );
  expect(tokens.create).toHaveBeenCalledWith("token-user", { name: "Claude", scope: "read" });
});

it("serves generated insights and writes new ones on request or when a snapshot is recorded", async () => {
  const services = mockServices();
  const state = {
    configured: true,
    status: "generating" as const,
    insights: null,
    generatedAt: null,
    month: null,
    model: null,
    usage: null,
    progress: null,
    error: null,
  };
  const insights = {
    get: vi.fn<InsightsService["get"]>(async () => ({ ...state, status: "idle" })),
    request: vi.fn<InsightsService["request"]>(async () => state),
  };
  const router = createRouter({ ...services, insights, isDatabaseReady: async () => true });
  const user = { userId: "insights-user", profile: { name: "User", email: "user@example.test" } };
  await expect(
    router.createCaller({ user: null, trustedOrigin: true }).insights.get(),
  ).rejects.toThrow("Sign in");
  await expect(
    router.createCaller({ user, trustedOrigin: false }).insights.regenerate(),
  ).rejects.toThrow("origin");
  const caller = router.createCaller({ user, trustedOrigin: true });
  expect((await caller.insights.get()).status).toBe("idle");
  expect((await caller.insights.regenerate()).status).toBe("generating");
  expect(insights.request).toHaveBeenCalledWith("insights-user", "manual");

  const input = {
    month: "2026-12",
    balances: [],
    notes: "",
    periodIncome: null,
    cashPensionContributions: null,
    expectedVersion: 0,
    replaceConfirmed: false,
    operationId: "d287475a-ad26-42f5-bbef-59668b38c78f",
  };
  const saved = { month: "2026-12", version: 1 } as Awaited<ReturnType<SnapshotService["record"]>>;
  services.snapshots.record.mockResolvedValue(saved);
  expect(await caller.snapshots.record(input as never)).toBe(saved);
  expect(insights.request).toHaveBeenLastCalledWith("insights-user", "snapshot");
  // A snapshot is saved even when its insights cannot be queued, and one that fails queues none.
  insights.request.mockRejectedValueOnce(new Error("no worker"));
  expect(await caller.snapshots.record(input as never)).toBe(saved);
  insights.request.mockClear();
  services.snapshots.record.mockRejectedValueOnce(new Error("provider down"));
  await expect(caller.snapshots.record(input as never)).rejects.toThrow("could not be completed");
  expect(insights.request).not.toHaveBeenCalled();
  // Without the service the app still works; only these procedures refuse.
  const bare = createRouter({ ...services, isDatabaseReady: async () => true }).createCaller({
    user,
    trustedOrigin: true,
  });
  await expect(bare.insights.get()).rejects.toThrow("Insights are unavailable");
  expect(await bare.snapshots.record(input as never)).toBe(saved);
});
