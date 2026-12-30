import type { WealthStore } from "../storage/records";
import type { ConnectionService } from "./connection-service";
import type { EnduteService } from "./endute-service";
import type { MonzoService } from "./monzo-service";

// Monzo publishes no rate limits and Trading 212's are tight, so both are read on every third
// run. A minute under the 15 lets a run that starts a moment early still count.
const interval = 14 * 60000;

/** Reads one owner's connected balances on the schedule, as Refresh does by hand. */
export class ScheduledBalances {
  constructor(
    private readonly store: Pick<WealthStore, "banks" | "connections">,
    private readonly monzo: Pick<MonzoService, "refresh">,
    private readonly endute: Pick<EnduteService, "poll">,
    private readonly investments: Pick<ConnectionService, "refreshValue">,
    private readonly now: () => Date = () => new Date(),
  ) {}

  /** Each connection fails on its own: Monzo and Endute keep their error on the connection. */
  async run(owner: string) {
    const now = this.now().getTime();
    const due = (fetchedAt: string | undefined) =>
      !fetchedAt || now - Date.parse(fetchedAt) >= interval;
    const [banks, connections] = await Promise.all([
      this.store.banks.list(owner),
      this.store.connections.list(owner),
    ]);
    const reads: Promise<unknown>[] = [];
    for (const { data: bank } of banks) {
      // A connection waiting for approval or a new key cannot be read until the owner acts.
      if (bank.disconnected || !bank.encryptedCredentials || bank.status !== "ready") continue;
      // A refresh in progress is reading it now, and a provider's wait is kept.
      if (bank.leaseUntil > now || (bank.retryAt && Date.parse(bank.retryAt) > now)) continue;
      // Endute serves its own cache of the bank, so reading it every run costs the bank nothing.
      if (bank.provider === "endute") reads.push(this.endute.poll(owner, bank.id));
      else if (due(bank.valuation?.fetchedAt)) reads.push(this.monzo.refresh(owner, bank.id));
    }
    for (const { data: connection } of connections)
      if (
        !connection.disconnected &&
        connection.encryptedCredentials &&
        due(connection.valuation.fetchedAt)
      )
        reads.push(this.investments.refreshValue(owner, connection.id));
    await Promise.allSettled(reads);
  }
}
