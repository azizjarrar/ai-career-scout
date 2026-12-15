// Read-only dashboard snapshot aggregator combining SQLite state and local config.
import { existsSync } from "node:fs";
import { getEnv } from "../../config/env";
import { loadAppSettings, loadUserProfile, resolveCvAbsolutePath } from "../../config/load-config";
import { db } from "../client";
import { countEmailsSentToday } from "./email-repo";
import { countSearchCallsToday } from "./run-log-repo";
import { getOrInitWorkerStatus } from "./worker-status-repo";

export async function getDashboardSnapshot() {
  const env = getEnv();
  const profile = loadUserProfile();
  const settings = loadAppSettings();
  const cvPath = resolveCvAbsolutePath(settings);
  const cvExists = existsSync(cvPath);

  const fifteenMinAgo = new Date(Date.now() - 15 * 60_000);
  // Clean up orphaned RUNNING logs from unexpected process restarts (> 15 min old).
  await db.runLog.updateMany({
    where: { status: "RUNNING", startedAt: { lt: fifteenMinAgo } },
    data: { status: "FAILED", errorMessage: "Interrupted (process restarted)", finishedAt: new Date() },
  });

  const [
    worker,
    activeRuns,
    emailsSentToday,
    searchCallsToday,
    totalJobs,
    qualifiedJobs,
    manualApplyJobs,
    pendingApprovalCount,
    approvedCount,
    sentCount,
    repliedCount,
    costAgg,
    chatCostAgg,
    chatThreadsCount,
    pendingEmails,
    recentJobs,
    recentRuns,
    searchQueries,
  ] = await Promise.all([
    getOrInitWorkerStatus(),
    db.runLog.findMany({
      where: { status: "RUNNING" },
      orderBy: { startedAt: "desc" },
    }),
    countEmailsSentToday(),
    countSearchCallsToday(),
    db.job.count(),
    db.job.count({ where: { matchScore: { gte: settings.minMatchScore } } }),
    db.job.count({ where: { status: "MANUAL_APPLY" } }),
    db.outreachEmail.count({ where: { status: "PENDING_APPROVAL" } }),
    db.outreachEmail.count({ where: { status: "APPROVED" } }),
    db.outreachEmail.count({
      where: { status: { in: ["SENT", "FOLLOW_UP_PENDING", "FOLLOWED_UP", "REPLIED"] } },
    }),
    db.outreachEmail.count({ where: { status: "REPLIED" } }),
    db.runLog.aggregate({
      _sum: {
        llmInputTokens: true,
        llmOutputTokens: true,
        estimatedCostUsd: true,
        searchCallsUsed: true,
      },
    }),
    db.chatMessage.aggregate({
      _sum: {
        inputTokens: true,
        outputTokens: true,
        estimatedCostUsd: true,
      },
    }),
    db.chatThread.count(),
    db.outreachEmail.findMany({
      where: { status: { in: ["DRAFT", "PENDING_APPROVAL", "APPROVED", "FOLLOW_UP_PENDING"] } },
      include: {
        job: { include: { company: true } },
        contact: true,
        reviewRounds: { orderBy: { roundNumber: "asc" } },
      },
      orderBy: [{ status: "asc" }, { createdAt: "desc" }],
      take: 30,
    }),
    db.job.findMany({
      include: {
        company: true,
        contacts: { orderBy: { mxVerified: "desc" }, take: 2 },
        outreachEmail: { select: { id: true, status: true, sentAt: true, repliedAt: true } },
      },
      orderBy: [{ matchScore: "desc" }, { createdAt: "desc" }],
      take: 50,
    }),
    db.runLog.findMany({
      orderBy: { startedAt: "desc" },
      take: 25,
    }),
    db.searchQuery.findMany({
      orderBy: [{ qualifiedFound: "desc" }, { avgMatchScore: "desc" }],
      take: 30,
    }),
  ]);

  const heartbeatAgeSec = Math.floor((Date.now() - worker.lastHeartbeatAt.getTime()) / 1000);
  const workerOnline = heartbeatAgeSec <= 90;

  return {
    generatedAt: new Date().toISOString(),
    candidate: {
      fullName: profile.fullName,
      headline: profile.headline,
      projectRepoUrl: profile.projectRepoUrl,
      targetRegions: profile.targetRegions,
      targetRoles: profile.targetRoles,
      blacklistedCount: profile.blacklistedCompanies.length,
    },
    system: {
      dryRun: settings.dryRun,
      timezone: env.TIMEZONE,
      fastModel: env.AZURE_MODEL_FAST,
      strongModel: env.AZURE_MODEL_STRONG,
      cvFilePath: settings.cvFilePath,
      cvExists,
      workerOnline,
      workerHeartbeatAgeSec: heartbeatAgeSec,
      workerPaused: worker.isPaused,
      activeRuns: activeRuns.map((r) => ({
        id: r.id,
        runType: r.runType,
        startedAt: r.startedAt.toISOString(),
        elapsedSec: Math.max(0, Math.floor((Date.now() - r.startedAt.getTime()) / 1000)),
      })),
      nextAllowedSendAt: worker.nextAllowedSendAt?.toISOString() ?? null,
      lastDiscoveryAt: worker.lastDiscoveryAt?.toISOString() ?? null,
      lastDraftingAt: worker.lastDraftingAt?.toISOString() ?? null,
      lastReplyCheckAt: worker.lastReplyCheckAt?.toISOString() ?? null,
    },
    limits: {
      minMatchScore: settings.minMatchScore,
      maxEmailsSentPerDay: settings.maxEmailsSentPerDay,
      maxSearchCallsPerDay: settings.maxSearchCallsPerDay,
      maxCriticRounds: settings.maxCriticRounds,
      companyCooldownDays: settings.companyCooldownDays,
      followUpAfterBusinessDays: settings.followUpAfterBusinessDays,
      sendWindow: `${String(settings.sendWindowStartHour).padStart(2, "0")}:00–${String(settings.sendWindowEndHour).padStart(2, "0")}:00`,
      sendDelayRange: `${settings.minSendDelayMinutes}–${settings.maxSendDelayMinutes} min`,
    },
    stats: {
      totalJobs,
      qualifiedJobs,
      manualApplyJobs,
      pendingApprovalCount,
      approvedCount,
      sentCount,
      repliedCount,
      emailsSentToday,
      searchCallsToday,
      chatThreadsCount,
      totalSearchCalls: costAgg._sum.searchCallsUsed ?? 0,
      totalInputTokens:
        (costAgg._sum.llmInputTokens ?? 0) + (chatCostAgg._sum.inputTokens ?? 0),
      totalOutputTokens:
        (costAgg._sum.llmOutputTokens ?? 0) + (chatCostAgg._sum.outputTokens ?? 0),
      totalEstimatedCostUsd: Number(
        (
          (costAgg._sum.estimatedCostUsd ?? 0) +
          (chatCostAgg._sum.estimatedCostUsd ?? 0)
        ).toFixed(4)
      ),
    },
    pendingEmails: pendingEmails.map((e) => ({
      id: e.id,
      status: e.status,
      subject: e.subject,
      body: e.body,
      includedAiPs: e.includedAiPs,
      lastError: e.lastError,
      createdAt: e.createdAt.toISOString(),
      jobId: e.jobId,
      jobTitle: e.job.title,
      jobUrl: e.job.url,
      matchScore: e.job.matchScore,
      companyId: e.job.companyId,
      companyName: e.job.company.name,
      companyDomain: e.job.company.domain,
      contactEmail: e.contact.email,
      contactName: e.contact.name,
      contactRole: e.contact.roleTitle,
      recipientType: e.contact.recipientType,
      mxVerified: e.contact.mxVerified,
      reviewRounds: e.reviewRounds.map((r) => ({
        roundNumber: r.roundNumber,
        criticScore: r.criticScore,
        criticApproved: r.criticApproved,
        feedback: safeParseStringArray(r.criticFeedbackJson),
      })),
    })),
    recentJobs: recentJobs.map((j) => ({
      id: j.id,
      title: j.title,
      url: j.url,
      location: j.location,
      isRemote: j.isRemote,
      matchScore: j.matchScore,
      roleCategory: j.roleCategory,
      status: j.status,
      companyName: j.company.name,
      companyDomain: j.company.domain,
      matchReasons: safeParseStringArray(j.matchReasonsJson),
      dealbreakers: safeParseStringArray(j.dealbreakersJson),
      primaryContact: j.contacts[0]
        ? {
            email: j.contacts[0].email,
            recipientType: j.contacts[0].recipientType,
            mxVerified: j.contacts[0].mxVerified,
          }
        : null,
      createdAt: j.createdAt.toISOString(),
    })),
    recentRuns: recentRuns.map((r) => ({
      id: r.id,
      runType: r.runType,
      status: r.status,
      searchCallsUsed: r.searchCallsUsed,
      llmInputTokens: r.llmInputTokens,
      llmOutputTokens: r.llmOutputTokens,
      estimatedCostUsd: r.estimatedCostUsd,
      summary: safeParseRecord(r.summaryJson),
      errorMessage: r.errorMessage,
      startedAt: r.startedAt.toISOString(),
      finishedAt: r.finishedAt?.toISOString() ?? null,
    })),
    searchQueries: searchQueries.map((q) => ({
      id: q.id,
      query: q.query,
      category: q.category,
      countryCode: q.countryCode,
      timesRun: q.timesRun,
      qualifiedFound: q.qualifiedFound,
      avgMatchScore: q.avgMatchScore,
      isActive: q.isActive,
      lastRunAt: q.lastRunAt?.toISOString() ?? null,
    })),
  };
}

export type DashboardSnapshot = Awaited<ReturnType<typeof getDashboardSnapshot>>;

function safeParseStringArray(raw: string): string[] {
  try {
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === "string") : [];
  } catch {
    return [];
  }
}

function safeParseRecord(raw: string): Record<string, unknown> {
  try {
    const parsed = JSON.parse(raw) as unknown;
    return parsed && typeof parsed === "object" && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : {};
  } catch {
    return {};
  }
}
