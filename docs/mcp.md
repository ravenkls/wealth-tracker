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

Tools are generated from the tRPC router. A procedure becomes a tool when it is tagged:

```ts
rename: protectedProcedure
  .meta({ mcp: "Rename any account, including one synced from a bank connection. …" })
  .input(renameAccountInput)
  .mutation(…)
```

- The tool name is the procedure path in snake case (`accounts.rename` is `accounts_rename`, `snapshots.inlineCorrect` is `snapshots_inline_correct`).
- The tool's input schema is the procedure's zod input, and the `mcp` text is the description the assistant reads, so write it for a reader who cannot see the app.
- Queries are offered to every token; mutations only to read and write tokens.
- A call runs the procedure through tRPC as the token's owner, so validation, version checks, snapshot idempotency and error messages are the app's own.

Untagged procedures are never exposed. Keep these untagged: `tokens.*`, and anything that takes provider credentials (`connections.connect`, `endute.connect`, `monzo.start`). A test in `apps/api/src/mcp/mcp.test.ts` pins the full tool list and fails if one of those is tagged.

`bootstrap` is also untagged because it returns everything at once. Assistants use the focused queries `overview.get`, `snapshots.list`, `budget.get` and `preferences.list` instead, and `analysis.list` for a compact page of transactions.

## Transport

Stateless Streamable HTTP: each `POST /mcp` is authenticated, answered with a plain JSON response and forgotten, which suits Lambda. `GET` and `DELETE` return 405; there are no sessions or server-sent streams. The generator is `apps/api/src/mcp/server.ts`.
