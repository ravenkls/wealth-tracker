import { expect, it, vi } from "vitest";
import { MonzoClient } from "./monzo";

const credentials = { clientId: "client", clientSecret: "secret" };
const now = () => new Date("2026-09-28T12:00:00Z");
it("keeps secrets out of authorization URLs and encodes a session-bound state", () => {
  const url = new URL(
    new MonzoClient().authorizeUrl(
      credentials.clientId,
      "https://wealth.example/auth/monzo/callback",
      "unguessable-state",
    ),
  );
  expect(url.origin).toBe("https://auth.monzo.com");
  expect(url.searchParams.get("state")).toBe("unguessable-state");
  expect(url.searchParams.has("client_secret")).toBe(false);
});
it("exchanges and rotates tokens using confidential form requests", async () => {
  const fetcher = vi.fn<typeof fetch>().mockResolvedValue(
    Response.json({
      access_token: "new-access",
      refresh_token: "new-refresh",
      expires_in: 21600,
      token_type: "Bearer",
      user_id: "user",
    }),
  );
  const client = new MonzoClient(fetcher, now);
  expect(await client.refresh(credentials, "old-refresh")).toEqual({
    accessToken: "new-access",
    refreshToken: "new-refresh",
    expiresAt: "2026-09-28T18:00:00.000Z",
    userId: "user",
  });
  const [url, request] = fetcher.mock.calls[0]!;
  expect(String(url)).toBe("https://api.monzo.com/oauth2/token");
  expect(request?.method).toBe("POST");
  expect((request!.body as URLSearchParams).get("refresh_token")).toBe("old-refresh");
  expect(request?.redirect).toBe("error");
});
it("requires a refresh token rather than saving nonrenewable access", async () => {
  const fetcher = vi.fn<typeof fetch>().mockResolvedValue(
    Response.json({
      access_token: "access",
      expires_in: 21600,
      token_type: "Bearer",
      user_id: "user",
    }),
  );
  await expect(
    new MonzoClient(fetcher).exchange(credentials, "code", "https://wealth.example/callback"),
  ).rejects.toThrow("confidential");
});
it("uses main balance plus live pots once, excludes deleted pots and closed accounts, and preserves pence", async () => {
  const fetcher = vi.fn<typeof fetch>().mockImplementation(async (input) => {
    const url = new URL(String(input));
    if (url.pathname === "/accounts")
      return Response.json({
        accounts: [
          { id: "acc", description: "Personal", type: "uk_retail" },
          { id: "closed", description: "Closed", closed: true },
        ],
      });
    if (url.pathname === "/balance")
      return Response.json({ balance: -500, total_balance: 19500, currency: "GBP" });
    if (url.pathname === "/pots")
      return Response.json({
        pots: [
          { id: "live", name: "Savings", balance: 20000, currency: "GBP", deleted: false },
          { id: "deleted", name: "Old", balance: 10000, currency: "GBP", deleted: true },
        ],
      });
    throw new Error("Unexpected endpoint");
  });
  const result = await new MonzoClient(fetcher, now).value("access");
  expect(result.balances.map((balance) => [balance.id, balance.balance])).toEqual([
    ["acc", -500],
    ["live", 20000],
  ]);
  expect(result.balances.reduce((sum, balance) => sum + balance.balance, 0)).toBe(19500);
  expect(fetcher).toHaveBeenCalledTimes(3);
  for (const [, request] of fetcher.mock.calls) expect(request?.method).toBe("GET");
});
it.each([401, 403, 429, 500])(
  "returns safe errors for status %i without exposing response bodies",
  async (status) => {
    const client = new MonzoClient(
      vi
        .fn<typeof fetch>()
        .mockResolvedValue(new Response("sensitive provider detail", { status })),
    );
    const error = await client.value("private-token").catch((error: unknown) => error);
    expect(error).toBeInstanceOf(Error);
    expect(String(error)).not.toContain("sensitive");
    expect(String(error)).not.toContain("private-token");
  },
);
it("rejects missing balance data rather than treating it as zero", async () => {
  const fetcher = vi
    .fn<typeof fetch>()
    .mockImplementation(async (input) =>
      new URL(String(input)).pathname === "/accounts"
        ? Response.json({ accounts: [{ id: "acc", description: "Personal" }] })
        : Response.json({}),
    );
  await expect(new MonzoClient(fetcher).value("token")).rejects.toThrow("incomplete balances");
});

