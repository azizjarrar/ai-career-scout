// Renders the Human-in-the-Loop approval queue with inline editing, AI P.S. preview, and Critic rounds.
"use client";

import { useState } from "react";
import type { DashboardSnapshot } from "@/lib/db/repositories/dashboard-repo";
import { StatusBadge } from "./status-badge";

interface ApprovalQueuePanelProps {
  emails: DashboardSnapshot["pendingEmails"];
  projectRepoUrl: string;
  busyId: number | null;
  onDecision: (emailId: number, action: "approve" | "skip" | "blacklist" | "toggle_ai_ps") => void;
  onSaveEdit: (emailId: number, subject: string, body: string) => Promise<void>;
  onRegenerate: (emailId: number) => Promise<void>;
}

export function ApprovalQueuePanel({
  emails,
  projectRepoUrl,
  busyId,
  onDecision,
  onSaveEdit,
  onRegenerate,
}: ApprovalQueuePanelProps) {
  const [editingId, setEditingId] = useState<number | null>(null);
  const [editSubject, setEditSubject] = useState("");
  const [editBody, setEditBody] = useState("");

  if (emails.length === 0) {
    return (
      <div className="rounded-lg border border-rule bg-surface p-8 text-center">
        <p className="text-sm font-medium text-ink">No emails waiting for approval yet.</p>
        <p className="mt-1 text-xs text-ink-soft">
          Click &ldquo;Run Scout Now&rdquo; to find European matches, then &ldquo;Draft Pending&rdquo;
          to run writer-agent &harr; critic-agent (max 3 rounds).
        </p>
      </div>
    );
  }

  function startEdit(email: DashboardSnapshot["pendingEmails"][number]) {
    setEditingId(email.id);
    setEditSubject(email.subject);
    setEditBody(email.body);
  }

  async function saveEdit(emailId: number) {
    await onSaveEdit(emailId, editSubject, editBody);
    setEditingId(null);
  }

  return (
    <div className="space-y-4">
      {emails.map((email) => {
        const isBusy = busyId === email.id;
        const isEditing = editingId === email.id;
        const wordCount = email.body.trim().split(/\s+/).filter(Boolean).length;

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
                  {email.contactName
                    ? ` (${email.contactName}${email.contactRole ? `, ${email.contactRole}` : ""})`
                    : ""}
                  {" · "}MX: {email.mxVerified ? "Verified" : "Unverified"}
                  {" · "}
                  {wordCount} words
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
                  onClick={() => (isEditing ? setEditingId(null) : startEdit(email))}
                  className="rounded-md border border-rule bg-surface px-3 py-1.5 text-xs font-medium text-ink disabled:opacity-50"
                >
                  {isEditing ? "Cancel" : "Edit"}
                </button>
                <button
                  type="button"
                  disabled={isBusy}
                  onClick={() => void onRegenerate(email.id)}
                  className="rounded-md border border-brand bg-brand-soft px-3 py-1.5 text-xs font-medium text-brand disabled:opacity-50"
                >
                  {isBusy ? "Rewriting..." : "Rewrite"}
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

            {email.lastError ? (
              <div className="mt-3 rounded-md border border-rule bg-status-warn-soft px-3 py-2 text-xs text-status-warn">
                Guardrail notice: {email.lastError}
              </div>
            ) : null}

            {isEditing ? (
              <div className="mt-3 space-y-2.5">
                <div>
                  <label className="block text-xs font-medium text-ink-soft">Subject</label>
                  <input
                    type="text"
                    value={editSubject}
                    onChange={(e) => setEditSubject(e.target.value)}
                    className="mt-1 w-full rounded-md border border-rule bg-surface px-3 py-1.5 text-sm text-ink"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-ink-soft">Plain-text Body</label>
                  <textarea
                    rows={7}
                    value={editBody}
                    onChange={(e) => setEditBody(e.target.value)}
                    className="mt-1 w-full rounded-md border border-rule bg-surface px-3 py-2 text-sm text-ink"
                  />
                </div>
                <button
                  type="button"
                  disabled={isBusy}
                  onClick={() => void saveEdit(email.id)}
                  className="rounded-md bg-brand px-3 py-1.5 text-xs font-medium text-white disabled:opacity-50"
                >
                  Save Changes
                </button>
              </div>
            ) : (
              <div className="mt-3">
                <p className="text-xs font-medium text-ink-soft">
                  Subject: <span className="text-ink">{email.subject}</span>
                </p>
                <pre className="mt-2 whitespace-pre-wrap rounded-md border border-rule bg-surface-subtle p-3 font-sans text-sm leading-relaxed text-ink">
                  {email.body}
                  {email.includedAiPs
                    ? `\n\nP.S. Full transparency — my personal AI agent discovered this role, scored the fit against my Azure/AI Security background, and drafted this note; I personally reviewed and approved it before sending. Architecture & guardrails here if you're curious: ${projectRepoUrl}`
                    : ""}
                </pre>
                <p className="mt-1.5 text-xs text-ink-soft">
                  Attachment: <span className="font-mono text-ink">Aziz_Jarrar_CV.pdf</span>
                </p>
              </div>
            )}

            {email.reviewRounds.length > 0 ? (
              <details className="mt-3 text-xs text-ink-soft">
                <summary className="cursor-pointer font-medium text-ink">
                  Writer &harr; Critic rounds ({email.reviewRounds.length})
                </summary>
                <ul className="mt-2 space-y-2 border-l-2 border-rule pl-3">
                  {email.reviewRounds.map((r) => (
                    <li key={r.roundNumber}>
                      <span className="font-medium text-ink">
                        Round {r.roundNumber}: {r.criticScore}/10 (
                        {r.criticApproved ? "Approved" : "Revised"})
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
