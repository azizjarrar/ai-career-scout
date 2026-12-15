// Lists and creates persistent Job Q&A conversation threads.
import { NextResponse } from "next/server";
import { z } from "zod";
import { createChatThread, listChatThreads } from "@/lib/db/repositories/chat-repo";

const createThreadSchema = z.object({
  title: z.string().max(120).optional(),
  jobId: z.number().int().positive().nullable().optional(),
  customContext: z.string().max(12000).optional(),
  reuseExistingForJob: z.boolean().optional(),
});

export async function GET() {
  const threads = await listChatThreads();
  return NextResponse.json({ threads });
}

export async function POST(request: Request) {
  const parsed = createThreadSchema.safeParse((await request.json().catch(() => ({}))) as unknown);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid thread payload" }, { status: 400 });
  }

  const thread = await createChatThread(parsed.data);
  return NextResponse.json({ thread }, { status: 201 });
}
