// Provider-agnostic LLM interface supporting text and Zod-validated JSON completions.
import type { z } from "zod";

export interface LlmUsage {
  inputTokens: number;
  outputTokens: number;
  estimatedCostUsd: number;
}

export interface LlmTextResult {
  text: string;
  model: string;
  usage: LlmUsage;
}

export interface LlmJsonResult<T> {
  data: T;
  model: string;
  usage: LlmUsage;
}

export interface LlmPromptInput {
  systemPrompt: string;
  userPrompt: string;
  temperature?: number;
  maxTokens?: number;
}

export interface LlmProvider {
  readonly modelName: string;
  completeText(input: LlmPromptInput): Promise<LlmTextResult>;
  completeJson<T>(
    input: LlmPromptInput,
    schema: z.ZodType<T, z.ZodTypeDef, unknown>
  ): Promise<LlmJsonResult<T>>;
}
