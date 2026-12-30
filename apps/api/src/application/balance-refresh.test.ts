import type { BankConnection, Connection } from "@wealth/domain";
import { expect, it, vi } from "vitest";
import { ScheduledBalances } from "./balance-refresh";
import type { ConnectionService } from "./connection-service";
import type { EnduteService } from "./endute-service";
import type { MonzoService } from "./monzo-service";

const now = new Date("2026-12-30T12:00:00Z");
const minutesAgo = (minutes: number) => new Date(now.getTime() - minutes * 60000).toISOString();
function bank(patch: Partial<BankConnection>): { data: BankConnection } {
  return {
    data: {
      id: "monzo-1",
      provider: "monzo",
      version: 3,
      encryptedCredentials: "secret",
      disconnected: false,
      status: "ready",
      valuation: { balances: [], fetchedAt: minutesAgo(20) },
      error: null,
      leaseUntil: 0,
      refreshInFlight: false,
      ...patch,
    },
  };
}
const investment = (id: string, fetchedAt: string, patch: Partial<Connection> = {}) => ({
  data: {
    id,
    encryptedCredentials: "secret",
    disconnected: false,
    valuation: { fetchedAt },
    ...patch,
  } as Connection,
});
function fixture(banks: { data: BankConnection }[], connections: { data: Connection }[] = []) {
  const read = async () => ({}) as never;
  const monzo = { refresh: vi.fn<MonzoService["refresh"]>(read) };
  const endute = { poll: vi.fn<EnduteService["poll"]>(async () => null) };
  const investments = { refreshValue: vi.fn<ConnectionService["refreshValue"]>(read) };
  const store = {
    banks: { list: async () => banks },
    connections: { list: async () => connections },
  } as unknown as ConstructorParameters<typeof ScheduledBalances>[0];
  const balances = new ScheduledBalances(store, monzo, endute, investments, () => now);
  return { balances, monzo, endute, investments };
}

it("reads Endute every run, and Monzo and Trading 212 only once a quarter of an hour has passed", async () => {
  const f = fixture(
    [
      bank({
        id: "endute",
        provider: "endute",
        valuation: { balances: [], fetchedAt: now.toISOString() },
      }),
      bank({ id: "monzo-due" }),
      bank({ id: "monzo-recent", valuation: { balances: [], fetchedAt: minutesAgo(10) } }),
    ],
    [investment("isa", minutesAgo(14)), investment("invest", minutesAgo(5))],
  );
  await f.balances.run("owner");
  expect(f.endute.poll.mock.calls).toEqual([["owner", "endute"]]);
  expect(f.monzo.refresh.mock.calls).toEqual([["owner", "monzo-due"]]);
  expect(f.investments.refreshValue.mock.calls).toEqual([["owner", "isa"]]);
});

it("leaves alone a connection that is disconnected, waiting on its owner, being refreshed or told to wait", async () => {
  const f = fixture(
    [
      bank({ id: "gone", disconnected: true, encryptedCredentials: null }),
      bank({ id: "unapproved", status: "awaiting-approval", valuation: null }),
      bank({ id: "expired", status: "reconnect" }),
      bank({ id: "busy", leaseUntil: now.getTime() + 30000 }),
      bank({ id: "limited", retryAt: minutesAgo(-5) }),
      bank({ id: "endute", provider: "endute", retryAt: minutesAgo(-1) }),
    ],
    [investment("closed", minutesAgo(60), { disconnected: true, encryptedCredentials: null })],
  );
  await f.balances.run("owner");
  expect(f.monzo.refresh).not.toHaveBeenCalled();
  expect(f.endute.poll).not.toHaveBeenCalled();
  expect(f.investments.refreshValue).not.toHaveBeenCalled();
});

it("reads the other connections when one fails, and again once a wait or a stale lease has passed", async () => {
  const f = fixture(
    [
      bank({ id: "monzo-1", retryAt: minutesAgo(1), leaseUntil: now.getTime() - 1000 }),
      bank({ id: "endute", provider: "endute" }),
    ],
    [investment("isa", minutesAgo(30))],
  );
  f.monzo.refresh.mockRejectedValueOnce(new Error("Monzo could not be reached."));
  await expect(f.balances.run("owner")).resolves.toBeUndefined();
  expect(f.monzo.refresh).toHaveBeenCalledTimes(1);
  expect(f.endute.poll).toHaveBeenCalledTimes(1);
  expect(f.investments.refreshValue).toHaveBeenCalledTimes(1);
});
