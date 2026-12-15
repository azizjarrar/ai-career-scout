// Marks an individual job or a filtered batch of jobs as DONE (or reopens them).
import { NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/lib/db/client";

const singleSchema = z.object({
  mode: z.literal("single"),
  jobId: z.number().int().positive(),
  status: z.enum(["DONE", "MANUAL_APPLY", "SKIPPED"]),
});

const bulkSchema = z.object({
  mode: z.literal("bulk"),
  filterStatus: z.string().optional(),
  status: z.enum(["DONE"]),
});

const requestSchema = z.discriminatedUnion("mode", [singleSchema, bulkSchema]);

export async function POST(request: Request) {
  const parsed = requestSchema.safeParse((await request.json()) as unknown);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid request payload" }, { status: 400 });
  }

  const data = parsed.data;

  if (data.mode === "single") {
    await db.job.update({
      where: { id: data.jobId },
      data: { status: data.status },
    });
    return NextResponse.json({ ok: true, updatedCount: 1 });
  }

  // Bulk mark-as-done: never overwrite SENT, REPLIED, SENDING, or FOLLOWED_UP tracking history.
  const protectedStatuses = ["SENT", "SENDING", "REPLIED", "FOLLOWED_UP", "DONE"];
  const whereClause =
    data.filterStatus && data.filterStatus !== "ALL"
      ? { status: data.filterStatus }
      : { status: { notIn: protectedStatuses } };

  const result = await db.job.updateMany({
    where: whereClause,
    data: { status: data.status },
  });

  return NextResponse.json({ ok: true, updatedCount: result.count });
}
