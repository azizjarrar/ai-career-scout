// End-to-end Phase 1 health check: config, SQLite, Azure Foundry models, and Serper search.
import { existsSync } from "node:fs";
import { z } from "zod";
import { createLlmRegistry } from "../lib/adapters/llm/create-llm";
import { SerperSearchAdapter } from "../lib/adapters/search/serper";
import { loadAppSettings, loadUserProfile, resolveCvAbsolutePath } from "../lib/config/load-config";
import { db } from "../lib/db/client";
import { finishRunLog, startRunLog } from "../lib/db/repositories/run-log-repo";
import { getOrInitWorkerStatus } from "../lib/db/repositories/worker-status-repo";
import { createLogger } from "../lib/utils/logger";

const log = createLogger("health-check");

const pingSchema = z.object({
  ok: z.boolean(),
  note: z.string(),
});

async function main(): Promise<void> {
  log.info("Starting Phase 1 health check...");

  const profile = loadUserProfile();
  const settings = loadAppSettings();
  log.info("Loaded config files", {
    candidate: profile.fullName,
    targetRegions: profile.targetRegions.length,
    dryRun: settings.dryRun,
  });

  const cvPath = resolveCvAbsolutePath(settings);
  if (existsSync(cvPath)) {
    log.info("Static CV PDF found", { cvPath });
  } else {
    log.warn("Static CV PDF not found yet (needed before Phase 4 sending)", { cvPath });
  }

  const workerStatus = await getOrInitWorkerStatus();
  const run = await startRunLog("HEALTH_CHECK");
  log.info("SQLite connection verified", { workerId: workerStatus.id, runId: run.id });

  const llm = createLlmRegistry();
  let totalIn = 0;
  let totalOut = 0;
  let totalCost = 0;

  try {
    const fastPing = await llm.fast.completeJson(
      {
        systemPrompt: "Respond strictly with JSON: {\"ok\": true, \"note\": \"short greeting\"}.",
        userPrompt: "Health check for scout-agent.",
        maxTokens: 120,
      },
      pingSchema
    );
    totalIn += fastPing.usage.inputTokens;
    totalOut += fastPing.usage.outputTokens;
    totalCost += fastPing.usage.estimatedCostUsd;
    log.info("Fast LLM verified (scout-agent)", {
      model: fastPing.model,
      response: fastPing.data,
      usage: fastPing.usage,
    });

    const strongPing = await llm.strong.completeJson(
      {
        systemPrompt: "Respond strictly with JSON: {\"ok\": true, \"note\": \"short greeting\"}.",
        userPrompt: "Health check for writer-agent and critic-agent.",
        maxTokens: 120,
      },
      pingSchema
    );
    totalIn += strongPing.usage.inputTokens;
    totalOut += strongPing.usage.outputTokens;
    totalCost += strongPing.usage.estimatedCostUsd;
    log.info("Strong LLM verified (writer/critic)", {
      model: strongPing.model,
      response: strongPing.data,
      usage: strongPing.usage,
    });

    const search = new SerperSearchAdapter();
    const hits = await search.search({
      query: 'site:boards.greenhouse.io "Azure" "Remote" Europe',
      countryCode: "de",
      timeRange: "week",
      limit: 3,
    });
    log.info("Serper Google Search verified", {
      hitsReturned: hits.length,
      sampleTitle: hits[0]?.title ?? "none",
      sampleUrl: hits[0]?.url ?? "none",
    });

    await finishRunLog(run.id, {
      status: "COMPLETED",
      searchCallsUsed: 1,
      llmInputTokens: totalIn,
      llmOutputTokens: totalOut,
      estimatedCostUsd: Number(totalCost.toFixed(6)),
      summary: {
        fastModel: fastPing.model,
        strongModel: strongPing.model,
        serperHits: hits.length,
        cvExists: existsSync(cvPath),
      },
    });

    log.info("ALL PHASE 1 CHECKS PASSED", {
      totalInputTokens: totalIn,
      totalOutputTokens: totalOut,
      estimatedCostUsd: Number(totalCost.toFixed(6)),
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    await finishRunLog(run.id, {
      status: "FAILED",
      llmInputTokens: totalIn,
      llmOutputTokens: totalOut,
      estimatedCostUsd: Number(totalCost.toFixed(6)),
      errorMessage: message,
    });
    log.error("Health check failed", { error: message });
    process.exitCode = 1;
  } finally {
    await db.$disconnect();
  }
}

main();
