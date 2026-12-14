// Updates the subject and body of a drafted outreach email before approval.
import { NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/lib/db/client";

const editSchema = z.object({
  subject: z.string().min(5).max(110),
  body: z.string().min(25).max(2000),
});

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  const emailId = Number(id);
  if (!Number.isInteger(emailId) || emailId <= 0) {
    return NextResponse.json({ error: "Invalid email ID" }, { status: 400 });
  }

  const parsed = editSchema.safeParse((await request.json()) as unknown);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid subject or body" }, { status: 400 });
  }

  const existing = await db.outreachEmail.findUnique({ where: { id: emailId } });
  if (!existing) {
    return NextResponse.json({ error: "Email not found" }, { status: 404 });
  }
  if (existing.status === "SENT" || existing.status === "SENDING") {
    return NextResponse.json({ error: "Cannot edit an already sent email." }, { status: 409 });
  }

  await db.outreachEmail.update({
    where: { id: emailId },
    data: {
      subject: parsed.data.subject.trim(),
      body: parsed.data.body.trim(),
      lastError: null,
    },
  });

  return NextResponse.json({ ok: true });
}
