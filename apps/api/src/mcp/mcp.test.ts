import { expect, it, vi } from "vitest";
import {
  AccessTokenService,
  type AccessGrant,
  type AccessTokenStore,
  type StoredAccessToken,
} from "../auth/access-tokens";
import { InputError } from "../application/snapshot-service";
import { ConflictError } from "../storage/errors";
import { createMcpRequestHandler } from "./request";
import type { McpServices } from "./server";

type Wealth = McpServices["wealth"];
type Snapshots = McpServices["snapshots"];

class MemoryStore implements AccessTokenStore {
  readonly records = new Map<string, StoredAccessToken[]>();
  readonly grants = new Map<string, AccessGrant>();
  async list(userId: string) {
    return [...(this.records.get(userId) ?? [])];
  }
  async save(userId: string, record: StoredAccessToken) {
    this.records.set(userId, [...(this.records.get(userId) ?? []), record]);
    this.grants.set(record.tokenHash, { tokenHash: record.tokenHash, userId, scope: record.scope });
  }
  async remove(userId: string, record: StoredAccessToken) {
    this.grants.delete(record.tokenHash);
    this.records.set(
      userId,
      (this.records.get(userId) ?? []).filter((item) => item.id !== record.id),
    );
  }
  async grant(tokenHash: string) {
    return this.grants.get(tokenHash) ?? null;
  }
  async touch(tokenHash: string, at: string) {
    const grant = this.grants.get(tokenHash);
    if (grant) grant.lastUsedAt = at;
  }
}
function setup() {
  const store = new MemoryStore();
  let now = new Date("2026-12-01T10:00:00Z");
  const tokens = new AccessTokenService(store, () => now);
  const services = {
    wealth: {
      bootstrap: vi.fn<Wealth["bootstrap"]>(),
      saveAccount: vi.fn<Wealth["saveAccount"]>(),
      saveBudget: vi.fn<Wealth["saveBudget"]>(),
      revisions: vi.fn<Wealth["revisions"]>(),
    },
    snapshots: {
      record: vi.fn<Snapshots["record"]>(),
      historical: vi.fn<Snapshots["historical"]>(),
      correct: vi.fn<Snapshots["correct"]>(),
      inlineCorrect: vi.fn<Snapshots["inlineCorrect"]>(),
    },
  };
  services.wealth.bootstrap.mockResolvedValue({
    accounts: [{ id: "a", name: "Current", kind: "cash", version: 3 }],
    connections: [],
    bankConnections: [],
    snapshots: [
      { month: "2026-10", total: 100 },
      { month: "2026-11", total: 200 },
    ],
    metrics: [{ month: "2026-10" }, { month: "2026-11" }],
    budget: null,
    budgetSummary: null,
    budgetTargets: [],
    projections: null,
  } as never);
  services.wealth.saveAccount.mockImplementation(async (_owner, input) => input as never);
  const handle = createMcpRequestHandler(services as unknown as McpServices, tokens);
  const call = async (token: string | null, method: string, params: object = {}) => {
    const response = await handle(
      new Request("https://wealth.example/mcp", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          accept: "application/json, text/event-stream",
          ...(token ? { authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
      }),
    );
    return response!;
  };
  const tool = async (token: string, name: string, args: object = {}) => {
    const body = (await (await call(token, "tools/call", { name, arguments: args })).json()) as {
      result?: { isError?: boolean; content: { text: string }[] };
      error?: { message: string };
    };
    return body;
  };
  return {
    store,
    tokens,
    services,
    handle,
    call,
    tool,
    advance: (ms: number) => (now = new Date(now.getTime() + ms)),
  };
}
const account = {
  id: "0b0e7c0e-6f0a-4a57-9d0e-3c1f1f6f2a11",
  name: "Savings",
  kind: "cash",
  archived: false,
  workingBalance: 12345,
  expectedVersion: 0,
};

it("ignores other paths and refuses requests without a valid token", async () => {
  const { handle, call, tokens } = setup();
  expect(await handle(new Request("https://wealth.example/api/trpc/health"))).toBeNull();
  expect((await handle(new Request("https://wealth.example/mcp")))!.status).toBe(405);
  for (const token of [null, "nonsense", `wealth_${"a".repeat(43)}`]) {
    const response = await call(token, "tools/list");
    expect(response.status).toBe(401);
    expect(response.headers.get("www-authenticate")).toContain("Bearer");
  }
  const created = await tokens.create("user", { name: "Claude", scope: "read" });
  await tokens.revoke("user", created.id);
  expect((await call(created.token, "tools/list")).status).toBe(401);
});

it("answers the initialize handshake statelessly with plain JSON", async () => {
  const { call, tokens } = setup();
  const { token } = await tokens.create("user", { name: "Claude", scope: "read" });
  const response = await call(token, "initialize", {
    protocolVersion: "2025-06-18",
    capabilities: {},
    clientInfo: { name: "test", version: "1" },
  });
  expect(response.status).toBe(200);
  expect(response.headers.get("content-type")).toContain("application/json");
  expect(response.headers.get("mcp-session-id")).toBeNull();
  const body = (await response.json()) as { result: { serverInfo: { name: string } } };
  expect(body.result.serverInfo.name).toBe("wealth-tracker");
});

it("offers write tools only to write tokens and publishes object input schemas", async () => {
  const { call, tokens } = setup();
  const names = async (scope: "read" | "write") => {
    const { token } = await tokens.create("user", { name: scope, scope });
    const body = (await (await call(token, "tools/list")).json()) as {
      result: { tools: { name: string; inputSchema: { type: string } }[] };
    };
    for (const tool of body.result.tools) expect(tool.inputSchema.type).toBe("object");
    return body.result.tools.map((tool) => tool.name);
  };
  const readable = await names("read");
  expect(readable).toEqual([
    "get_overview",
    "get_history",
    "get_snapshot_revisions",
    "get_budget",
    "list_transactions",
    "get_categories",
    "list_rules",
  ]);
  const writable = await names("write");
  expect(writable.slice(0, readable.length)).toEqual(readable);
  expect(writable.slice(readable.length)).toEqual([
    "save_account",
    "save_budget",
    "record_snapshot",
    "record_historical_snapshot",
    "correct_snapshot",
    "correct_snapshot_field",
    "set_transaction_category",
    "set_transaction_excluded",
    "save_rule",
    "delete_rule",
  ]);
});

it("scopes every call to the token's owner", async () => {
  const { tool, tokens, services } = setup();
  const { token } = await tokens.create("owner-1", { name: "Claude", scope: "write" });
  const history = await tool(token, "get_history", { from: "2026-11" });
  expect(JSON.parse(history.result!.content[0]!.text)).toEqual({
    snapshots: [{ month: "2026-11", total: 200 }],
    metrics: [{ month: "2026-11" }],
  });
  expect(services.wealth.bootstrap).toHaveBeenCalledWith("owner-1");
  await tool(token, "save_account", account);
  expect(services.wealth.saveAccount).toHaveBeenCalledWith("owner-1", account);
});

it("refuses writes from a read token and rejects invalid input before touching records", async () => {
  const { tool, tokens, services } = setup();
  const reader = await tokens.create("user", { name: "Reader", scope: "read" });
  const refused = await tool(reader.token, "save_account", account);
  expect(refused.result?.isError ?? !!refused.error).toBe(true);
  const writer = await tokens.create("user", { name: "Writer", scope: "write" });
  const invalid = await tool(writer.token, "save_account", { ...account, workingBalance: 1.5 });
  expect(invalid.result?.isError ?? !!invalid.error).toBe(true);
  expect(services.wealth.saveAccount).not.toHaveBeenCalled();
});

it("reports conflicts and input errors without leaking unexpected failures", async () => {
  const { tool, tokens, services } = setup();
  const { token } = await tokens.create("user", { name: "Claude", scope: "write" });
  services.wealth.saveAccount.mockRejectedValueOnce(new ConflictError());
  const conflict = await tool(token, "save_account", account);
  expect(conflict.result).toMatchObject({ isError: true });
  expect(conflict.result!.content[0]!.text).toContain("Read it again");
  services.wealth.saveAccount.mockRejectedValueOnce(new InputError("Account is synced."));
  expect((await tool(token, "save_account", account)).result!.content[0]!.text).toBe(
    "Account is synced.",
  );
  services.wealth.saveAccount.mockRejectedValueOnce(new Error("dynamo secret detail"));
  expect((await tool(token, "save_account", account)).result!.content[0]!.text).not.toContain(
    "secret",
  );
  const unavailable = await tool(token, "get_categories");
  expect(unavailable.result!.content[0]!.text).toBe("Categorisation is unavailable.");
});

it("stores only a hash, limits active tokens and records use at most hourly", async () => {
  const { tokens, store, advance } = setup();
  const created = await tokens.create("user", { name: "Claude", scope: "read" });
  expect(created.token).toMatch(/^wealth_[A-Za-z0-9_-]{43}$/);
  expect(JSON.stringify([...store.records.values(), ...store.grants.values()])).not.toContain(
    created.token,
  );
  expect(await tokens.list("user")).toEqual([
    {
      id: created.id,
      name: "Claude",
      scope: "read",
      createdAt: "2026-12-01T10:00:00.000Z",
      lastUsedAt: null,
    },
  ]);
  expect(await tokens.authenticate(created.token)).toEqual({ userId: "user", scope: "read" });
  advance(60_000);
  await tokens.authenticate(created.token);
  expect((await tokens.list("user"))[0]!.lastUsedAt).toBe("2026-12-01T10:00:00.000Z");
  advance(3_600_000);
  await tokens.authenticate(created.token);
  expect((await tokens.list("user"))[0]!.lastUsedAt).toBe("2026-12-01T11:01:00.000Z");
  await expect(tokens.revoke("someone-else", created.id)).rejects.toThrow("not found");
  for (let index = 1; index < 10; index++)
    await tokens.create("user", { name: `Token ${index}`, scope: "read" });
  await expect(tokens.create("user", { name: "One more", scope: "read" })).rejects.toThrow(
    "Up to 10",
  );
});
