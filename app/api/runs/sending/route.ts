// Manual trigger endpoint for sending the next APPROVED email (respects DRY_RUN and guardrails).
import { NextResponse } from "next/server";
import { runSendingTick } from "@/lib/pipelines/run-sending";

export async function POST() {
  try {
    const result = await runSendingTick({
      ignoreWindowAndDelay: true,
      ignorePause: true,
    });
    return NextResponse.json(result);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
