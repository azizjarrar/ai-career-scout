// Appends a user question to a thread, generates a context-aware agent reply, and persists both turns.
import { NextResponse } from "next/server";
import { z } from "zod";
import { createLlmRegistry } from "@/lib/adapters/llm/create-llm";
import { answerJobQuestion } from "@/lib/agents/qa/job-qa-agent";
import { loadUserProfile } from "@/lib/config/load-config";
import {
  appendChatMessage,
  getChatThreadDetail,
  getThreadContextForAgent,
  updateChatThread,
} from "@/lib/db/repositories/chat-repo";

const sendMessageSchema = z.object({
  content: z.string().trim().min(1).max(8000),
});

function buildAutoTitle(question: string): string {
  const singleLine = question.replace(/\s+/g, " ").trim();
  return singleLine.length > 64 ? `${singleLine.slice(0, 61)}...` : singleLine;
}

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  const threadId = Number(id);
  if (!Number.isInteger(threadId) || threadId <= 0) {
    return NextResponse.json({ error: "Invalid thread ID" }, { status: 400 });
  }

  const parsed = sendMessageSchema.safeParse((await request.json()) as unknown);
  if (!parsed.success) {
    return NextResponse.json({ error: "Message cannot be empty" }, { status: 400 });
  }

  const agentContext = await getThreadContextForAgent(threadId);
  if (!agentContext) {
    return NextResponse.json({ error: "Thread not found" }, { status: 404 });
  }

  const userContent = parsed.data.content;
  const userMessage = await appendChatMessage({
    threadId,
    role: "user",
    content: userContent,
  });

  if (agentContext.title === "New Conversation") {
    await updateChatThread(threadId, { title: buildAutoTitle(userContent) });
  }

  try {
    const profile = loadUserProfile();
    const llm = createLlmRegistry().strong;

    const reply = await answerJobQuestion({
      llm,
      profile,
      job: agentContext.job,
      customContext: agentContext.customContext,
      history: agentContext.messages,
      userMessage: userContent,
    });

    const assistantMessage = await appendChatMessage({
      threadId,
      role: "assistant",
      content: reply.text,
      model: reply.model,
      usage: reply.usage,
    });

    const thread = await getChatThreadDetail(threadId);
    return NextResponse.json({
      userMessage,
      assistantMessage,
      thread,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
