import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import {
  CallToolRequestSchema,
  ErrorCode,
  ListToolsRequestSchema,
  McpError,
  type CallToolResult,
} from "@modelcontextprotocol/sdk/types.js";
import { TRPCError } from "@trpc/server";
import { z } from "zod";
import type { AccessScope } from "../auth/access-tokens";
import type { ApiMeta } from "../router";
import type { AppRouter } from "../types";

export interface McpAccess {
  readonly userId: string;
  readonly scope: AccessScope;
}
export interface McpTool {
  readonly name: string;
  readonly path: string;
  readonly type: "query" | "mutation";
  readonly description: string;
  readonly inputSchema: Record<string, unknown>;
  readonly hasInput: boolean;
}

const instructions = `Wealth Tracker holds one person's net worth, budget and bank transactions.
- Every money value is an integer number of pence in GBP (£12.34 is 1234). Debts are negative cash balances.
- Months are "YYYY-MM"; dates are "YYYY-MM-DD".
- Writes are optimistic: read the record first and pass its current "version" as "expectedVersion" (0 when creating). A conflict means it changed; read it again before retrying.
- Snapshot writes take an "operationId" (a fresh UUID per intended change); repeating the same call with the same operationId is safe and returns the original result.
- Nothing here moves money. Writes only change what the tracker records.
- Bank and investment connections are created in the app, not here.`;

// "snapshots.inlineCorrect" becomes "snapshots_inline_correct".
const toolName = (path: string) =>
  path.replace(/\./g, "_").replace(/[A-Z]/g, (letter) => `_${letter.toLowerCase()}`);

// Every procedure tagged with `meta({ mcp })` becomes a tool; its zod input is the tool's schema.
export function mcpTools(router: AppRouter): McpTool[] {
  const procedures = router._def.procedures as unknown as Record<
    string,
    { _def: { meta?: ApiMeta; type: string; inputs: unknown[] } }
  >;
  return Object.entries(procedures).flatMap(([path, { _def }]) => {
    const description = _def.meta?.mcp;
    if (!description || (_def.type !== "query" && _def.type !== "mutation")) return [];
    const [input] = _def.inputs;
    return {
      name: toolName(path),
      path,
      type: _def.type,
      description,
      hasInput: !!input,
      inputSchema: input
        ? (z.toJSONSchema(input as z.ZodType, { io: "input" }) as Record<string, unknown>)
        : { type: "object", properties: {} },
    };
  });
}

function failure(error: unknown) {
  if (!(error instanceof TRPCError))
    return "The operation could not be completed. Retry, or read the record again.";
  if (error.code === "CONFLICT")
    return "This record changed since it was read. Read it again and retry with its current version.";
  if (error.cause instanceof z.ZodError) return z.prettifyError(error.cause);
  return error.message;
}
const text = (value: string, isError = false): CallToolResult => ({
  content: [{ type: "text", text: value }],
  ...(isError ? { isError } : {}),
});

export function createMcpServer(router: AppRouter, tools: readonly McpTool[], access: McpAccess) {
  const server = new Server(
    { name: "wealth-tracker", version: "2.0.0" },
    { capabilities: { tools: {} }, instructions },
  );
  // Tools run through tRPC itself, so validation and errors are exactly the app's.
  const caller = router.createCaller({ user: { userId: access.userId }, trustedOrigin: true });
  const allowed = tools.filter((tool) => tool.type === "query" || access.scope === "write");
  server.setRequestHandler(ListToolsRequestSchema, async () => ({
    tools: allowed.map(({ name, description, inputSchema, type }) => ({
      name,
      description,
      inputSchema: inputSchema as { type: "object" },
      annotations: { readOnlyHint: type === "query" },
    })),
  }));
  server.setRequestHandler(CallToolRequestSchema, async ({ params }) => {
    const tool = tools.find((candidate) => candidate.name === params.name);
    if (!tool) throw new McpError(ErrorCode.InvalidParams, `Unknown tool: ${params.name}`);
    if (!allowed.includes(tool))
      return text("This access token is read-only. Changes need a read and write token.", true);
    const procedure = tool.path
      .split(".")
      .reduce<unknown>((node, key) => (node as Record<string, unknown>)[key], caller) as (
      input: unknown,
    ) => Promise<unknown>;
    try {
      const result = await procedure(tool.hasInput ? (params.arguments ?? {}) : undefined);
      return text(JSON.stringify(result ?? { ok: true }));
    } catch (error) {
      return text(failure(error), true);
    }
  });
  return server;
}
