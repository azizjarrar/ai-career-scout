// Manual trigger endpoint to re-scan MANUAL_APPLY jobs for verified hiring emails.
import { NextResponse } from "next/server";
import { isEnrichInProgress, runEnrichManualJobs } from "@/lib/pipelines/run-enrich-manual";

export async function POST() {
  if (isEnrichInProgress()) {
    return NextResponse.json({ error: "Contact enrichment is already running." }, { status: 409 });
  }

  try {
    const summary = await runEnrichManualJobs(16);
    return NextResponse.json(summary);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
