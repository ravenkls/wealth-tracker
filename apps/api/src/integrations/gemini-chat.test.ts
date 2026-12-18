import { expect, it, vi } from "vitest";
import { GeminiChatClient } from "./gemini-chat";

const tools = [{ name: "run_sql", description: "Run SQL.", parameters: { type: "OBJECT" } }];
const reply = (parts: unknown[], usage = {}) =>
  Response.json({ candidates: [{ content: { role: "model", parts } }], usageMetadata: usage });

it("sends the conversation as tool-calling turns and reads the calls back", async () => {
  const signed = { functionCall: { id: "call-1", name: "run_sql", args: { sql: "select 1" } } };
  const fetcher = vi.fn<typeof fetch>(async () =>
    reply([{ ...signed, thoughtSignature: "opaque" }], {
      promptTokenCount: 900,
      candidatesTokenCount: 40,
      thoughtsTokenCount: 60,
    }),
  );
  const client = new GeminiChatClient(async () => "secret-key", "gemini-3.8-flash", fetcher);
  const first = await client.turn({
    system: "Be brief.",
    messages: [{ role: "user", text: "Begin." }],
    tools,
    timeout: 30000,
  });
  expect(first.calls).toEqual([{ id: "call-1", name: "run_sql", args: { sql: "select 1" } }]);
  expect(first.usage).toEqual({ input: 900, output: 100 });
  const [url, init] = fetcher.mock.calls[0]!;
  expect(url).toBe(
    "https://generativelanguage.googleapis.com/v1beta/models/gemini-3.8-flash:generateContent",
  );
  expect(JSON.stringify(init!.body)).not.toContain("secret-key");
  expect(JSON.parse(init!.body as string)).toMatchObject({
    systemInstruction: { parts: [{ text: "Be brief." }] },
    contents: [{ role: "user", parts: [{ text: "Begin." }] }],
    tools: [{ functionDeclarations: tools }],
    toolConfig: { functionCallingConfig: { mode: "ANY" } },
    generationConfig: { thinkingConfig: { thinkingLevel: "HIGH" } },
  });
  // The model's turn goes back untouched, signature included, followed by the tool's answer.
  await client.turn({
    system: "Be brief.",
    messages: [
      { role: "user", text: "Begin." },
      { role: "model", content: first.content },
      { role: "tool", results: [{ call: first.calls[0]!, response: { rows: [[1]] } }] },
    ],
    tools,
    timeout: 30000,
  });
  expect(JSON.parse(fetcher.mock.calls[1]![1]!.body as string).contents.slice(1)).toEqual([
    { role: "model", parts: [{ ...signed, thoughtSignature: "opaque" }] },
    {
      role: "user",
      parts: [{ functionResponse: { id: "call-1", name: "run_sql", response: { rows: [[1]] } } }],
    },
  ]);
});

it("reports an empty answer as no content rather than failing", async () => {
  const client = new GeminiChatClient(
    async () => "key",
    "gemini-3.8-flash",
    async () => Response.json({ candidates: [{ finishReason: "MALFORMED_FUNCTION_CALL" }] }),
  );
  expect(await client.turn({ system: "", messages: [], tools, timeout: 1000 })).toEqual({
    calls: [],
    content: null,
    usage: { input: 0, output: 0 },
  });
});

it("explains an unknown model, a spent quota and a rejected request", async () => {
  const failing = (status: number) =>
    new GeminiChatClient(
      async () => "key",
      "gemini-9-nope",
      async () => new Response("{}", { status }),
    ).turn({ system: "", messages: [], tools, timeout: 1000 });
  await expect(failing(404)).rejects.toThrow('"gemini-9-nope" is not available');
  await expect(failing(429)).rejects.toThrow("quota");
  await expect(failing(400)).rejects.toThrow("rejected");
  await expect(
    new GeminiChatClient(async () => "key", "not a model", fetch).turn({
      system: "",
      messages: [],
      tools,
      timeout: 1000,
    }),
  ).rejects.toThrow("Invalid Gemini model");
});

it("retries once when Gemini is briefly unavailable", async () => {
  vi.useFakeTimers();
  const fetcher = vi
    .fn<typeof fetch>()
    .mockResolvedValueOnce(new Response("{}", { status: 503 }))
    .mockResolvedValueOnce(reply([{ functionCall: { name: "run_sql", args: {} } }]));
  const pending = new GeminiChatClient(async () => "key", "gemini-3.8-flash", fetcher).turn({
    system: "",
    messages: [],
    tools,
    timeout: 60000,
  });
  await vi.advanceTimersByTimeAsync(2000);
  expect((await pending).calls).toHaveLength(1);
  expect(fetcher).toHaveBeenCalledTimes(2);
  vi.useRealTimers();
});
