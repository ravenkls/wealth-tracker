import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import type { AccessTokenService } from "../auth/access-tokens";
import type { AppRouter } from "../types";
import { createMcpServer, mcpTools } from "./server";

export const mcpPath = "/mcp";
const refuse = (status: number, message: string, headers: Record<string, string> = {}) =>
  Response.json(
    { jsonrpc: "2.0", error: { code: -32000, message }, id: null },
    { status, headers: { "Cache-Control": "no-store", ...headers } },
  );

// Stateless Streamable HTTP: each POST is authenticated, answered with plain JSON and forgotten,
// so it runs unchanged on Lambda. There is no server-to-client stream to open with GET.
export function createMcpRequestHandler(
  router: AppRouter,
  tokens: Pick<AccessTokenService, "authenticate">,
) {
  const tools = mcpTools(router);
  return async (request: Request): Promise<Response | null> => {
    if (new URL(request.url).pathname !== mcpPath) return null;
    if (request.method !== "POST") return refuse(405, "Method not allowed.", { Allow: "POST" });
    const bearer = /^Bearer ([^\s]+)$/i.exec(request.headers.get("authorization") ?? "")?.[1];
    const access = await tokens.authenticate(bearer);
    if (!access)
      return refuse(401, "A valid access token is required.", {
        "WWW-Authenticate": 'Bearer realm="wealth-tracker"',
      });
    const server = createMcpServer(router, tools, access);
    const transport = new WebStandardStreamableHTTPServerTransport({ enableJsonResponse: true });
    try {
      await server.connect(transport);
      return await transport.handleRequest(request);
    } finally {
      await server.close().catch(() => {});
    }
  };
}
