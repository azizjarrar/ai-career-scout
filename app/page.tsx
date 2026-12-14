// Phase 1 status overview page (Approval Queue UI lands in Phase 4).
import { connection } from "next/server";
import { loadAppSettings, loadUserProfile } from "@/lib/config/load-config";
import { db } from "@/lib/db/client";
import { getOrInitWorkerStatus } from "@/lib/db/repositories/worker-status-repo";

export default async function DashboardHomePage() {
  await connection();
  const profile = loadUserProfile();
  const settings = loadAppSettings();
  const worker = await getOrInitWorkerStatus();
  const [jobCount, pendingCount, sentCount] = await Promise.all([
    db.job.count(),
    db.outreachEmail.count({ where: { status: "PENDING_APPROVAL" } }),
    db.outreachEmail.count({ where: { status: "SENT" } }),
  ]);

  return (
    <main className="mx-auto max-w-4xl px-6 py-10">
      <header className="border-b border-rule pb-6">
        <p className="text-xs font-semibold uppercase tracking-wider text-brand">
          ai-career-scout · Phase 1 Foundation
        </p>
        <h1 className="mt-1 text-2xl font-semibold text-ink">{profile.fullName}</h1>
        <p className="mt-1 text-sm text-ink-soft">{profile.headline}</p>
      </header>

      <section className="mt-6 grid grid-cols-1 gap-4 sm:grid-cols-3">
        <div className="rounded-lg border border-rule bg-surface p-4">
          <p className="text-xs text-ink-soft">Discovered Jobs</p>
          <p className="mt-1 text-2xl font-semibold text-ink">{jobCount}</p>
        </div>
        <div className="rounded-lg border border-rule bg-surface p-4">
          <p className="text-xs text-ink-soft">Pending Approval</p>
          <p className="mt-1 text-2xl font-semibold text-ink">{pendingCount}</p>
        </div>
        <div className="rounded-lg border border-rule bg-surface p-4">
          <p className="text-xs text-ink-soft">Emails Sent</p>
          <p className="mt-1 text-2xl font-semibold text-ink">{sentCount}</p>
        </div>
      </section>

      <section className="mt-6 rounded-lg border border-rule bg-surface p-5 text-sm">
        <h2 className="font-semibold text-ink">Runtime Guardrails</h2>
        <ul className="mt-3 space-y-1.5 text-ink-soft">
          <li>
            Mode:{" "}
            <span className="font-medium text-ink">
              {settings.dryRun ? "DRY RUN (no real emails sent)" : "LIVE"}
            </span>
          </li>
          <li>Daily email cap: {settings.maxEmailsSentPerDay}/day</li>
          <li>Minimum match score: {settings.minMatchScore}/100</li>
          <li>Static CV: {settings.cvFilePath}</li>
          <li>Worker paused: {worker.isPaused ? "Yes" : "No"}</li>
        </ul>
      </section>
    </main>
  );
}
