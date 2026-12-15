// Manual trigger endpoint for running scout-agent discovery from the dashboard.
import { NextResponse } from "next/server";
import { isDiscoveryInProgress, runDiscovery } from "@/lib/pipelines/run-discovery";

export async function POST() {
  if (isDiscoveryInProgress()) {
    return NextResponse.json(
      { error: "Discovery is already running." },
      { status: 409 }
    );
  }

  try {
    const summary = await runDiscovery({
      ignorePause: true,
      isManual: true,
      maxQueriesOverride: 6,
      maxPagesOverride: 16,
    });
    return NextResponse.json(summary);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
