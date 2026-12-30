# Monzo automated tracking

Users connect their own confidential Monzo OAuth client. The server exchanges authorization codes and renews access; client secrets and tokens never appear in bootstrap responses. Each client must register the exact callback for its environment:

- Production: `https://wealth.kristiansmith.dev/auth/monzo/callback`
- Local development: `http://localhost:5173/auth/monzo/callback`

Monzo's [Developer API documentation](https://docs.monzo.com/) describes personal/explicitly allowed usage rather than general public applications. Supplying individual clients is technically supported by this implementation, but is not an endorsement by Monzo of this distribution model. Actual product coverage must be checked against the returned accounts and pots; Investments, standalone loans, rewards accounts and products absent from the response remain manual. The live Developer API was verified to return personal, business and Flex accounts. Flex is read via `/balance` without a pots request; backing loans are excluded to avoid double counting. Its signed GBP balance is classified as debt.

## Connection and account lifecycle

1. Accounts → Connect Monzo accepts the user's client ID and secret and redirects to Monzo.
2. The callback requires the same authenticated application session. After the user approves access in Monzo's mobile app, Load balances fetches current accounts and pots.
3. Users select individual balances. Each becomes a new cash account (or debt for Flex) under Automated tracking accounts. Existing manual accounts are not matched, modified or archived automatically. The selection screen reminds users to archive duplicates.
4. Refresh reads each supported account's `balance` and active pots' individual `balance` values, in GBP pence. It does not add `total_balance`, which already includes pots. Unknown product types are excluded.
5. A complete successful response updates working balances and names by stable remote IDs, and automatically archives selected accounts/pots that are closed, deleted or absent. Incomplete responses and API errors do not archive accounts or replace balances with zero.
6. Save selection archives deselected automated accounts. Re-selecting an existing automated account restores its identity. Disconnect converts its accounts to manual, preserves their archive state, last balances, snapshot history and budget destinations, and removes stored credentials. Remote revocation is attempted; local disconnection still completes if Monzo is unavailable.

## Snapshots and calculations

Record snapshot fetches selected Monzo connections and Trading 212 concurrently. Any required refresh failure prevents the snapshot save. Newly missing Monzo balances are archived and omitted from that snapshot. Their old readings remain in history. Manual input never supplies or overrides automated values.

The five-minute schedule also refreshes a ready connection's balances, at most every 15 minutes, exactly as Refresh does: under the lease, updating working balances and unsyncing what has gone. A 429 is kept on the connection as a wait (its `Retry-After`, or 15 minutes without one) that the schedule honours; Refresh by hand is still tried. A connection awaiting approval or needing reconnection is left alone. Trading 212 values and holdings are read on the same 15-minute rhythm, including for an owner with no bank connection. The open app reloads every five minutes, in the background so that it does not keep the session alive.

Saved bank readings retain provider, connection, external ID and fetch time. Corrections preserve them. Cash savings calculations continue to use cash balance changes; imported transactions (below) feed Analysis only and do not alter the existing income treatment. Changing the tracked account set makes the affected savings interval unavailable under the existing coverage checks. In particular, creating new Monzo accounts in place of manual accounts does not silently claim historical continuity.

## Storage and security

- `bankConnection` records are user-scoped ElectroDB entities in the existing table. Existing Trading 212 records keep their schema.
- Account records gain optional `automation` metadata. Snapshot balance rows gain optional immutable automation provenance. Existing records need no migration.
- `monzoOAuth` attempts contain hashed random state, user/session binding, encrypted client credentials and a ten-minute expiry checked on consumption. DynamoDB TTL cleans up abandoned attempts. Conditional deletion permits exactly one valid callback.
- The existing encryption abstraction uses KMS in production and AES-GCM locally, with a user/connection-specific encryption context. Callback attempts have a separate context.
- Monzo connection updates use optimistic versions. A persisted lease serializes refreshes across Lambda instances. A one-use refresh grant is marked in progress before the request. Ambiguous failures require reconnection; successful replacement tokens are persisted before reading balances.
- Balance and account-selection changes commit atomically with the connection version. Account limits keep writes within DynamoDB transaction limits.
- API requests use fixed Monzo origins, request timeouts, no redirects and safe error messages. The app only calls balance/account/pot/transaction reads and OAuth endpoints, never transfer or payment endpoints, and never annotates transactions.
- Foreground connection mutations require the application's authenticated session and same-origin protection. OAuth responses use no-store and no-referrer headers.

