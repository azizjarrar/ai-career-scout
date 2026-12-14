// Orchestrates Agent 2 (writer-agent) <-> Agent 3 (critic-agent) reflection loop + guardrails.
import { createLlmRegistry } from "../adapters/llm/create-llm";
import { critiqueApplicationEmail } from "../agents/critic/email-critic";
import {
  draftApplicationEmail,
  type EmailDraft,
  type WriterJobContext,
} from "../agents/writer/email-writer";
import { loadAppSettings, loadUserProfile } from "../config/load-config";
import { db } from "../db/client";
import { getBestVerifiedContact } from "../db/repositories/contact-repo";
import { saveOutreachDraft, saveReviewRound } from "../db/repositories/email-repo";
import { listJobsByStatus, updateJobStatus } from "../db/repositories/job-repo";
import { finishRunLog, startRunLog } from "../db/repositories/run-log-repo";
import { getOrInitWorkerStatus } from "../db/repositories/worker-status-repo";
import { validateOutreachGuardrails } from "../guardrails/validate-email";
import type { CriticVerdict, RecipientType } from "../types/schemas";
import { createLogger } from "../utils/logger";

const log = createLogger("drafting-loop");

let isDraftingRunning = false;

export interface DraftingRunSummary {
  runId: number;
  jobsProcessed: number;
  draftsReadyForApproval: number;
  totalRoundsRun: number;
  estimatedCostUsd: number;
}

export function isDraftingInProgress(): boolean {
  return isDraftingRunning;
}

function parseJsonList(raw: string): string[] {
  try {
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === "string") : [];
  } catch {
    return [];
  }
}

