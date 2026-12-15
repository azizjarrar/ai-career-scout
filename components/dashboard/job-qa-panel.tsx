// Persistent Job Q&A chat panel for answering application questions with full conversation history.
"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { ChatThreadDetail, ChatThreadSummary } from "@/lib/db/repositories/chat-repo";
import type { DashboardSnapshot } from "@/lib/db/repositories/dashboard-repo";

interface JobQaPanelProps {
  jobs: DashboardSnapshot["recentJobs"];
  initialThreadId: number | null;
  onThreadCountChange?: () => void;
}

const STARTER_PROMPTS = [
  "Why do you want to work here?",
  "Summarize my strongest matching experience for this role",
  "Write a short cover note for the application form",
  "How should I answer the salary expectations question?",
];

export function JobQaPanel({
  jobs,
  initialThreadId,
  onThreadCountChange,
}: JobQaPanelProps) {
  const [threads, setThreads] = useState<ChatThreadSummary[]>([]);
  const [activeThread, setActiveThread] = useState<ChatThreadDetail | null>(null);
  const [loadingThreads, setLoadingThreads] = useState(true);
  const [loadingDetail, setLoadingDetail] = useState(false);
  const [sending, setSending] = useState(false);
  const [savingContext, setSavingContext] = useState(false);
  const [showContextBox, setShowContextBox] = useState(false);
  const [contextDraft, setContextDraft] = useState("");
  const [input, setInput] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<number | null>(null);

  const messagesEndRef = useRef<HTMLDivElement | null>(null);

  const loadThreadDetail = useCallback(async (threadId: number) => {
    setLoadingDetail(true);
    setError(null);
    try {
      const res = await fetch(`/api/chat/threads/${threadId}`, { cache: "no-store" });
      if (!res.ok) {
        setError("Failed to load conversation.");
        return;
      }
      const payload = (await res.json()) as { thread: ChatThreadDetail };
      setActiveThread(payload.thread);
      setContextDraft(payload.thread.customContext);
      setShowContextBox(payload.thread.customContext.trim().length > 0);
    } finally {
      setLoadingDetail(false);
    }
  }, []);

  const loadThreads = useCallback(
    async (selectId?: number | null) => {
      setLoadingThreads(true);
      try {
        const res = await fetch("/api/chat/threads", { cache: "no-store" });
        if (!res.ok) return;
        const payload = (await res.json()) as { threads: ChatThreadSummary[] };
        setThreads(payload.threads);

        const targetId = selectId ?? payload.threads[0]?.id ?? null;
        if (targetId) {
          await loadThreadDetail(targetId);
        } else {
          setActiveThread(null);
          setContextDraft("");
        }
      } finally {
        setLoadingThreads(false);
      }
    },
    [loadThreadDetail]
  );

  useEffect(() => {
    void loadThreads(initialThreadId);
  }, [initialThreadId, loadThreads]);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [activeThread?.messages.length, sending]);

  async function handleNewThread(jobId?: number | null) {
    setError(null);
    const res = await fetch("/api/chat/threads", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ jobId: jobId ?? null }),
    });
    if (!res.ok) {
      setError("Could not create a new chat.");
      return null;
    }
    const payload = (await res.json()) as { thread: ChatThreadDetail };
    setActiveThread(payload.thread);
    setContextDraft(payload.thread.customContext);
    setShowContextBox(false);
    setThreads((prev) => [payload.thread, ...prev.filter((t) => t.id !== payload.thread.id)]);
    onThreadCountChange?.();
    return payload.thread;
  }

  async function handleDeleteThread(threadId: number) {
    if (!window.confirm("Delete this conversation and its history?")) return;
    setError(null);
    const res = await fetch(`/api/chat/threads/${threadId}`, { method: "DELETE" });
    if (!res.ok) {
      setError("Failed to delete conversation.");
      return;
    }
    const remaining = threads.filter((t) => t.id !== threadId);
    setThreads(remaining);
    onThreadCountChange?.();
    if (activeThread?.id === threadId) {
      if (remaining[0]) {
        await loadThreadDetail(remaining[0].id);
      } else {
        setActiveThread(null);
        setContextDraft("");
      }
    }
  }

  async function handleChangeLinkedJob(rawValue: string) {
    if (!activeThread) return;
    const jobId = rawValue === "" ? null : Number(rawValue);
    setSavingContext(true);
    setError(null);
    try {
      const res = await fetch(`/api/chat/threads/${activeThread.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ jobId }),
      });
      if (!res.ok) {
        setError("Failed to update linked job.");
        return;
      }
      const payload = (await res.json()) as { thread: ChatThreadDetail };
      setActiveThread(payload.thread);
      setThreads((prev) =>
        prev.map((t) => (t.id === payload.thread.id ? payload.thread : t))
      );
    } finally {
      setSavingContext(false);
    }
  }

  async function handleSaveCustomContext() {
    if (!activeThread) return;
    setSavingContext(true);
    setError(null);
    try {
      const res = await fetch(`/api/chat/threads/${activeThread.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ customContext: contextDraft }),
      });
      if (!res.ok) {
        setError("Failed to save job notes.");
        return;
      }
      const payload = (await res.json()) as { thread: ChatThreadDetail };
      setActiveThread(payload.thread);
      setThreads((prev) =>
        prev.map((t) => (t.id === payload.thread.id ? payload.thread : t))
      );
    } finally {
      setSavingContext(false);
    }
  }

  async function handleSendMessage(overrideText?: string) {
    const text = (overrideText ?? input).trim();
    if (!text || sending) return;

    setSending(true);
    setError(null);

    try {
      let thread = activeThread;
      if (!thread) {
        thread = await handleNewThread(null);
        if (!thread) return;
      }

      if (!overrideText) {
        setInput("");
      }

      // Optimistically render the user message while waiting on gpt-6.2-sol.
      const optimisticId = -Date.now();
      setActiveThread((prev) =>
        prev
          ? {
              ...prev,
              messages: [
                ...prev.messages,
                {
                  id: optimisticId,
                  threadId: prev.id,
                  role: "user",
                  content: text,
                  model: null,
                  inputTokens: 0,
                  outputTokens: 0,
                  estimatedCostUsd: 0,
                  createdAt: new Date().toISOString(),
                },
              ],
            }
          : prev
      );

      const res = await fetch(`/api/chat/threads/${thread.id}/messages`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ content: text }),
      });

      const payload = (await res.json()) as {
        error?: string;
        thread?: ChatThreadDetail;
      };

      if (!res.ok || !payload.thread) {
        setError(payload.error ?? "Agent failed to reply.");
        await loadThreadDetail(thread.id);
        return;
      }

      const updated = payload.thread;
      setActiveThread(updated);
      setThreads((prev) => [updated, ...prev.filter((t) => t.id !== updated.id)]);
      onThreadCountChange?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Network error");
    } finally {
      setSending(false);
    }
  }

  async function handleCopy(messageId: number, content: string) {
    try {
      await navigator.clipboard.writeText(content);
      setCopiedId(messageId);
      setTimeout(() => setCopiedId((curr) => (curr === messageId ? null : curr)), 1800);
    } catch {
      setError("Could not copy to clipboard.");
    }
  }

  return (
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
      {/* Left Sidebar: Saved Conversations */}
      <aside className="flex flex-col rounded-lg border border-rule bg-surface lg:col-span-4 xl:col-span-3">
        <div className="flex items-center justify-between border-b border-rule px-4 py-3">
          <h2 className="text-sm font-semibold text-ink">Conversations ({threads.length})</h2>
          <button
            type="button"
            disabled={sending}
            onClick={() => void handleNewThread(null)}
            className="rounded-md bg-brand px-2.5 py-1 text-xs font-medium text-white disabled:opacity-50"
          >
            + New Chat
          </button>
        </div>

        <div className="max-h-[300px] divide-y divide-rule overflow-y-auto lg:max-h-[600px]">
          {loadingThreads ? (
            <p className="p-4 text-xs text-ink-soft">Loading history...</p>
          ) : threads.length === 0 ? (
            <div className="p-5 text-center text-xs text-ink-soft">
              No saved chats yet. Start a conversation or click <strong>Ask Agent</strong> on any
              job.
            </div>
          ) : (
            threads.map((item) => {
              const isSelected = activeThread?.id === item.id;
              return (
                <div
                  key={item.id}
                  className={`flex items-start justify-between gap-2 px-3.5 py-3 ${
                    isSelected ? "bg-brand-soft" : "hover:bg-surface-subtle"
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => void loadThreadDetail(item.id)}
                    className="min-w-0 flex-1 text-left"
                  >
                    <p
                      className={`truncate text-xs font-semibold ${
                        isSelected ? "text-brand" : "text-ink"
                      }`}
                    >
                      {item.title}
                    </p>
                    {item.companyName ? (
                      <p className="mt-0.5 truncate text-[11px] text-ink-soft">
                        {item.companyName}
                        {item.jobTitle ? ` · ${item.jobTitle}` : ""}
                      </p>
                    ) : null}
                    <p className="mt-1 text-[11px] text-ink-soft">
                      {item.messageCount} msg{item.messageCount === 1 ? "" : "s"} ·{" "}
                      {formatShortTime(item.updatedAt)}
                    </p>
                  </button>
                  <button
                    type="button"
                    title="Delete conversation"
                    onClick={() => void handleDeleteThread(item.id)}
                    className="shrink-0 rounded px-1.5 py-0.5 text-[11px] text-ink-soft hover:bg-status-danger-soft hover:text-status-danger"
                  >
                    ×
                  </button>
                </div>
              );
            })
          )}
        </div>
      </aside>

      {/* Right Workspace: Active Chat & Context */}
      <div className="flex min-h-[540px] flex-col rounded-lg border border-rule bg-surface lg:col-span-8 xl:col-span-9">
        {/* Top Context Bar */}
        <div className="border-b border-rule px-4 py-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-semibold text-ink">
                {activeThread ? activeThread.title : "Job Application Q&A Agent"}
              </h2>
              <p className="text-xs text-ink-soft">
                Uses your CV profile + linked job description + saved conversation history.
              </p>
            </div>

            {activeThread?.jobUrl ? (
              <a
                href={activeThread.jobUrl}
                target="_blank"
                rel="noreferrer"
                className="rounded-md border border-rule bg-surface-subtle px-2.5 py-1 text-xs font-medium text-brand hover:underline"
              >
                Open Job Post ↗
              </a>
            ) : null}
          </div>

          {activeThread ? (
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <label className="text-xs font-medium text-ink-soft" htmlFor="qa-job-select">
                Linked job:
              </label>
              <select
                id="qa-job-select"
                disabled={savingContext || sending}
                value={activeThread.jobId ?? ""}
                onChange={(e) => void handleChangeLinkedJob(e.target.value)}
                className="min-w-[220px] max-w-full flex-1 rounded-md border border-rule bg-surface px-2.5 py-1.5 text-xs text-ink"
              >
                <option value="">No specific job (general profile Q&amp;A)</option>
                {jobs.map((j) => (
                  <option key={j.id} value={j.id}>
                    [{j.matchScore}/100] {j.companyName} — {j.title}
                  </option>
                ))}
              </select>

              <button
                type="button"
                onClick={() => setShowContextBox((v) => !v)}
                className="rounded-md border border-rule bg-surface px-2.5 py-1.5 text-xs font-medium text-ink-soft hover:text-ink"
              >
                {showContextBox
                  ? "Hide Extra JD"
                  : activeThread.customContext
                    ? "Edit Extra JD ✓"
                    : "+ Paste Extra JD / Notes"}
              </button>
            </div>
          ) : null}

          {activeThread && showContextBox ? (
            <div className="mt-3 rounded-md border border-rule bg-surface-subtle p-3">
              <label className="block text-xs font-medium text-ink" htmlFor="qa-custom-context">
                Pasted Job Description or Recruiter Notes (saved with this chat)
              </label>
              <textarea
                id="qa-custom-context"
                rows={4}
                value={contextDraft}
                onChange={(e) => setContextDraft(e.target.value)}
                placeholder="Paste a job description from LinkedIn, a recruiter email, or company notes here..."
                className="mt-1.5 w-full rounded-md border border-rule bg-surface p-2 text-xs text-ink"
              />
              <div className="mt-2 flex items-center justify-end gap-2">
                <button
                  type="button"
                  disabled={savingContext}
                  onClick={() => void handleSaveCustomContext()}
                  className="rounded-md bg-brand px-3 py-1 text-xs font-medium text-white disabled:opacity-50"
                >
                  {savingContext ? "Saving..." : "Save Context"}
                </button>
              </div>
            </div>
          ) : null}
        </div>

        {/* Messages Feed */}
        <div className="flex-1 space-y-4 overflow-y-auto p-4" style={{ maxHeight: "460px" }}>
          {loadingDetail ? (
            <p className="text-xs text-ink-soft">Loading messages...</p>
          ) : !activeThread || activeThread.messages.length === 0 ? (
            <div className="py-6">
              <p className="text-xs font-medium text-ink">
                Paste any job application question, screening prompt, or recruiter message below.
              </p>
              <p className="mt-1 text-xs text-ink-soft">
                The agent answers in your voice (strictly factual to your CV, zero AI clichés) and
                remembers the entire thread for follow-ups like &ldquo;make it shorter&rdquo; or
                &ldquo;translate to French&rdquo;.
              </p>
              <div className="mt-4 flex flex-wrap gap-2">
                {STARTER_PROMPTS.map((prompt) => (
                  <button
                    key={prompt}
                    type="button"
                    disabled={sending}
                    onClick={() => void handleSendMessage(prompt)}
                    className="rounded-md border border-rule bg-surface-subtle px-3 py-1.5 text-xs text-ink hover:border-brand hover:text-brand disabled:opacity-50"
                  >
                    {prompt}
                  </button>
                ))}
              </div>
            </div>
          ) : (
            activeThread.messages.map((msg) => {
              const isUser = msg.role === "user";
              return (
                <div
                  key={msg.id}
                  className={`flex flex-col ${isUser ? "items-end" : "items-start"}`}
                >
                  <div
                    className={`max-w-[90%] rounded-lg border px-3.5 py-2.5 text-xs leading-relaxed ${
                      isUser
                        ? "border-brand/30 bg-brand-soft text-ink"
                        : "border-rule bg-surface-subtle text-ink"
                    }`}
                  >
                    <div className="mb-1 flex items-center justify-between gap-4">
                      <span className="text-[11px] font-semibold text-ink-soft">
                        {isUser ? "You" : "Job Q&A Agent"}
                      </span>
                      {!isUser ? (
                        <button
                          type="button"
                          onClick={() => void handleCopy(msg.id, msg.content)}
                          className="rounded border border-rule bg-surface px-2 py-0.5 text-[11px] font-medium text-ink-soft hover:border-brand hover:text-brand"
                        >
                          {copiedId === msg.id ? "Copied" : "Copy"}
                        </button>
                      ) : null}
                    </div>
                    <p className="whitespace-pre-wrap">{msg.content}</p>
                    <p className="mt-1.5 text-[10px] text-ink-soft">
                      {formatShortTime(msg.createdAt)}
                      {!isUser && msg.model ? ` · ${msg.model}` : ""}
                      {!isUser && msg.estimatedCostUsd > 0
                        ? ` · $${msg.estimatedCostUsd.toFixed(4)}`
                        : ""}
                    </p>
                  </div>
                </div>
              );
            })
          )}

          {sending ? (
            <div className="flex items-start">
              <div className="rounded-lg border border-rule bg-surface-subtle px-3.5 py-2.5 text-xs text-ink-soft">
                Drafting answer...
              </div>
            </div>
          ) : null}

          <div ref={messagesEndRef} />
        </div>

        {error ? (
          <div className="mx-4 mb-2 rounded-md border border-status-danger/30 bg-status-danger-soft px-3 py-2 text-xs text-status-danger">
            {error}
          </div>
        ) : null}

        {/* Composer */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void handleSendMessage();
          }}
          className="border-t border-rule p-3"
        >
          <div className="flex items-end gap-2">
            <textarea
              rows={2}
              value={input}
              disabled={sending}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                  void handleSendMessage();
                }
              }}
              placeholder="Paste a job application question or ask a follow-up (Enter to send, Shift+Enter for new line)..."
              className="flex-1 resize-none rounded-md border border-rule bg-surface px-3 py-2 text-xs text-ink focus:border-brand focus:outline-none disabled:opacity-50"
            />
            <button
              type="submit"
              disabled={sending || input.trim().length === 0}
              className="rounded-md bg-brand px-4 py-2 text-xs font-medium text-white disabled:opacity-50"
            >
              {sending ? "Sending..." : "Send"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

function formatShortTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}
