// Microsoft Foundry / Azure OpenAI chat completion adapter with Zod JSON retries and cost tracking.
import type { z } from "zod";
import type {
  LlmChatInput,
  LlmJsonResult,
  LlmPromptInput,
  LlmProvider,
  LlmTextResult,
  LlmUsage,
} from "./types";

interface AzureOpenAiConfig {
  endpoint: string;
  apiKey: string;
  deploymentName: string;
  inputPricePerMillionUsd: number;
  outputPricePerMillionUsd: number;
}

interface ChatCompletionResponse {
  choices?: Array<{ message?: { content?: string | null }; finish_reason?: string }>;
  usage?: { prompt_tokens?: number; completion_tokens?: number };
  error?: { message?: string };
}

function normalizeV1Url(endpoint: string): string {
  const trimmed = endpoint.replace(/\/+$/, "");
  if (trimmed.endsWith("/openai/v1")) {
    return `${trimmed}/chat/completions`;
  }
  return `${trimmed}/openai/v1/chat/completions`;
}

function stripMarkdownFences(raw: string): string {
  const trimmed = raw.trim();
  if (trimmed.startsWith("```")) {
    return trimmed.replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "").trim();
  }
  return trimmed;
}

export class AzureOpenAiAdapter implements LlmProvider {
  public readonly modelName: string;
  private readonly url: string;
  private readonly apiKey: string;
  private readonly inputPricePerMillionUsd: number;
  private readonly outputPricePerMillionUsd: number;

  constructor(config: AzureOpenAiConfig) {
    this.modelName = config.deploymentName;
    this.url = normalizeV1Url(config.endpoint);
    this.apiKey = config.apiKey;
    this.inputPricePerMillionUsd = config.inputPricePerMillionUsd;
    this.outputPricePerMillionUsd = config.outputPricePerMillionUsd;
  }

  private calculateUsage(promptTokens: number, completionTokens: number): LlmUsage {
    const inputCost = (promptTokens / 1_000_000) * this.inputPricePerMillionUsd;
    const outputCost = (completionTokens / 1_000_000) * this.outputPricePerMillionUsd;
    return {
      inputTokens: promptTokens,
      outputTokens: completionTokens,
      estimatedCostUsd: Number((inputCost + outputCost).toFixed(6)),
    };
  }

  private async requestMessages(
    messages: Array<{ role: "system" | "user" | "assistant"; content: string }>,
    options: { temperature?: number; maxTokens?: number; jsonMode: boolean }
  ): Promise<LlmTextResult> {
    const isReasoningSeries = /^(gpt-6|gpt-5|o[1-9])/i.test(this.modelName);
    // Reasoning models count internal thinking tokens inside max_completion_tokens;
    // keep a safe floor and use low reasoning effort for fast structured calls.
    const maxCompletionTokens = isReasoningSeries
      ? Math.max(options.maxTokens ?? 2500, 2500)
      : (options.maxTokens ?? 1500);

    const body: Record<string, unknown> = {
      model: this.modelName,
      messages,
      max_completion_tokens: maxCompletionTokens,
    };

    if (isReasoningSeries) {
      body.reasoning_effort = "low";
    } else if (typeof options.temperature === "number") {
      body.temperature = options.temperature;
    }
    if (options.jsonMode) {
      body.response_format = { type: "json_object" };
    }

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 60_000);

    try {
      const response = await fetch(this.url, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "api-key": this.apiKey,
        },
        body: JSON.stringify(body),
        signal: controller.signal,
      });

      const payload = (await response.json()) as ChatCompletionResponse;
      if (!response.ok) {
        const msg = payload.error?.message ?? `HTTP ${response.status}`;
        throw new Error(`Azure OpenAI (${this.modelName}) failed: ${msg}`);
      }

      const content = payload.choices?.[0]?.message?.content?.trim();
      if (!content) {
        const reason = payload.choices?.[0]?.finish_reason ?? "unknown";
        throw new Error(
          `Azure OpenAI (${this.modelName}) returned empty content (finish_reason=${reason})`
        );
      }

      const usage = this.calculateUsage(
        payload.usage?.prompt_tokens ?? 0,
        payload.usage?.completion_tokens ?? 0
      );

      return { text: content, model: this.modelName, usage };
    } finally {
      clearTimeout(timeout);
    }
  }

  private async requestCompletion(
    input: LlmPromptInput,
    jsonMode: boolean
  ): Promise<LlmTextResult> {
    return this.requestMessages(
      [
        { role: "system", content: input.systemPrompt },
        { role: "user", content: input.userPrompt },
      ],
      { temperature: input.temperature, maxTokens: input.maxTokens, jsonMode }
    );
  }

  async completeText(input: LlmPromptInput): Promise<LlmTextResult> {
    return this.requestCompletion(input, false);
  }

  async completeChat(input: LlmChatInput): Promise<LlmTextResult> {
    return this.requestMessages(
      [
        { role: "system", content: input.systemPrompt },
        ...input.messages.map((m) => ({ role: m.role, content: m.content })),
      ],
      { temperature: input.temperature, maxTokens: input.maxTokens, jsonMode: false }
    );
  }

  async completeJson<T>(
    input: LlmPromptInput,
    schema: z.ZodType<T, z.ZodTypeDef, unknown>
  ): Promise<LlmJsonResult<T>> {
    const maxAttempts = 2;
    let totalIn = 0;
    let totalOut = 0;
    let totalCost = 0;
    let lastError = "Unknown JSON validation error";

    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      const prompt =
        attempt === 1
          ? input
          : {
              ...input,
              userPrompt: `${input.userPrompt}\n\nIMPORTANT: Your previous response failed schema validation (${lastError}). Return ONLY valid JSON matching the requested schema.`,
            };

      const res = await this.requestCompletion(prompt, true);
      totalIn += res.usage.inputTokens;
      totalOut += res.usage.outputTokens;
      totalCost += res.usage.estimatedCostUsd;

      try {
        const parsedJson = JSON.parse(stripMarkdownFences(res.text)) as unknown;
        const validated = schema.safeParse(parsedJson);
        if (validated.success) {
          return {
            data: validated.data,
            model: this.modelName,
            usage: {
              inputTokens: totalIn,
              outputTokens: totalOut,
              estimatedCostUsd: Number(totalCost.toFixed(6)),
            },
          };
        }
        lastError = validated.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ");
      } catch (err) {
        lastError = err instanceof Error ? err.message : "Invalid JSON syntax";
      }
    }

    throw new Error(`LLM JSON output failed after ${maxAttempts} attempts: ${lastError}`);
  }
}
