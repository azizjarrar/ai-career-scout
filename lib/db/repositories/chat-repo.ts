// SQLite repository for persistent Job Q&A chat threads and message history.
import type { LlmUsage } from "../../adapters/llm/types";
import { db } from "../client";

export interface ChatThreadSummary {
  id: number;
  title: string;
  jobId: number | null;
  jobTitle: string | null;
  companyName: string | null;
  jobUrl: string | null;
  customContext: string;
  messageCount: number;
  totalCostUsd: number;
  createdAt: string;
  updatedAt: string;
}

export interface ChatMessageView {
  id: number;
  threadId: number;
  role: "user" | "assistant";
  content: string;
  model: string | null;
  inputTokens: number;
  outputTokens: number;
  estimatedCostUsd: number;
  createdAt: string;
}

export interface ChatThreadDetail extends ChatThreadSummary {
  messages: ChatMessageView[];
}

export interface ThreadAgentContext {
  threadId: number;
  title: string;
  customContext: string;
  job: {
    id: number;
    title: string;
    companyName: string;
    companyDomain: string;
    location: string;
    isRemote: boolean;
    url: string;
    techStack: string[];
    painPoints: string[];
    matchReasons: string[];
    rawDescription: string;
  } | null;
  messages: Array<{ role: "user" | "assistant"; content: string }>;
}

function safeParseStringArray(raw: string): string[] {
  try {
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === "string") : [];
  } catch {
    return [];
  }
}

export async function listChatThreads(limit = 50): Promise<ChatThreadSummary[]> {
  const threads = await db.chatThread.findMany({
    include: {
      job: { include: { company: true } },
      messages: { select: { estimatedCostUsd: true } },
    },
    orderBy: { updatedAt: "desc" },
    take: limit,
  });

  return threads.map((t) => ({
    id: t.id,
    title: t.title,
    jobId: t.jobId,
    jobTitle: t.job?.title ?? null,
    companyName: t.job?.company.name ?? null,
    jobUrl: t.job?.url ?? null,
    customContext: t.customContext,
    messageCount: t.messages.length,
    totalCostUsd: Number(
      t.messages.reduce((sum, m) => sum + m.estimatedCostUsd, 0).toFixed(6)
    ),
    createdAt: t.createdAt.toISOString(),
    updatedAt: t.updatedAt.toISOString(),
  }));
}

export async function getChatThreadDetail(threadId: number): Promise<ChatThreadDetail | null> {
  const thread = await db.chatThread.findUnique({
    where: { id: threadId },
    include: {
      job: { include: { company: true } },
      messages: { orderBy: { createdAt: "asc" } },
    },
  });

  if (!thread) return null;

  return {
    id: thread.id,
    title: thread.title,
    jobId: thread.jobId,
    jobTitle: thread.job?.title ?? null,
    companyName: thread.job?.company.name ?? null,
    jobUrl: thread.job?.url ?? null,
    customContext: thread.customContext,
    messageCount: thread.messages.length,
    totalCostUsd: Number(
      thread.messages.reduce((sum, m) => sum + m.estimatedCostUsd, 0).toFixed(6)
    ),
    createdAt: thread.createdAt.toISOString(),
    updatedAt: thread.updatedAt.toISOString(),
    messages: thread.messages.map((m) => ({
      id: m.id,
      threadId: m.threadId,
      role: m.role === "assistant" ? "assistant" : "user",
      content: m.content,
      model: m.model,
      inputTokens: m.inputTokens,
      outputTokens: m.outputTokens,
      estimatedCostUsd: m.estimatedCostUsd,
      createdAt: m.createdAt.toISOString(),
    })),
  };
}

export async function getThreadContextForAgent(
  threadId: number
): Promise<ThreadAgentContext | null> {
  const thread = await db.chatThread.findUnique({
    where: { id: threadId },
    include: {
      job: { include: { company: true } },
      messages: { orderBy: { createdAt: "asc" } },
    },
  });

  if (!thread) return null;

  return {
    threadId: thread.id,
    title: thread.title,
    customContext: thread.customContext,
    job: thread.job
      ? {
          id: thread.job.id,
          title: thread.job.title,
          companyName: thread.job.company.name,
          companyDomain: thread.job.company.domain,
          location: thread.job.location,
          isRemote: thread.job.isRemote,
          url: thread.job.url,
          techStack: safeParseStringArray(thread.job.techStackJson),
          painPoints: safeParseStringArray(thread.job.painPointsJson),
          matchReasons: safeParseStringArray(thread.job.matchReasonsJson),
          rawDescription: thread.job.rawDescription,
        }
      : null,
    messages: thread.messages.map((m) => ({
      role: m.role === "assistant" ? "assistant" : "user",
      content: m.content,
    })),
  };
}

