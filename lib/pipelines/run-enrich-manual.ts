// Re-runs the upgraded contact researcher across existing MANUAL_APPLY jobs to unlock verified emails.
import { createLlmRegistry } from "../adapters/llm/create-llm";
import { SerperSearchAdapter } from "../adapters/search/serper";
import { researchVerifiedContact } from "../agents/scout/contact-researcher";
import { loadAppSettings } from "../config/load-config";
import { saveContact } from "../db/repositories/contact-repo";
import { listJobsByStatus, updateJobStatus } from "../db/repositories/job-repo";
import { finishRunLog, startRunLog } from "../db/repositories/run-log-repo";
import { extractPlausibleEmails } from "../guardrails/verify-mx";
import { createLogger } from "../utils/logger";

const log = createLogger("enrich-manual");

let isEnrichRunning = false;

export interface EnrichManualSummary {
  runId: number;
  checkedCount: number;
  newlyEnrichedCount: number;
  searchCallsUsed: number;
  estimatedCostUsd: number;
}

export function isEnrichInProgress(): boolean {
  return isEnrichRunning;
}

export async function runEnrichManualJobs(maxJobs = 12): Promise<EnrichManualSummary> {
  if (isEnrichRunning) {
    throw new Error("Contact enrichment is already running.");
  }

  const settings = loadAppSettings();
  const manualJobs = await listJobsByStatus("MANUAL_APPLY", maxJobs);

  if (manualJobs.length === 0) {
    return {
      runId: 0,
      checkedCount: 0,
      newlyEnrichedCount: 0,
      searchCallsUsed: 0,
      estimatedCostUsd: 0,
    };
  }

  isEnrichRunning = true;
  const run = await startRunLog("MANUAL_ENRICH");
  const llm = createLlmRegistry();
  const search = new SerperSearchAdapter();

  let searchCallsUsed = 0;
  let llmInputTokens = 0;
  let llmOutputTokens = 0;
  let estimatedCostUsd = 0;
  let newlyEnrichedCount = 0;

  try {
    for (const job of manualJobs) {
      const result = await researchVerifiedContact({
        llm: llm.fast,
        search,
        companyName: job.company.name,
        companyDomain: job.company.domain,
        jobTitle: job.title,
        pageEmails: extractPlausibleEmails(job.rawDescription),
        maxFollowUpSearches: settings.maxContactFollowUpSearches,
        remainingSearchBudget: settings.maxContactFollowUpSearches,
      });

      searchCallsUsed += result.searchCallsUsed;
      llmInputTokens += result.usage.inputTokens;
      llmOutputTokens += result.usage.outputTokens;
      estimatedCostUsd += result.usage.estimatedCostUsd;

      if (result.contact) {
        await saveContact({
          companyId: job.companyId,
          jobId: job.id,
          name: result.contact.name,
          roleTitle: result.contact.roleTitle,
          email: result.contact.email,
          recipientType: result.contact.recipientType,
          source: result.contact.source,
          mxVerified: result.contact.mxVerified,
        });
        await updateJobStatus(job.id, "ENRICHED");
        newlyEnrichedCount += 1;
        log.info("Unlocked verified email for MANUAL_APPLY job", {
          company: job.company.name,
          email: result.contact.email,
          source: result.contact.source,
        });
      }
    }

    const summary: EnrichManualSummary = {
      runId: run.id,
      checkedCount: manualJobs.length,
      newlyEnrichedCount,
      searchCallsUsed,
      estimatedCostUsd: Number(estimatedCostUsd.toFixed(6)),
    };

    await finishRunLog(run.id, {
      status: "COMPLETED",
      searchCallsUsed,
      llmInputTokens,
      llmOutputTokens,
      estimatedCostUsd: summary.estimatedCostUsd,
      summary: { ...summary },
    });

    return summary;
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    await finishRunLog(run.id, {
      status: "FAILED",
      searchCallsUsed,
      llmInputTokens,
      llmOutputTokens,
      estimatedCostUsd: Number(estimatedCostUsd.toFixed(6)),
      errorMessage: message,
    });
    throw err;
  } finally {
    isEnrichRunning = false;
  }
}
