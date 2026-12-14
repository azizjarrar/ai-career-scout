// Manual trigger endpoint for running writer-agent <-> critic-agent drafting from the dashboard.
import { NextResponse } from "next/server";
import { isDraftingInProgress, runDrafting } from "@/lib/pipelines/run-drafting";

export async function POST() {
  if (isDraftingInProgress()) {
    return NextResponse.json({ error: "Drafting is already running." }, { status: 409 });
  }

  try {
    const summary = await runDrafting({ ignorePause: true, maxJobsOverride: 10 });
    return NextResponse.json(summary);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
