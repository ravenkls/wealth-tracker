# Assistant access (MCP)

The API serves a [Model Context Protocol](https://modelcontextprotocol.io) endpoint at `/mcp` so an assistant such as Claude can read the tracker and, if allowed, change it.

## Connect

1. In the app, open **Connect assistant** (sidebar, or **More** on a phone) and create a token. Choose **Read only** unless the assistant should make changes.
2. Copy the `Bearer wealth_…` value. It is shown once.
3. In the MCP client, add a custom connector with the address `https://wealth.kristiansmith.dev/mcp` and a request header named `Authorization` whose value is the copied text.

Locally the address is `http://localhost:5173/mcp`. With Claude Code:

```sh
claude mcp add --transport http wealth http://localhost:5173/mcp --header "Authorization: Bearer wealth_…"
```

## Tokens

- A token is 32 random bytes. Only its SHA-256 hash is stored, as a grant item keyed by the hash plus a record under its owner for listing and revoking.
- Tokens do not expire. Revoking deletes the grant, which takes effect on the next request. Up to 10 can be active.
- Tokens are managed only through the signed-in app. An access token cannot list, create or revoke tokens.
- The dialog shows when each token was last used, recorded at most once an hour.

## Tools

Every tool acts only on the token owner's records and goes through the same services as the app, so version checks, snapshot idempotency and validation apply unchanged. Money is integer pence.

| Read (any token)         | Write (read and write tokens)                          |
| ------------------------ | ------------------------------------------------------ |
| `get_overview`           | `save_account`                                         |
| `get_history`            | `save_budget`                                          |
| `get_snapshot_revisions` | `record_snapshot`, `record_historical_snapshot`        |
| `get_budget`             | `correct_snapshot`, `correct_snapshot_field`           |
| `list_transactions`      | `set_transaction_category`, `set_transaction_excluded` |
| `get_categories`         | `save_rule`, `delete_rule`                             |
| `list_rules`             |                                                        |

Deliberately not exposed: connecting, disconnecting or refreshing Trading 212, Endute and Monzo; editing the category list or triggering recategorisation; table and appearance preferences.

## Transport

Stateless Streamable HTTP: each `POST /mcp` is authenticated, answered with a plain JSON response and forgotten, which suits Lambda. `GET` and `DELETE` return 405; there are no sessions or server-sent streams. Tools live in `apps/api/src/mcp/server.ts`.
