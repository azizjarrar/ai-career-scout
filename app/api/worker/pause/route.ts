// Toggles the PM2 worker pause state stored in SQLite.
import { NextResponse } from "next/server";
import { z } from "zod";
import { setWorkerPaused } from "@/lib/db/repositories/worker-status-repo";

const bodySchema = z.object({
  isPaused: z.boolean(),
});

export async function POST(request: Request) {
  const raw = (await request.json()) as unknown;
  const parsed = bodySchema.safeParse(raw);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid payload" }, { status: 400 });
  }

  const updated = await setWorkerPaused(parsed.data.isPaused);
  return NextResponse.json({ isPaused: updated.isPaused });
}