it("includes business and Flex with clear names and debt classification, without querying Flex pots or backing loans", async () => {
  const fetcher = vi.fn<typeof fetch>().mockImplementation(async (input) => {
    const url = new URL(String(input));
    if (url.pathname === "/accounts")
      return Response.json({
        accounts: [
          {
            id: "personal",
            description: "user_private-identifier",
            type: "uk_retail",
            closed: false,
          },
          {
            id: "business",
            description: "business_private-identifier",
            type: "uk_business",
            closed: false,
          },
          {
            id: "flex",
            description: "monzoflex_private-identifier",
            type: "uk_monzo_flex",
            closed: false,
          },
          {
            id: "backing",
            description: "Backing loan",
            type: "uk_monzo_flex_backing_loan",
            closed: false,
          },
          { id: "loan", description: "Loan", type: "uk_loan", closed: false },
          { id: "rewards", description: "Rewards", type: "uk_rewards", closed: false },
          { id: "closed-business", description: "Closed", type: "uk_business", closed: true },
        ],
      });
    if (url.pathname === "/balance") {
      const id = url.searchParams.get("account_id");
      if (!["personal", "business", "flex"].includes(id!))
        throw new Error("Unexpected balance request");
      return Response.json({ balance: id === "flex" ? -12000 : 35589, currency: "GBP" });
    }
    if (url.pathname === "/pots") {
      if (url.searchParams.get("current_account_id") === "flex")
        throw new Error("Flex has no pots");
      return Response.json({ pots: [] });
    }
    throw new Error("Unexpected endpoint");
  });
  const value = await new MonzoClient(fetcher, now).value("access");
  expect(value.balances).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ id: "personal", name: "Monzo current account", kind: "cash" }),
      expect.objectContaining({
        id: "business",
        name: "Monzo business account",
        kind: "cash",
        balance: 35589,
      }),
      expect.objectContaining({ id: "flex", name: "Monzo Flex", kind: "debt", balance: -12000 }),
    ]),
  );
  expect(value.balances).toHaveLength(3);
  expect(fetcher).toHaveBeenCalledTimes(6);
  expect(JSON.stringify(value)).not.toContain("private-identifier");
});
it("reads a transaction page oldest first, expanding merchants and flagging pots and declines", async () => {
  const fetcher = vi.fn<typeof fetch>().mockResolvedValue(
    Response.json({
      transactions: [
        {
          id: "tx_2",
          created: "2026-09-28T09:00:00.5Z",
          settled: "",
          amount: -10000,
          currency: "GBP",
          description: "pot_1",
          merchant: null,
          counterparty: {},
          metadata: { pot_id: "pot_1" },
          scheme: "uk_retail_pot",
        },
        {
          id: "tx_1",
          created: "2026-09-27T12:20:18Z",
          settled: "2026-09-28T12:20:18Z",
          amount: -510,
          currency: "GBP",
          description: "THE DE BEAUVOIR DELI C LONDON        GBR",
          merchant: { id: "merch_1", name: " The De Beauvoir Deli Co. " },
          category: "eating_out",
          notes: "ignored",
        },
        {
          id: "tx_3",
          created: "2026-09-28T10:00:00Z",
          amount: -2000,
          currency: "GBP",
          merchant: "merch_2",
          counterparty: { name: "A Friend" },
          decline_reason: "INSUFFICIENT_FUNDS",
        },
      ],
    }),
  );
  const page = await new MonzoClient(fetcher).transactions(
    "access",
    "acc",
    "2026-07-01T00:00:00.000Z",
  );
  const [url, request] = fetcher.mock.calls[0]!;
  expect(new URL(String(url)).searchParams.toString()).toBe(
    new URLSearchParams([
      ["account_id", "acc"],
      ["since", "2026-07-01T00:00:00.000Z"],
      ["limit", "100"],
      ["expand[]", "merchant"],
    ]).toString(),
  );
  expect(request?.headers).toMatchObject({ Authorization: "Bearer access" });
  expect(page.next).toBeNull();
  expect(page.results).toEqual([
    {
      id: "tx_1",
      created: "2026-09-27T12:20:18.000Z",
      settled: "2026-09-28T12:20:18.000Z",
      amount: -510,
      currency: "GBP",
      description: "THE DE BEAUVOIR DELI C LONDON        GBR",
      merchantName: "The De Beauvoir Deli Co.",
      counterpartyName: null,
      category: "eating_out",
      scheme: null,
      potId: null,
      declined: false,
    },
    expect.objectContaining({ id: "tx_2", settled: null, potId: "pot_1", merchantName: null }),
    expect.objectContaining({ id: "tx_3", counterpartyName: "A Friend", declined: true }),
  ]);
});
it("continues from the last transaction of a full page and rejects a page that goes nowhere", async () => {
  const full = (first: number) =>
    Response.json({
      transactions: Array.from({ length: 100 }, (_, index) => ({
        id: `tx_${String(first + index).padStart(4, "0")}`,
        created: new Date(Date.UTC(2026, 8, 1, 0, first + index)).toISOString(),
        amount: -100,
        currency: "GBP",
      })),
    });
  const fetcher = vi.fn<typeof fetch>().mockImplementation(async () => full(1));
  const client = new MonzoClient(fetcher);
  expect((await client.transactions("access", "acc", "2026-07-01T00:00:00Z")).next).toBe("tx_0100");
  await expect(client.transactions("access", "acc", "tx_0100")).rejects.toThrow("repeated");
  fetcher.mockResolvedValue(Response.json({ transactions: [{ id: "tx_1", amount: "1" }] }));
  await expect(client.transactions("access", "acc", "tx_0100")).rejects.toThrow("incomplete");
});
it("carries Monzo's Retry-After on a rate-limited request", async () => {
  const fetcher = vi
    .fn<typeof fetch>()
    .mockResolvedValueOnce(new Response(null, { status: 429, headers: { "Retry-After": "90" } }))
    .mockResolvedValueOnce(new Response(null, { status: 429 }));
  const client = new MonzoClient(fetcher);
  await expect(client.transactions("access", "acc", "tx_1")).rejects.toMatchObject({
    kind: "rate-limit",
    retryAfterSeconds: 90,
  });
  await expect(client.transactions("access", "acc", "tx_1")).rejects.toMatchObject({
    kind: "rate-limit",
    retryAfterSeconds: null,
  });
});