export async function runDrafting(options: {
  maxJobsOverride?: number;
  ignorePause?: boolean;
} = {}): Promise<DraftingRunSummary> {
  if (isDraftingRunning) {
    throw new Error("Drafting pipeline is already running.");
  }

  const profile = loadUserProfile();
  const settings = loadAppSettings();
  const worker = await getOrInitWorkerStatus();

  if (worker.isPaused && !options.ignorePause) {
    throw new Error("Worker is currently paused.");
  }

  const maxJobs = options.maxJobsOverride ?? settings.maxDraftJobsPerRun;
  const enrichedJobs = await listJobsByStatus("ENRICHED", maxJobs);

  if (enrichedJobs.length === 0) {
    return {
      runId: 0,
      jobsProcessed: 0,
      draftsReadyForApproval: 0,
      totalRoundsRun: 0,
      estimatedCostUsd: 0,
    };
  }

  isDraftingRunning = true;
  const run = await startRunLog("DRAFTING");
  const llm = createLlmRegistry();

  let llmInputTokens = 0;
  let llmOutputTokens = 0;
  let estimatedCostUsd = 0;
  let jobsProcessed = 0;
  let draftsReadyForApproval = 0;
  let totalRoundsRun = 0;

  const addUsage = (u: { inputTokens: number; outputTokens: number; estimatedCostUsd: number }) => {
    llmInputTokens += u.inputTokens;
    llmOutputTokens += u.outputTokens;
    estimatedCostUsd += u.estimatedCostUsd;
  };

  try {
    for (const job of enrichedJobs) {
      const contact = await getBestVerifiedContact(job.id);
      if (!contact) {
        await updateJobStatus(job.id, "MANUAL_APPLY");
        continue;
      }

      jobsProcessed += 1;
      const recipientType: RecipientType =
        contact.recipientType === "TECHNICAL" ? "TECHNICAL" : "HR";

      const jobCtx: WriterJobContext = {
        companyName: job.company.name,
        companyDomain: job.company.domain,
        jobTitle: job.title,
        location: job.location,
        techStack: parseJsonList(job.techStackJson),
        painPoints: parseJsonList(job.painPointsJson),
        matchReasons: parseJsonList(job.matchReasonsJson),
        contactName: contact.name,
        contactRole: contact.roleTitle,
        recipientType,
      };

      const roundHistory: Array<{
        roundNumber: number;
        draft: EmailDraft;
        verdict: CriticVerdict;
      }> = [];

      let currentDraft: EmailDraft | undefined;
      let lastVerdict: CriticVerdict | undefined;

      for (let round = 1; round <= settings.maxCriticRounds; round++) {
        totalRoundsRun += 1;

        const written = await draftApplicationEmail({
          llm: llm.strong,
          profile,
          job: jobCtx,
          previousDraft: currentDraft,
          criticFeedback: lastVerdict,
        });
        addUsage(written.usage);
        currentDraft = written.draft;

        const reviewed = await critiqueApplicationEmail({
          llm: llm.strong,
          profile,
          job: jobCtx,
          draft: currentDraft,
          roundNumber: round,
        });
        addUsage(reviewed.usage);
        lastVerdict = reviewed.verdict;

        roundHistory.push({
          roundNumber: round,
          draft: currentDraft,
          verdict: lastVerdict,
        });

        log.info("Writer <-> Critic round finished", {
          company: job.company.name,
          round,
          score: lastVerdict.score,
          approved: lastVerdict.approved,
        });

        if (lastVerdict.approved && lastVerdict.score >= settings.criticApprovalScore) {
          break;
        }
      }

      if (!currentDraft) continue;

      const guardrail = await validateOutreachGuardrails({
        subject: currentDraft.subject,
        baseBody: currentDraft.body,
        companyDomain: job.company.domain,
        mxVerified: contact.mxVerified,
        settings,
        profile,
        requireCvFileOnDisk: false,
      });

      const includeAiPs =
        recipientType === "TECHNICAL"
          ? settings.includeAiPsForTechnical
          : settings.includeAiPsForHr;

      const savedEmail = await saveOutreachDraft({
        jobId: job.id,
        contactId: contact.id,
        subject: currentDraft.subject,
        body: currentDraft.body,
        includedAiPs: includeAiPs,
        cvFilePath: settings.cvFilePath,
        status: guardrail.ok ? "PENDING_APPROVAL" : "DRAFT",
      });

      for (const r of roundHistory) {
        await saveReviewRound({
          outreachEmailId: savedEmail.id,
          roundNumber: r.roundNumber,
          writerSubject: r.draft.subject,
          writerDraft: r.draft.body,
          criticScore: r.verdict.score,
          criticApproved: r.verdict.approved,
          criticFeedback: r.verdict.issues,
        });
      }

      if (!guardrail.ok) {
        await db.outreachEmail.update({
          where: { id: savedEmail.id },
          data: { lastError: guardrail.errors.join(" | ") },
        });
        log.warn("Draft saved with guardrail warnings", {
          company: job.company.name,
          errors: guardrail.errors,
        });
      }

      await updateJobStatus(job.id, "PENDING_APPROVAL");
      draftsReadyForApproval += 1;
    }

    await db.workerStatus.update({
      where: { id: "main-worker" },
      data: { lastDraftingAt: new Date() },
    });

    const summary: DraftingRunSummary = {
      runId: run.id,
      jobsProcessed,
      draftsReadyForApproval,
      totalRoundsRun,
      estimatedCostUsd: Number(estimatedCostUsd.toFixed(6)),
    };

    await finishRunLog(run.id, {
      status: "COMPLETED",
      llmInputTokens,
      llmOutputTokens,
      estimatedCostUsd: summary.estimatedCostUsd,
      summary: { ...summary },
    });

    log.info("Drafting run completed", { ...summary });
    return summary;
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    await finishRunLog(run.id, {
      status: "FAILED",
      llmInputTokens,
      llmOutputTokens,
      estimatedCostUsd: Number(estimatedCostUsd.toFixed(6)),
      errorMessage: message,
    });
    log.error("Drafting run failed", { error: message });
    throw err;
  } finally {
    isDraftingRunning = false;
  }
}
