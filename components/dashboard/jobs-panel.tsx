// Filterable table of discovered jobs with individual and bulk "Mark Done" controls.
"use client";

import { useState } from "react";
import type { DashboardSnapshot } from "@/lib/db/repositories/dashboard-repo";
import { StatusBadge } from "./status-badge";

interface JobsPanelProps {
  jobs: DashboardSnapshot["recentJobs"];
  busy: boolean;
  onMarkJobStatus: (jobId: number, status: "DONE" | "MANUAL_APPLY") => Promise<void>;
  onMarkAllDone: (filterStatus: string) => Promise<void>;
  onAskAgent: (jobId: number) => Promise<void>;
}

const FILTER_OPTIONS = [
  "ALL",
  "ENRICHED",
  "PENDING_APPROVAL",
  "MANUAL_APPLY",
  "SENT",
  "REPLIED",
  "DONE",
  "SKIPPED",
];

export function JobsPanel({
  jobs,
  busy,
  onMarkJobStatus,
  onMarkAllDone,
  onAskAgent,
}: JobsPanelProps) {
  const [filter, setFilter] = useState<string>("ALL");

  const filtered =
    filter === "ALL" ? jobs : jobs.filter((job) => job.status === filter);

  const actionableCount = filtered.filter(
    (j) => !["DONE", "SENT", "SENDING", "REPLIED", "FOLLOWED_UP"].includes(j.status)
  ).length;

  function handleBulkClick() {
    if (actionableCount === 0) return;
    const scopeLabel = filter === "ALL" ? "all open jobs" : `all ${filter} jobs`;
    if (window.confirm(`Mark ${scopeLabel} (${actionableCount}) as DONE?`)) {
      void onMarkAllDone(filter);
    }
  }

  return (
    <div className="rounded-lg border border-rule bg-surface">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-rule px-4 py-3">
        <div className="flex flex-wrap items-center gap-3">
          <h2 className="text-sm font-semibold text-ink">Discovered Jobs ({filtered.length})</h2>
          {actionableCount > 0 ? (
            <button
              type="button"
              disabled={busy}
              onClick={handleBulkClick}
              className="rounded-md border border-brand bg-brand-soft px-2.5 py-1 text-xs font-medium text-brand disabled:opacity-50"
            >
              {busy ? "Updating..." : `Mark All ${filter === "ALL" ? "Open" : filter} Done (${actionableCount})`}
            </button>
          ) : null}
        </div>
        <div className="flex flex-wrap gap-1.5">
          {FILTER_OPTIONS.map((status) => (
            <button
              key={status}
              type="button"
              onClick={() => setFilter(status)}
              className={`rounded-md border px-2.5 py-1 text-xs font-medium ${
                filter === status
                  ? "border-brand bg-brand-soft text-brand"
                  : "border-rule bg-surface text-ink-soft"
              }`}
            >
              {status}
            </button>
          ))}
        </div>
      </div>

      {filtered.length === 0 ? (
        <div className="p-8 text-center text-sm text-ink-soft">
          No jobs in this state yet.
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-rule bg-surface-subtle text-ink-soft">
              <tr>
                <th className="px-4 py-2.5 font-medium">Company & Role</th>
                <th className="px-4 py-2.5 font-medium">Location</th>
                <th className="px-4 py-2.5 font-medium">Score</th>
                <th className="px-4 py-2.5 font-medium">Contact</th>
                <th className="px-4 py-2.5 font-medium">Status</th>
                <th className="px-4 py-2.5 text-right font-medium">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-rule">
              {filtered.map((job) => (
                <tr key={job.id} className="align-top">
                  <td className="px-4 py-3">
                    <a
                      href={job.url}
                      target="_blank"
                      rel="noreferrer"
                      className="font-semibold text-ink hover:text-brand hover:underline"
                    >
                      {job.title}
                    </a>
                    <p className="text-ink-soft">
                      {job.companyName} ({job.companyDomain})
                    </p>
                    {job.matchReasons.length > 0 ? (
                      <p className="mt-1 text-ink-soft">{job.matchReasons.slice(0, 2).join(" · ")}</p>
                    ) : null}
                  </td>
                  <td className="px-4 py-3 text-ink-soft">
                    {job.location}
                    {job.isRemote ? " · Remote" : ""}
                  </td>
                  <td className="px-4 py-3 font-semibold text-ink">{job.matchScore}/100</td>
                  <td className="px-4 py-3 text-ink-soft">
                    {job.primaryContact ? (
                      <div>
                        <p className="font-medium text-ink">{job.primaryContact.email}</p>
                        <p>
                          {job.primaryContact.recipientType} ·{" "}
                          {job.primaryContact.mxVerified ? "MX OK" : "Unverified"}
                        </p>
                      </div>
                    ) : (
                      <span>—</span>
                    )}
                  </td>
                  <td className="px-4 py-3">
                    <StatusBadge label={job.status} />
                  </td>
                  <td className="px-4 py-3 text-right">
                    <div className="flex items-center justify-end gap-1.5">
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void onAskAgent(job.id)}
                        className="rounded-md border border-brand bg-brand-soft px-2.5 py-1 text-xs font-medium text-brand disabled:opacity-50"
                      >
                        Ask Agent
                      </button>
                      {job.status === "DONE" ? (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void onMarkJobStatus(job.id, "MANUAL_APPLY")}
                          className="rounded-md border border-rule bg-surface px-2.5 py-1 text-xs font-medium text-ink-soft hover:text-ink disabled:opacity-50"
                        >
                          Undo
                        </button>
                      ) : (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void onMarkJobStatus(job.id, "DONE")}
                          className="rounded-md border border-rule bg-surface px-2.5 py-1 text-xs font-medium text-ink hover:border-brand hover:text-brand disabled:opacity-50"
                        >
                          Mark Done
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