export async function createChatThread(input: {
  title?: string;
  jobId?: number | null;
  customContext?: string;
  reuseExistingForJob?: boolean;
}): Promise<ChatThreadDetail> {
  if (input.reuseExistingForJob && input.jobId) {
    const existing = await db.chatThread.findFirst({
      where: { jobId: input.jobId },
      orderBy: { updatedAt: "desc" },
    });
    if (existing) {
      const detail = await getChatThreadDetail(existing.id);
      if (detail) return detail;
    }
  }

  let resolvedTitle = input.title?.trim() ?? "";
  let validJobId: number | null = null;

  if (input.jobId) {
    const job = await db.job.findUnique({
      where: { id: input.jobId },
      include: { company: true },
    });
    if (job) {
      validJobId = job.id;
      if (!resolvedTitle) {
        resolvedTitle = `${job.company.name} — ${job.title}`.slice(0, 90);
      }
    }
  }

  if (!resolvedTitle) {
    resolvedTitle = "New Conversation";
  }

  const created = await db.chatThread.create({
    data: {
      title: resolvedTitle,
      jobId: validJobId,
      customContext: input.customContext?.trim() ?? "",
    },
  });

  const detail = await getChatThreadDetail(created.id);
  if (!detail) {
    throw new Error(`Failed to load newly created thread ${created.id}`);
  }
  return detail;
}

export async function updateChatThread(
  threadId: number,
  input: {
    title?: string;
    jobId?: number | null;
    customContext?: string;
  }
): Promise<ChatThreadDetail | null> {
  const existing = await db.chatThread.findUnique({ where: { id: threadId } });
  if (!existing) return null;

  const data: { title?: string; jobId?: number | null; customContext?: string } = {};

  if (typeof input.title === "string" && input.title.trim().length > 0) {
    data.title = input.title.trim().slice(0, 120);
  }
  if (typeof input.customContext === "string") {
    data.customContext = input.customContext.trim();
  }
  if (input.jobId !== undefined) {
    if (input.jobId === null) {
      data.jobId = null;
    } else {
      const job = await db.job.findUnique({
        where: { id: input.jobId },
        include: { company: true },
      });
      if (job) {
        data.jobId = job.id;
        if (!data.title && existing.title === "New Conversation") {
          data.title = `${job.company.name} — ${job.title}`.slice(0, 90);
        }
      }
    }
  }

  await db.chatThread.update({ where: { id: threadId }, data });
  return getChatThreadDetail(threadId);
}

export async function deleteChatThread(threadId: number): Promise<boolean> {
  const existing = await db.chatThread.findUnique({ where: { id: threadId } });
  if (!existing) return false;
  await db.chatThread.delete({ where: { id: threadId } });
  return true;
}

export async function appendChatMessage(input: {
  threadId: number;
  role: "user" | "assistant";
  content: string;
  model?: string;
  usage?: LlmUsage;
}): Promise<ChatMessageView> {
  const message = await db.chatMessage.create({
    data: {
      threadId: input.threadId,
      role: input.role,
      content: input.content,
      model: input.model ?? null,
      inputTokens: input.usage?.inputTokens ?? 0,
      outputTokens: input.usage?.outputTokens ?? 0,
      estimatedCostUsd: input.usage?.estimatedCostUsd ?? 0,
    },
  });

  await db.chatThread.update({
    where: { id: input.threadId },
    data: { updatedAt: new Date() },
  });

  return {
    id: message.id,
    threadId: message.threadId,
    role: message.role === "assistant" ? "assistant" : "user",
    content: message.content,
    model: message.model,
    inputTokens: message.inputTokens,
    outputTokens: message.outputTokens,
    estimatedCostUsd: message.estimatedCostUsd,
    createdAt: message.createdAt.toISOString(),
  };
}
