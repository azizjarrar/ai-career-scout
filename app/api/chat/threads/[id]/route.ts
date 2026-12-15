// Reads, updates (title/job/context), or deletes a specific Job Q&A thread.
import { NextResponse } from "next/server";
import { z } from "zod";
import {
  deleteChatThread,
  getChatThreadDetail,
  updateChatThread,
} from "@/lib/db/repositories/chat-repo";

const updateThreadSchema = z.object({
  title: z.string().min(1).max(120).optional(),
  jobId: z.number().int().positive().nullable().optional(),
  customContext: z.string().max(12000).optional(),
});

function parseId(raw: string): number | null {
  const num = Number(raw);
  return Number.isInteger(num) && num > 0 ? num : null;
}

export async function GET(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  const threadId = parseId(id);
  if (!threadId) {
    return NextResponse.json({ error: "Invalid thread ID" }, { status: 400 });
  }

  const thread = await getChatThreadDetail(threadId);
  if (!thread) {
    return NextResponse.json({ error: "Thread not found" }, { status: 404 });
  }

  return NextResponse.json({ thread });
}

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  const threadId = parseId(id);
  if (!threadId) {
    return NextResponse.json({ error: "Invalid thread ID" }, { status: 400 });
  }

  const parsed = updateThreadSchema.safeParse((await request.json()) as unknown);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid update payload" }, { status: 400 });
  }

  const updated = await updateChatThread(threadId, parsed.data);
  if (!updated) {
    return NextResponse.json({ error: "Thread not found" }, { status: 404 });
  }

  return NextResponse.json({ thread: updated });
}

export async function DELETE(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  const threadId = parseId(id);
  if (!threadId) {
    return NextResponse.json({ error: "Invalid thread ID" }, { status: 400 });
  }

  const deleted = await deleteChatThread(threadId);
  if (!deleted) {
    return NextResponse.json({ error: "Thread not found" }, { status: 404 });
  }

  return NextResponse.json({ ok: true });
}
