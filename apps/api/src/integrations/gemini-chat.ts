import { z } from "zod";
import { GeminiError } from "./gemini";

export interface ToolDeclaration {
  name: string;
  description: string;
  // Gemini's schema dialect: upper-case type names.
  parameters: Record<string, unknown>;
}
export interface ToolCall {
  id?: string;
  name: string;
  args: Record<string, unknown>;
}
export type AgentMessage =
  | { role: "user"; text: string }
  // The model's own turn, returned to it exactly as it was received.
  | { role: "model"; content: unknown }
  | { role: "tool"; results: { call: ToolCall; response: Record<string, unknown> }[] };
export interface AgentTurn {
  calls: ToolCall[];
  // Null when the model produced nothing usable.
  content: unknown;
  usage: { input: number; output: number };
}
export interface AgentModel {
  readonly model: string;
  turn(request: {
    system: string;
    messages: readonly AgentMessage[];
    tools: readonly ToolDeclaration[];
    timeout: number;
  }): Promise<AgentTurn>;
}

const response = z.looseObject({
  candidates: z
    .array(
      z.looseObject({
        finishReason: z.string().optional(),
        content: z
          .looseObject({
            parts: z
              .array(
                z.looseObject({
                  functionCall: z
                    .looseObject({
                      id: z.string().optional(),
                      name: z.string(),
                      args: z.record(z.string(), z.unknown()).optional(),
                    })
                    .optional(),
                }),
              )
              .optional(),
          })
          .optional(),
      }),
    )
    .optional(),
  usageMetadata: z
    .looseObject({
      promptTokenCount: z.number().optional(),
      candidatesTokenCount: z.number().optional(),
      thoughtsTokenCount: z.number().optional(),
    })
    .optional(),
});

// A tool-calling conversation with Gemini over generateContent. The model must answer every turn
// with a tool call, so its final answer is a call too.
export class GeminiChatClient implements AgentModel {
  constructor(
    private readonly key: () => Promise<string>,
    readonly model: string,
    private readonly fetcher: typeof fetch = fetch,
  ) {}
  private async post(body: unknown, timeout: number) {
    const apiKey = await this.key();
    let result: Response;
    try {
      result = await this.fetcher(
        `https://generativelanguage.googleapis.com/v1beta/models/${this.model}:generateContent`,
        {
          method: "POST",
          redirect: "error",
          signal: AbortSignal.timeout(timeout),
          headers: { "x-goog-api-key": apiKey, "Content-Type": "application/json" },
          body: JSON.stringify(body),
        },
      );
    } catch {
      throw new GeminiError("Gemini could not be reached.", true);
    }
    if (result.ok)
      try {
        return response.parse(await result.json());
      } catch {
        throw new GeminiError("Gemini returned an unreadable response.", true);
      }
    if (result.status === 404)
      throw new GeminiError(
        `The Gemini model "${this.model}" is not available to the server's API key. Set GEMINI_INSIGHTS_MODEL to one that is.`,
      );
    if (result.status === 429) throw new GeminiError("Gemini quota reached. Try again later.");
    throw new GeminiError(
      result.status >= 500
        ? "Gemini could not be reached."
        : "Gemini rejected the request. Check the server API key, billing and model access.",
      result.status >= 500,
    );
  }
  async turn(request: Parameters<AgentModel["turn"]>[0]): Promise<AgentTurn> {
    if (!/^gemini-[a-z0-9.-]+$/.test(this.model))
      throw new GeminiError("Invalid Gemini model configuration.");
    const body = {
      systemInstruction: { parts: [{ text: request.system }] },
      contents: request.messages.map((message) =>
        message.role === "user"
          ? { role: "user", parts: [{ text: message.text }] }
          : message.role === "model"
            ? message.content
            : {
                role: "user",
                parts: message.results.map(({ call, response: output }) => ({
                  functionResponse: {
                    ...(call.id ? { id: call.id } : {}),
                    name: call.name,
                    response: output,
                  },
                })),
              },
      ),
      tools: [{ functionDeclarations: request.tools }],
      toolConfig: { functionCallingConfig: { mode: "ANY" } },
      // Finding what is worth saying is the hard part; let the model think it through.
      generationConfig: { maxOutputTokens: 16384, thinkingConfig: { thinkingLevel: "HIGH" } },
    };
    const deadline = Date.now() + request.timeout;
    let data: z.infer<typeof response>;
    try {
      data = await this.post(body, request.timeout);
    } catch (error) {
      // An overloaded model usually answers on the second attempt.
      const left = deadline - Date.now();
      if (!(error instanceof GeminiError) || !error.uncertain || left < 15000) throw error;
      await new Promise((resolve) => setTimeout(resolve, 2000));
      data = await this.post(body, left - 2000);
    }
    const candidate = data.candidates?.[0];
    const calls = (candidate?.content?.parts ?? []).flatMap((part) =>
      part.functionCall
        ? [
            {
              ...(part.functionCall.id ? { id: part.functionCall.id } : {}),
              name: part.functionCall.name,
              args: part.functionCall.args ?? {},
            },
          ]
        : [],
    );
    return {
      calls,
      // Parts carry opaque thought signatures the next request has to send back.
      content: candidate?.content?.parts?.length ? { ...candidate.content, role: "model" } : null,
      usage: {
        input: data.usageMetadata?.promptTokenCount ?? 0,
        output:
          (data.usageMetadata?.candidatesTokenCount ?? 0) +
          (data.usageMetadata?.thoughtsTokenCount ?? 0),
      },
    };
  }
}
