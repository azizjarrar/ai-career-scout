// Interactive client dashboard displaying live agents, jobs, approvals, runs, and guardrails.
"use client";

import { useCallback, useEffect, useState } from "react";
import type { DashboardSnapshot } from "@/lib/db/repositories/dashboard-repo";
import { ApprovalQueuePanel } from "./approval-queue-panel";
import { JobQaPanel } from "./job-qa-panel";
import { JobsPanel } from "./jobs-panel";
import { RunsPanel } from "./runs-panel";
import { StatCard } from "./stat-card";
import { StatusBadge } from "./status-badge";

type TabId = "queue" | "jobs" | "qa" | "runs" | "system";

interface DashboardClientProps {
  initialData: DashboardSnapshot;
}

export function DashboardClient({ initialData }: DashboardClientProps) {
  const [data, setData] = useState<DashboardSnapshot>(initialData);
  const [tab, setTab] = useState<TabId>("queue");
  const [refreshing, setRefreshing] = useState(false);
  const [autoRefresh, setAutoRefresh] = useState(true);
  const [pauseBusy, setPauseBusy] = useState(false);
  const [scoutBusy, setScoutBusy] = useState(false);
  const [enrichBusy, setEnrichBusy] = useState(false);
  const [draftBusy, setDraftBusy] = useState(false);
  const [sendBusy, setSendBusy] = useState(false);
  const [jobsBusy, setJobsBusy] = useState(false);
  const [activeQaThreadId, setActiveQaThreadId] = useState<number | null>(null);
  const [bannerMessage, setBannerMessage] = useState<string | null>(null);
  const [busyEmailId, setBusyEmailId] = useState<number | null>(null);

  const refresh = useCallback(async () => {
    setRefreshing(true);
    try {
      const res = await fetch("/api/dashboard", { cache: "no-store" });
      if (res.ok) {
        const next = (await res.json()) as DashboardSnapshot;
        setData(next);
      }
    } finally {
      setRefreshing(false);
    }
  }, []);

  const isServerDiscoveryRunning = data.system.activeRuns.some(
    (r) => r.runType === "DISCOVERY" || r.runType === "MANUAL_DISCOVERY"
  );
  const isServerEnrichRunning = data.system.activeRuns.some((r) => r.runType === "MANUAL_ENRICH");
  const isServerDraftingRunning = data.system.activeRuns.some((r) => r.runType === "DRAFTING");
  const isServerSendingRunning = data.system.activeRuns.some((r) => r.runType === "SENDING");
  const hasAnyActiveRun =
    data.system.activeRuns.length > 0 || scoutBusy || enrichBusy || draftBusy || sendBusy;

  useEffect(() => {
    if (!autoRefresh && !hasAnyActiveRun) return;
    const intervalMs = hasAnyActiveRun ? 3_000 : 15_000;
    const timer = setInterval(() => {
      void refresh();
    }, intervalMs);
    return () => clearInterval(timer);
  }, [autoRefresh, hasAnyActiveRun, refresh]);

  async function triggerDiscoveryNow() {
    setScoutBusy(true);
    setBannerMessage("Running scout-agent across Europe (takes ~30–60s)...");
    try {
      const res = await fetch("/api/runs/discovery", { method: "POST" });
      const payload = (await res.json()) as {
        error?: string;
        pagesFetched?: number;
        enrichedCount?: number;
        manualApplyCount?: number;
        skippedCount?: number;
        estimatedCostUsd?: number;
      };
      if (!res.ok) {
        setBannerMessage(`Scout error: ${payload.error ?? "Request failed"}`);
      } else {
        setBannerMessage(
          `Scout finished: ${payload.pagesFetched ?? 0} pages scanned · ${payload.enrichedCount ?? 0} enriched · ${payload.manualApplyCount ?? 0} manual apply · ${payload.skippedCount ?? 0} skipped ($${(payload.estimatedCostUsd ?? 0).toFixed(4)})`
        );
        setTab("jobs");
      }
      await refresh();
    } catch (err) {
      setBannerMessage(`Scout error: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setScoutBusy(false);
    }
  }

  async function triggerEnrichManual() {
    setEnrichBusy(true);
    setBannerMessage("Scanning MANUAL_APPLY companies for verified hiring emails...");
    try {
      const res = await fetch("/api/runs/enrich", { method: "POST" });
      const payload = (await res.json()) as {
        error?: string;
        checkedCount?: number;
        newlyEnrichedCount?: number;
        estimatedCostUsd?: number;
      };
      if (!res.ok) {
        setBannerMessage(`Enrich error: ${payload.error ?? "Failed"}`);
      } else {
        setBannerMessage(
          `Contact scan done: checked ${payload.checkedCount ?? 0} manual jobs · unlocked ${payload.newlyEnrichedCount ?? 0} verified email(s) ($${(payload.estimatedCostUsd ?? 0).toFixed(4)})`
        );
      }
      await refresh();
    } catch (err) {
      setBannerMessage(`Enrich error: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setEnrichBusy(false);
    }
  }

  async function triggerDraftingNow() {
    setDraftBusy(true);
    setBannerMessage("Running writer-agent <-> critic-agent reflection loop...");
    try {
      const res = await fetch("/api/runs/drafting", { method: "POST" });
      const payload = (await res.json()) as {
        error?: string;
        jobsProcessed?: number;
        draftsReadyForApproval?: number;
        totalRoundsRun?: number;
        estimatedCostUsd?: number;
      };
      if (!res.ok) {
        setBannerMessage(`Drafting error: ${payload.error ?? "Request failed"}`);
      } else {
        setBannerMessage(
          `Drafting finished: ${payload.draftsReadyForApproval ?? 0} draft(s) ready (${payload.totalRoundsRun ?? 0} critic rounds, $${(payload.estimatedCostUsd ?? 0).toFixed(4)})`
        );
        setTab("queue");
      }
      await refresh();
    } catch (err) {
      setBannerMessage(`Drafting error: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setDraftBusy(false);
    }
  }

  async function triggerSendNext() {
    setSendBusy(true);
    setBannerMessage(
      data.system.dryRun
        ? "Running DRY_RUN send check on next approved email..."
        : "Sending next approved email via Gmail SMTP..."
    );
    try {
      const res = await fetch("/api/runs/sending", { method: "POST" });
      const payload = (await res.json()) as { error?: string; reason?: string };
      setBannerMessage(
        !res.ok ? `Send error: ${payload.error ?? "Failed"}` : (payload.reason ?? "Done")
      );
      await refresh();
    } catch (err) {
      setBannerMessage(`Send error: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setSendBusy(false);
    }
  }

  async function handleSaveEdit(emailId: number, subject: string, body: string) {
    setBusyEmailId(emailId);
    try {
      await fetch(`/api/emails/${emailId}/edit`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ subject, body }),
      });
      await refresh();
    } finally {
      setBusyEmailId(null);
    }
  }

  async function handleRegenerate(emailId: number) {
    setBusyEmailId(emailId);
    setBannerMessage("Re-running writer-agent <-> critic-agent for a cleaner draft...");
    try {
      const res = await fetch(`/api/emails/${emailId}/regenerate`, { method: "POST" });
      const payload = (await res.json()) as {
        error?: string;
        finalScore?: number;
        estimatedCostUsd?: number;
      };
      if (!res.ok) {
        setBannerMessage(`Rewrite error: ${payload.error ?? "Failed"}`);
      } else {
        setBannerMessage(
          `Rewritten cleanly (Critic score ${payload.finalScore ?? 0}/10, $${(payload.estimatedCostUsd ?? 0).toFixed(4)})`
        );
      }
      await refresh();
    } finally {
      setBusyEmailId(null);
    }
  }

  async function handleMarkJobStatus(jobId: number, status: "DONE" | "MANUAL_APPLY") {
    setJobsBusy(true);
    try {
      await fetch("/api/jobs/status", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ mode: "single", jobId, status }),
      });
      await refresh();
    } finally {
      setJobsBusy(false);
    }
  }

  async function handleMarkAllDone(filterStatus: string) {
    setJobsBusy(true);
    try {
      const res = await fetch("/api/jobs/status", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ mode: "bulk", filterStatus, status: "DONE" }),
      });
      const payload = (await res.json()) as { updatedCount?: number };
      setBannerMessage(`Marked ${payload.updatedCount ?? 0} job(s) as DONE.`);
      await refresh();
    } finally {
      setJobsBusy(false);
    }
  }

  async function handleAskAgentForJob(jobId: number) {
    setJobsBusy(true);
    try {
      const res = await fetch("/api/chat/threads", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ jobId, reuseExistingForJob: true }),
      });
      if (res.ok) {
        const payload = (await res.json()) as { thread: { id: number } };
        setActiveQaThreadId(payload.thread.id);
        setTab("qa");
        await refresh();
      }
    } finally {
      setJobsBusy(false);
    }
  }

  async function togglePause() {
    setPauseBusy(true);
    try {
      await fetch("/api/worker/pause", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ isPaused: !data.system.workerPaused }),
      });
      await refresh();
    } finally {
      setPauseBusy(false);
    }
  }

  async function handleEmailDecision(
    emailId: number,
    action: "approve" | "skip" | "blacklist" | "toggle_ai_ps"
  ) {
    setBusyEmailId(emailId);
    try {
      await fetch(`/api/emails/${emailId}/decision`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action }),
      });
      await refresh();
    } finally {
      setBusyEmailId(null);
    }
  }

  return (
    <main className="mx-auto max-w-6xl px-4 py-8 sm:px-6">
      {/* Header & Live Controls */}
      <header className="flex flex-wrap items-start justify-between gap-4 border-b border-rule pb-6">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs font-semibold uppercase tracking-wider text-brand">
              ai-career-scout
            </span>
            <StatusBadge
              label={data.system.dryRun ? "DRY_RUN" : "LIVE"}
              tone={data.system.dryRun ? "warn" : "ok"}
            />
            <StatusBadge
              label={data.system.workerOnline ? "ONLINE" : "OFFLINE"}
              tone={data.system.workerOnline ? "ok" : "muted"}
            />
            {data.system.workerPaused ? <StatusBadge label="PAUSED" tone="warn" /> : null}
            <StatusBadge
              label={data.system.cvExists ? "CV PDF READY" : "CV PDF MISSING"}
              tone={data.system.cvExists ? "ok" : "danger"}
            />
            {hasAnyActiveRun ? (
              <span className="inline-flex items-center gap-1.5 rounded-md border border-brand bg-brand-soft px-2 py-0.5 text-xs font-medium text-brand">
                <span className="h-2 w-2 animate-pulse rounded-full bg-brand" />
                {data.system.activeRuns.length > 0
                  ? `RUNNING: ${data.system.activeRuns.map((r) => `${r.runType} (${r.elapsedSec}s)`).join(", ")}`
                  : scoutBusy
                    ? "RUNNING: DISCOVERY"
                    : draftBusy
                      ? "RUNNING: DRAFTING"
                      : "RUNNING: SENDING"}
              </span>
            ) : (
              <StatusBadge label="IDLE" tone="muted" />
            )}
          </div>
          <h1 className="mt-2 text-2xl font-semibold text-ink">{data.candidate.fullName}</h1>
          <p className="mt-0.5 text-sm text-ink-soft">{data.candidate.headline}</p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={scoutBusy || isServerDiscoveryRunning}
            onClick={() => void triggerDiscoveryNow()}
            className="rounded-md bg-brand px-3 py-1.5 text-xs font-medium text-white disabled:opacity-50"
          >
            {scoutBusy || isServerDiscoveryRunning ? "Scouting..." : "Run Scout Now"}
          </button>
          {data.stats.manualApplyJobs > 0 ? (
            <button
              type="button"
              disabled={enrichBusy || isServerEnrichRunning}
              onClick={() => void triggerEnrichManual()}
              className="rounded-md border border-rule bg-surface px-3 py-1.5 text-xs font-medium text-ink disabled:opacity-50"
            >
              {enrichBusy || isServerEnrichRunning
                ? "Finding Emails..."
                : `Find Emails (${data.stats.manualApplyJobs})`}
            </button>
          ) : null}
          <button
            type="button"
            disabled={draftBusy || isServerDraftingRunning}
            onClick={() => void triggerDraftingNow()}
            className="rounded-md border border-brand bg-brand-soft px-3 py-1.5 text-xs font-medium text-brand disabled:opacity-50"
          >
            {draftBusy || isServerDraftingRunning ? "Drafting..." : "Draft Pending"}
          </button>
          <button
            type="button"
            disabled={sendBusy || isServerSendingRunning}
            onClick={() => void triggerSendNext()}
            className="rounded-md border border-rule bg-surface px-3 py-1.5 text-xs font-medium text-ink disabled:opacity-50"
          >
            {sendBusy || isServerSendingRunning
              ? "Sending..."
              : data.system.dryRun
                ? "Test Send (Dry)"
                : "Send Next"}
          </button>
          <button
            type="button"
            disabled={pauseBusy}
            onClick={() => void togglePause()}
            className="rounded-md border border-rule bg-surface px-3 py-1.5 text-xs font-medium text-ink disabled:opacity-50"
          >
            {data.system.workerPaused ? "Resume" : "Pause"}
          </button>
          <button
            type="button"
            disabled={refreshing}
            onClick={() => void refresh()}
            className="rounded-md border border-rule bg-surface px-3 py-1.5 text-xs font-medium text-ink-soft disabled:opacity-50"
          >
            {refreshing ? "..." : "Refresh"}
          </button>
        </div>
      </header>

      {hasAnyActiveRun ? (
        <div className="mt-4 flex flex-wrap items-center justify-between gap-2 rounded-md border border-brand bg-brand-soft px-4 py-2.5 text-xs text-ink">
          <div className="flex items-center gap-2">
            <span className="h-2 w-2 animate-pulse rounded-full bg-brand" />
            <span className="font-medium">
              {data.system.activeRuns.length > 0
                ? `Active run in progress: ${data.system.activeRuns
                    .map((r) => `#${r.id} ${r.runType} (${r.elapsedSec}s elapsed)`)
                    .join(" · ")}`
                : "Pipeline run in progress..."}
            </span>
          </div>
          <span className="text-ink-soft">Auto-refreshing every 3s</span>
        </div>
      ) : null}

      {bannerMessage ? (
        <div className="mt-4 flex items-center justify-between rounded-md border border-rule bg-brand-soft px-4 py-2.5 text-xs text-ink">
          <span>{bannerMessage}</span>
          <button
            type="button"
            onClick={() => setBannerMessage(null)}
            className="ml-4 font-medium text-ink-soft hover:text-ink"
          >
            Dismiss
          </button>
        </div>
      ) : null}

      {/* KPI Grid */}
      <section className="mt-6 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
        <StatCard
          label="Discovered Jobs"
          value={data.stats.totalJobs}
          hint={`${data.stats.qualifiedJobs} qualified (>= ${data.limits.minMatchScore})`}
        />
        <StatCard
          label="Pending Approval"
          value={data.stats.pendingApprovalCount}
          hint={`${data.stats.approvedCount} queued to send`}
        />
        <StatCard
          label="Sent / Replied"
          value={`${data.stats.sentCount} / ${data.stats.repliedCount}`}
          hint={`${data.stats.emailsSentToday}/${data.limits.maxEmailsSentPerDay} sent today`}
        />
        <StatCard
          label="Manual Apply"
          value={data.stats.manualApplyJobs}
          hint="High-fit without email"
        />
        <StatCard
          label="Scheduled Searches"
          value={`${data.stats.searchCallsToday}/${data.limits.maxSearchCallsPerDay}`}
          hint={`${data.stats.totalSearchCalls} total (manual uncapped)`}
        />
        <StatCard
          label="Total AI Cost"
          value={`$${data.stats.totalEstimatedCostUsd.toFixed(4)}`}
          hint={`${(data.stats.totalInputTokens + data.stats.totalOutputTokens).toLocaleString()} tokens`}
        />
      </section>

      {/* Navigation Tabs */}
      <nav className="mt-6 flex flex-wrap gap-2 border-b border-rule pb-3">
        {(
          [
            { id: "queue", label: `Approval Queue (${data.pendingEmails.length})` },
            { id: "jobs", label: `Jobs (${data.recentJobs.length})` },
            { id: "qa", label: `Job Q&A (${data.stats.chatThreadsCount})` },
            { id: "runs", label: `Runs & AI Cost (${data.recentRuns.length})` },
            { id: "system", label: "Agents, Schedule & Guardrails" },
          ] as const
        ).map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => setTab(item.id)}
            className={`rounded-md border px-3.5 py-1.5 text-xs font-medium ${
              tab === item.id
                ? "border-brand bg-brand-soft text-brand"
                : "border-rule bg-surface text-ink-soft"
            }`}
          >
            {item.label}
          </button>
        ))}
      </nav>

      {/* Active Tab Content */}
      <section className="mt-5">
        {tab === "queue" ? (
          <ApprovalQueuePanel
            emails={data.pendingEmails}
            projectRepoUrl={data.candidate.projectRepoUrl}
            busyId={busyEmailId}
            onDecision={handleEmailDecision}
            onSaveEdit={handleSaveEdit}
            onRegenerate={handleRegenerate}
          />
        ) : null}

        {tab === "jobs" ? (
          <JobsPanel
            jobs={data.recentJobs}
            busy={jobsBusy}
            onMarkJobStatus={handleMarkJobStatus}
            onMarkAllDone={handleMarkAllDone}
            onAskAgent={handleAskAgentForJob}
          />
        ) : null}

        {tab === "qa" ? (
          <JobQaPanel
            jobs={data.recentJobs}
            initialThreadId={activeQaThreadId}
            onThreadCountChange={() => void refresh()}
          />
        ) : null}

        {tab === "runs" ? (
          <RunsPanel runs={data.recentRuns} queries={data.searchQueries} />
        ) : null}

        {tab === "system" ? (
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <div className="rounded-lg border border-rule bg-surface p-5">
              <h2 className="text-sm font-semibold text-ink">3-Agent Model Routing</h2>
              <ul className="mt-3 space-y-2 text-xs text-ink-soft">
                <li>
                  <span className="font-semibold text-ink">1. scout-agent</span> →{" "}
                  <span className="font-mono text-brand">{data.system.fastModel}</span> (1 run/day at
                  07:30 Mon–Fri)
                </li>
                <li>
                  <span className="font-semibold text-ink">2. writer-agent</span> →{" "}
                  <span className="font-mono text-brand">{data.system.strongModel}</span> (runs after
                  discovery + 30m poll)
                </li>
                <li>
                  <span className="font-semibold text-ink">3. critic-agent</span> →{" "}
                  <span className="font-mono text-brand">{data.system.strongModel}</span> (max{" "}
                  {data.limits.maxCriticRounds} rounds, early exit &gt;= 9/10)
                </li>
              </ul>

              <h3 className="mt-5 text-sm font-semibold text-ink">Schedule ({data.system.timezone})</h3>
              <ul className="mt-2 space-y-1.5 text-xs text-ink-soft">
                <li>Discovery: Mon–Fri 07:30</li>
                <li>Drafting: ~08:00 + every 30 min (idle = 0 calls)</li>
                <li>
                  Paced Sender: Mon–Fri {data.limits.sendWindow} ({data.limits.sendDelayRange} random
                  gaps)
                </li>
                <li>IMAP Reply Check: every 2h (08:00–20:00) · Follow-up after {data.limits.followUpAfterBusinessDays} business days</li>
              </ul>
            </div>

            <div className="rounded-lg border border-rule bg-surface p-5">
              <h2 className="text-sm font-semibold text-ink">Safety Guardrails & Scope</h2>
              <ul className="mt-3 space-y-1.5 text-xs text-ink-soft">
                <li>
                  Mode: <span className="font-semibold text-ink">{data.system.dryRun ? "DRY RUN" : "LIVE"}</span>
                </li>
                <li>Daily email cap: {data.limits.maxEmailsSentPerDay}/day</li>
                <li>Daily Serper cap: {data.limits.maxSearchCallsPerDay}/day</li>
                <li>Company cooldown: {data.limits.companyCooldownDays} days</li>
                <li>Blacklisted employers/domains: {data.candidate.blacklistedCount}</li>
                <li>
                  Static CV PDF:{" "}
                  <span className="font-mono text-ink">{data.system.cvFilePath}</span> (
                  {data.system.cvExists ? "Found" : "Missing — copy PDF here"})
                </li>
                <li>
                  Target regions: {data.candidate.targetRegions.slice(0, 6).join(", ")} (+
                  {Math.max(0, data.candidate.targetRegions.length - 6)} more)
                </li>
              </ul>
            </div>
          </div>
        ) : null}
      </section>
    </main>
  );
}
