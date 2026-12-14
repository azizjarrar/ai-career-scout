// Factory returning the fast (scout-agent) and strong (writer/critic) LLM providers.
import { getEnv } from "../../config/env";
import { AzureOpenAiAdapter } from "./azure-openai";
import type { LlmProvider } from "./types";

export interface LlmRegistry {
  fast: LlmProvider;
  strong: LlmProvider;
}

export function createLlmRegistry(): LlmRegistry {
  const env = getEnv();

  return {
    fast: new AzureOpenAiAdapter({
      endpoint: env.AZURE_OPENAI_ENDPOINT,
      apiKey: env.AZURE_OPENAI_API_KEY,
      deploymentName: env.AZURE_MODEL_FAST,
      inputPricePerMillionUsd: 0.1,
      outputPricePerMillionUsd: 0.5,
    }),
    strong: new AzureOpenAiAdapter({
      endpoint: env.AZURE_OPENAI_ENDPOINT,
      apiKey: env.AZURE_OPENAI_API_KEY,
      deploymentName: env.AZURE_MODEL_STRONG,
      inputPricePerMillionUsd: 2.0,
      outputPricePerMillionUsd: 10.0,
    }),
  };
}
