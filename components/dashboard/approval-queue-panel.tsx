// Renders the Human-in-the-Loop approval queue with Critic reflection history.
"use client";

import type { DashboardSnapshot } from "@/lib/db/repositories/dashboard-repo";
import { StatusBadge } from "./status-badge";

interface ApprovalQueuePanelProps {
  emails: DashboardSnapshot["pendingEmails"];
  busyId: number | null;
  onDecision: (emailId: number, action: "approve" | "skip" | "blacklist" | "toggle_ai_ps") => void;
}

export function ApprovalQueuePanel({ emails, busyId, onDecision }: ApprovalQueuePanelProps) {
  if (emails.length === 0) {
    return (
      <div className="rounded-lg border border-rule bg-surface p-8 text-center">
        <p className="text-sm font-medium text-ink">No emails waiting for approval yet.</p>
        <p className="mt-1 text-xs text-ink-soft">
          Once Phase 2 (scout-agent) and Phase 3 (writer-agent ↔ critic-agent) run, drafted outreach
          emails will appear here for 1-click Approve, Edit, or Skip.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {emails.map((email) => {
        const isBusy = busyId === email.id;
        return (
          <article key={email.id} className="rounded-lg border border-rule bg-surface p-5">
            <div className="flex flex-wrap items-start justify-between gap-3 border-b border-rule pb-3">
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="text-base font-semibold text-ink">
                    {email.companyName} — {email.jobTitle}
                  </h3>
                  <StatusBadge label={`Score ${email.matchScore}/100`} tone="brand" />
                  <StatusBadge label={email.status} />
                  <StatusBadge label={email.recipientType} />
                </div>
                <p className="mt-1 text-xs text-ink-soft">
                  To: <span className="font-medium text-ink">{email.contactEmail}</span>
                  {email.contactName ? ` (${email.contactName}${email.contactRole ? `, ${email.contactRole}` : ""})` : ""}
                  {" · "}MX: {email.mxVerified ? "Verified" : "Unverified"}
                  {" · "}
                  <a
                    href={email.jobUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="text-brand underline"
                  >
                    Job post
                  </a>
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  disabled={isBusy || email.status === "APPROVED"}
                  onClick={() => onDecision(email.id, "approve")}
                  className="rounded-md bg-brand px-3 py-1.5 text-xs font-medium text-white disabled:opacity-50"
                >
                  {email.status === "APPROVED" ? "Approved" : "Approve"}
                </button>
                <button
                  type="button"
                  disabled={isBusy}
                  onClick={() => onDecision(email.id, "toggle_ai_ps")}
                  className="rounded-md border border-rule bg-surface-subtle px-3 py-1.5 text-xs font-medium text-ink disabled:opacity-50"
                >
                  AI P.S.: {email.includedAiPs ? "ON" : "OFF"}
                </button>
                <button
                  type="button"
                  disabled={isBusy}
                  onClick={() => onDecision(email.id, "skip")}
                  className="rounded-md border border-rule px-3 py-1.5 text-xs font-medium text-ink-soft disabled:opacity-50"
                >
                  Skip
                </button>
                <button
                  type="button"
                  disabled={isBusy}
                  onClick={() => onDecision(email.id, "blacklist")}
                  className="rounded-md border border-rule px-3 py-1.5 text-xs font-medium text-status-danger disabled:opacity-50"
                >
                  Blacklist Co.
                </button>
              </div>
            </div>

            <div className="mt-3">
              <p className="text-xs font-medium text-ink-soft">
                Subject: <span className="text-ink">{email.subject}</span>
              </p>
              <pre className="mt-2 whitespace-pre-wrap rounded-md border border-rule bg-surface-subtle p-3 font-sans text-sm leading-relaxed text-ink">
                {email.body}
              </pre>
            </div>

            {email.reviewRounds.length > 0 ? (
              <details className="mt-3 text-xs text-ink-soft">
                <summary className="cursor-pointer font-medium text-ink">
                  Writer ↔ Critic rounds ({email.reviewRounds.length})
                </summary>
                <ul className="mt-2 space-y-2 border-l-2 border-rule pl-3">
                  {email.reviewRounds.map((r) => (
                    <li key={r.roundNumber}>
                      <span className="font-medium text-ink">
                        Round {r.roundNumber}: {r.criticScore}/10 ({r.criticApproved ? "Approved" : "Revised"})
                      </span>
                      {r.feedback.length > 0 ? ` — ${r.feedback.join("; ")}` : ""}
                    </li>
                  ))}
                </ul>
              </details>
            ) : null}
          </article>
        );
      })}
    </div>
  );
}