## Transactions

A ready Monzo connection is also a transaction feed for Analysis, alongside or instead of Endute. Nothing extra is selected: every open current account (personal, joint, business) in the connection's last loaded balances is imported, whether or not its balance is tracked. Flex is left out until its transactions have been compared with the current account's, so that nothing is counted twice. Analysis, Live budget, categories and rules are available with either kind of bank connection.

- **What is read.** `GET /transactions` with `expand[]=merchant`, 100 a page, oldest first from a `since` timestamp and then from the last transaction ID read. Declined transactions are skipped. A zero amount is skipped as a card check unless the transaction is already stored, in which case it is a held payment that was released and the stored row becomes zero.
- **How rows look.** Rows are stored in the same shape as Endute's, so the list, ledger, categorisation and rules treat both alike. The date is the London day the transaction was made. The merchant is Monzo's merchant name, or the counterparty for a bank transfer. The description is the merchant name for a card payment, the reference for a bank transfer, and the pot's name for a pot transfer, matching what a feed reading Monzo through Open Banking reports. Names can still differ from Endute's own enrichment, so a rule written against an Endute merchant name may need saving again for the Monzo one.
- **History.** [Monzo's API](https://docs.monzo.com/#list-transactions) serves all history only for five minutes after sign-in, then the last 90 days. The first import therefore starts 89 days back. Older history comes from rows Endute already imported; a full backfill straight after sign-in is not implemented.
- **Keeping up.** Each later read goes back 14 days from the previous completed read, so a transaction that settles, changes amount or is released updates its row in place. Unchanged rows are not rewritten.
- **Polling.** Monzo publishes no rate limits (its documentation says only that a 429 means the application is over its limit). The five-minute schedule therefore reads Monzo at most every 15 minutes once it has caught up; Refresh on Analysis reads at once. A 429 pauses Monzo for its `Retry-After`, or 15 minutes without one, without holding up Endute. Webhooks (`transaction.created`) are not used: they are unsigned and would need a public endpoint.
- **Tokens.** An access token with ten minutes or more left is used without writing to the connection, so a background import does not change its version under an open dialog. Nearer expiry it is renewed under the same lease as a balance refresh, since the refresh grant is one-use. An import that finds a refresh in progress waits for the next run.

### One transaction, one row

Monzo's transaction IDs (`tx_…`) are the same in its developer API and in the Open Banking API that Endute reads, and Endute passes them through as `upstream_transaction_id`. Every stored row with such an ID claims it in a `transactionAlias` record. A row arriving under a different account ID with an ID that is already claimed is the same transaction from the other feed and is not stored again; this works in both directions. The first row keeps its key, and with it its category, manual choice and exclusion. Only a different amount is carried over to it. Two rows of one account sharing an ID are left alone, as before.

Rows imported before aliases existed are indexed once, in pages of 500, before the first Monzo row is stored. Stored keys are case-folded by ElectroDB; Monzo IDs are case-sensitive, so two IDs differing only in letter case would share a key. Their time-ordered prefix makes that practically impossible within one account.

Disconnecting Monzo stops its import and keeps the rows. Analysis stays available while any bank connection remains.

## Verification

Provider tests cover token exchange/rotation, nonrenewable credentials, main/pot double counting, deleted pots, partial responses and safe errors. DynamoDB integration tests cover OAuth binding/expiry/replay, secret isolation, concurrent and ambiguous refreshes, selection, archive/disconnect behavior, snapshot failure blocking and immutable recorded bank values.

Transaction tests cover page parsing and paging, `Retry-After`, row mapping (London dates, pot and transfer descriptions), import with no Endute connection, resumed backfill, the polling interval, amount updates that keep an exclusion, token reuse and renewal, indexing of earlier rows, de-duplication in both directions and rate-limit isolation. They run against a mocked Monzo: the transaction import has not been exercised against the live API. The user confirmed in production data that Endute's `upstream_transaction_id` holds Monzo's `tx_…` IDs.

The user confirmed real confidential-client authorization and matching personal account/pot balances in production. Business and Flex were subsequently verified to be available through the same token; their account types had been excluded by the initial filter. The user confirmed the API’s £0.00 Flex balance matches Monzo.
