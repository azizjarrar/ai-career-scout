// Re-runs the writer-agent <-> critic-agent reflection loop for a single existing outreach email.
import { NextResponse } from "next/server";
import { createLlmRegistry } from "@/lib/adapters/llm/create-llm";
import { critiqueApplicationEmail } from "@/lib/agents/critic/email-critic";
import {
  draftApplicationEmail,
  type EmailDraft,
  type WriterJobContext,
} from "@/lib/agents/writer/email-writer";
import { loadAppSettings, loadUserProfile } from "@/lib/config/load-config";
import { db } from "@/lib/db/client";
import { saveReviewRound } from "@/lib/db/repositories/email-repo";
import { finishRunLog, startRunLog } from "@/lib/db/repositories/run-log-repo";
import { validateOutreachGuardrails } from "@/lib/guardrails/validate-email";
import type { CriticVerdict, RecipientType } from "@/lib/types/schemas";

function parseJsonList(raw: string): string[] {
  try {
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === "string") : [];
  } catch {
    return [];
  }
}

export async function POST(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  const emailId = Number(id);
  if (!Number.isInteger(emailId) || emailId <= 0) {
    return NextResponse.json({ error: "Invalid email ID" }, { status: 400 });
  }

  const existing = await db.outreachEmail.findUnique({
    where: { id: emailId },
    include: { job: { include: { company: true } }, contact: true },
  });
  if (!existing) {
    return NextResponse.json({ error: "Email not found" }, { status: 404 });
  }
  if (existing.status === "SENT" || existing.status === "SENDING") {
    return NextResponse.json({ error: "Cannot regenerate an already sent email." }, { status: 409 });
  }

  const profile = loadUserProfile();
  const settings = loadAppSettings();
  const llm = createLlmRegistry();
  const run = await startRunLog("DRAFTING");

  let totalIn = 0;
  let totalOut = 0;
  let totalCost = 0;

  try {
    const recipientType: RecipientType =
      existing.contact.recipientType === "TECHNICAL" ? "TECHNICAL" : "HR";

    const jobCtx: WriterJobContext = {
      companyName: existing.job.company.name,
      companyDomain: existing.job.company.domain,
      jobTitle: existing.job.title,
      location: existing.job.location,
      techStack: parseJsonList(existing.job.techStackJson),
      painPoints: parseJsonList(existing.job.painPointsJson),
      matchReasons: parseJsonList(existing.job.matchReasonsJson),
      contactName: existing.contact.name,
      contactRole: existing.contact.roleTitle,
      recipientType,
    };

    await db.agentReviewRound.deleteMany({ where: { outreachEmailId: emailId } });

    let currentDraft: EmailDraft | undefined;
    let lastVerdict: CriticVerdict | undefined;

    for (let round = 1; round <= settings.maxCriticRounds; round++) {
      const written = await draftApplicationEmail({
        llm: llm.strong,
        profile,
        job: jobCtx,
        previousDraft: currentDraft,
        criticFeedback: lastVerdict,
      });
      totalIn += written.usage.inputTokens;
      totalOut += written.usage.outputTokens;
      totalCost += written.usage.estimatedCostUsd;
      currentDraft = written.draft;

      const reviewed = await critiqueApplicationEmail({
        llm: llm.strong,
        profile,
        job: jobCtx,
        draft: currentDraft,
        roundNumber: round,
      });
      totalIn += reviewed.usage.inputTokens;
      totalOut += reviewed.usage.outputTokens;
      totalCost += reviewed.usage.estimatedCostUsd;
      lastVerdict = reviewed.verdict;

      await saveReviewRound({
        outreachEmailId: emailId,
        roundNumber: round,
        writerSubject: currentDraft.subject,
        writerDraft: currentDraft.body,
        criticScore: lastVerdict.score,
        criticApproved: lastVerdict.approved,
        criticFeedback: lastVerdict.issues,
      });

      if (lastVerdict.approved && lastVerdict.score >= settings.criticApprovalScore) {
        break;
      }
    }

    if (!currentDraft) {
      throw new Error("Writer returned no draft.");
    }

    const guardrail = await validateOutreachGuardrails({
      subject: currentDraft.subject,
      baseBody: currentDraft.body,
      companyDomain: existing.job.company.domain,
      mxVerified: existing.contact.mxVerified,
      settings,
      profile,
      requireCvFileOnDisk: false,
    });

    await db.outreachEmail.update({
      where: { id: emailId },
      data: {
        subject: currentDraft.subject,
        body: currentDraft.body,
        status: guardrail.ok ? "PENDING_APPROVAL" : "DRAFT",
        lastError: guardrail.ok ? null : guardrail.errors.join(" | "),
      },
    });

    await finishRunLog(run.id, {
      status: "COMPLETED",
      llmInputTokens: totalIn,
      llmOutputTokens: totalOut,
      estimatedCostUsd: Number(totalCost.toFixed(6)),
      summary: { regeneratedEmailId: emailId, finalScore: lastVerdict?.score ?? 0 },
    });

    return NextResponse.json({
      ok: true,
      finalScore: lastVerdict?.score ?? 0,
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
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
