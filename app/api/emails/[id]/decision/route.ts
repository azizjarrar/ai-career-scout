// Applies human approval decisions (approve, skip, toggle AI P.S., or blacklist company).
import { NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/lib/db/client";
import { blacklistCompany } from "@/lib/db/repositories/company-repo";
import { updateJobStatus } from "@/lib/db/repositories/job-repo";

const decisionSchema = z.object({
  action: z.enum(["approve", "skip", "blacklist", "toggle_ai_ps"]),
});

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  const emailId = Number(id);
  if (!Number.isInteger(emailId) || emailId <= 0) {
    return NextResponse.json({ error: "Invalid email ID" }, { status: 400 });
  }

  const parsed = decisionSchema.safeParse((await request.json()) as unknown);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid action" }, { status: 400 });
  }

  const email = await db.outreachEmail.findUnique({
    where: { id: emailId },
    include: { job: true },
  });
  if (!email) {
    return NextResponse.json({ error: "Email not found" }, { status: 404 });
  }

  const { action } = parsed.data;
  if (action === "approve") {
    await db.outreachEmail.update({ where: { id: emailId }, data: { status: "APPROVED" } });
    await updateJobStatus(email.jobId, "APPROVED");
  } else if (action === "skip") {
    await db.outreachEmail.update({ where: { id: emailId }, data: { status: "SKIPPED" } });
    await updateJobStatus(email.jobId, "SKIPPED");
  } else if (action === "blacklist") {
    await blacklistCompany(email.job.companyId);
    await db.outreachEmail.update({ where: { id: emailId }, data: { status: "SKIPPED" } });
    await updateJobStatus(email.jobId, "SKIPPED");
  } else if (action === "toggle_ai_ps") {
    await db.outreachEmail.update({
      where: { id: emailId },
      data: { includedAiPs: !email.includedAiPs },
    });
  }

  return NextResponse.json({ ok: true });
}
