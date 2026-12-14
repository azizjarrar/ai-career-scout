// Filterable table of discovered, qualified, and manual-apply jobs from SQLite.
"use client";

import { useState } from "react";
import type { DashboardSnapshot } from "@/lib/db/repositories/dashboard-repo";
import { StatusBadge } from "./status-badge";

interface JobsPanelProps {
  jobs: DashboardSnapshot["recentJobs"];
}

export function JobsPanel({ jobs }: JobsPanelProps) {
  const [filter, setFilter] = useState<string>("ALL");

  const filtered =
    filter === "ALL" ? jobs : jobs.filter((job) => job.status === filter);

  return (
    <div className="rounded-lg border border-rule bg-surface">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-rule px-4 py-3">
        <h2 className="text-sm font-semibold text-ink">Discovered Jobs ({filtered.length})</h2>
        <div className="flex flex-wrap gap-1.5">
          {["ALL", "ENRICHED", "PENDING_APPROVAL", "MANUAL_APPLY", "SENT", "REPLIED", "SKIPPED"].map(
            (status) => (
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
            )
          )}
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
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
