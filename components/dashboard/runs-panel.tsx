// Displays pipeline RunLog history, token spend, and AI search query performance.
"use client";

import type { DashboardSnapshot } from "@/lib/db/repositories/dashboard-repo";
import { StatusBadge } from "./status-badge";

interface RunsPanelProps {
  runs: DashboardSnapshot["recentRuns"];
  queries: DashboardSnapshot["searchQueries"];
}

function formatUtcShort(iso: string): string {
  return iso.replace("T", " ").slice(0, 19) + " UTC";
}

export function RunsPanel({ runs, queries }: RunsPanelProps) {
  return (
    <div className="space-y-6">
      <div className="rounded-lg border border-rule bg-surface">
        <div className="border-b border-rule px-4 py-3">
          <h2 className="text-sm font-semibold text-ink">Pipeline Runs & AI Cost Log</h2>
        </div>
        {runs.length === 0 ? (
          <p className="p-6 text-center text-sm text-ink-soft">No runs recorded yet.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-rule bg-surface-subtle text-ink-soft">
                <tr>
                  <th className="px-4 py-2.5 font-medium">ID & Type</th>
                  <th className="px-4 py-2.5 font-medium">Status</th>
                  <th className="px-4 py-2.5 font-medium">Search Calls</th>
                  <th className="px-4 py-2.5 font-medium">Tokens (In / Out)</th>
                  <th className="px-4 py-2.5 font-medium">Est. Cost</th>
                  <th className="px-4 py-2.5 font-medium">Started</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-rule">
                {runs.map((run) => (
                  <tr key={run.id}>
                    <td className="px-4 py-2.5 font-medium text-ink">
                      #{run.id} · {run.runType}
                      {run.errorMessage ? (
                        <p className="mt-0.5 text-status-danger">{run.errorMessage}</p>
                      ) : null}
                    </td>
                    <td className="px-4 py-2.5">
                      <StatusBadge label={run.status} />
                    </td>
                    <td className="px-4 py-2.5 text-ink">{run.searchCallsUsed}</td>
                    <td className="px-4 py-2.5 text-ink-soft">
                      {run.llmInputTokens.toLocaleString()} / {run.llmOutputTokens.toLocaleString()}
                    </td>
                    <td className="px-4 py-2.5 font-medium text-ink">
                      ${run.estimatedCostUsd.toFixed(5)}
                    </td>
                    <td className="px-4 py-2.5 text-ink-soft">{formatUtcShort(run.startedAt)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <div className="rounded-lg border border-rule bg-surface">
        <div className="border-b border-rule px-4 py-3">
          <h2 className="text-sm font-semibold text-ink">
            Tracked Google Search Queries ({queries.length})
          </h2>
        </div>
        {queries.length === 0 ? (
          <p className="p-6 text-center text-sm text-ink-soft">
            Query performance stats will appear here after scout-agent runs.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-rule bg-surface-subtle text-ink-soft">
                <tr>
                  <th className="px-4 py-2.5 font-medium">Query</th>
                  <th className="px-4 py-2.5 font-medium">Region</th>
                  <th className="px-4 py-2.5 font-medium">Runs</th>
                  <th className="px-4 py-2.5 font-medium">Qualified</th>
                  <th className="px-4 py-2.5 font-medium">Avg Score</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-rule">
                {queries.map((q) => (
                  <tr key={q.id}>
                    <td className="px-4 py-2.5 font-mono text-ink">{q.query}</td>
                    <td className="px-4 py-2.5 uppercase text-ink-soft">{q.countryCode ?? "EU"}</td>
                    <td className="px-4 py-2.5 text-ink">{q.timesRun}</td>
                    <td className="px-4 py-2.5 font-semibold text-brand">{q.qualifiedFound}</td>
                    <td className="px-4 py-2.5 text-ink">{q.avgMatchScore.toFixed(1)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
