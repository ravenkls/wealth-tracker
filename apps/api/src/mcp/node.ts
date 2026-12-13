import type { IncomingMessage, ServerResponse } from "node:http";
import { mcpPath } from "./request";

const maximumBody = 4 * 1024 * 1024;
// Adapts the fetch-style MCP handler to the local Node server.
export function createMcpHandler(
  handle: (request: Request) => Promise<Response | null>,
  origin: string,
) {
  return async (request: IncomingMessage, response: ServerResponse): Promise<boolean> => {
    const url = new URL(request.url ?? "/", origin);
    if (url.pathname !== mcpPath) return false;
    const headers = new Headers();
    for (const [key, value] of Object.entries(request.headers))
      if (value !== undefined) headers.set(key, Array.isArray(value) ? value.join(", ") : value);
    const method = request.method ?? "GET";
    const chunks: Buffer[] = [];
    let size = 0;
    if (method === "POST")
      for await (const chunk of request as AsyncIterable<Buffer>) {
        size += chunk.length;
        if (size > maximumBody) {
          response.writeHead(413).end();
          return true;
        }
        chunks.push(chunk);
      }
    const result = await handle(
      new Request(url, {
        method,
        headers,
        ...(chunks.length ? { body: Buffer.concat(chunks) } : {}),
      }),
    );
    if (!result) return false;
    for (const [key, value] of result.headers) response.setHeader(key, value);
    response.writeHead(result.status);
    response.end(await result.text());
    return true;
  };
}
