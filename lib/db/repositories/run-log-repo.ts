// Repository for pipeline run logs, token accounting, and daily API call caps.
import { db } from "../client";

export async function startRunLog(runType: string) {
  return db.runLog.create({
    data: { runType, status: "RUNNING" },
  });
}

export async function finishRunLog(
  runId: number,
  input: {
    status: "COMPLETED" | "FAILED";
    searchCallsUsed?: number;
    llmInputTokens?: number;
    llmOutputTokens?: number;
    estimatedCostUsd?: number;
    summary?: Record<string, unknown>;
    errorMessage?: string;
  }
) {
  return db.runLog.update({
    where: { id: runId },
    data: {
      status: input.status,
      searchCallsUsed: input.searchCallsUsed ?? 0,
      llmInputTokens: input.llmInputTokens ?? 0,
      llmOutputTokens: input.llmOutputTokens ?? 0,
      estimatedCostUsd: input.estimatedCostUsd ?? 0,
      summaryJson: JSON.stringify(input.summary ?? {}),
      errorMessage: input.errorMessage,
      finishedAt: new Date(),
    },
  });
}

// Counts only scheduled cron DISCOVERY search calls today (manual runs do not consume the daily cap).
export async function countSearchCallsToday(): Promise<number> {
  const startOfDay = new Date();
  startOfDay.setHours(0, 0, 0, 0);
  const agg = await db.runLog.aggregate({
    where: {
      startedAt: { gte: startOfDay },
      runType: "DISCOVERY",
    },
    _sum: { searchCallsUsed: true },
  });
  return agg._sum.searchCallsUsed ?? 0;
}
