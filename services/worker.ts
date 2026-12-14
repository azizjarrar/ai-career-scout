// PM2 background worker (applyjobs-worker): heartbeat and Africa/Tunis cron scheduler.
import cron from "node-cron";
import { getEnv } from "../lib/config/env";
import { loadAppSettings } from "../lib/config/load-config";
import { getOrInitWorkerStatus, recordWorkerHeartbeat } from "../lib/db/repositories/worker-status-repo";
import { runDiscovery } from "../lib/pipelines/run-discovery";
import { runDrafting } from "../lib/pipelines/run-drafting";
import { runSendingTick } from "../lib/pipelines/run-sending";
import { createLogger } from "../lib/utils/logger";

const log = createLogger("worker");

async function startWorker(): Promise<void> {
  const env = getEnv();
  const settings = loadAppSettings();
  await getOrInitWorkerStatus();

  log.info("applyjobs-worker started", {
    timezone: env.TIMEZONE,
    dryRun: settings.dryRun,
    maxEmailsPerDay: settings.maxEmailsSentPerDay,
  });

  // 30-second heartbeat so the Next.js dashboard can show live Online/Paused status.
  await recordWorkerHeartbeat();
  setInterval(() => {
    recordWorkerHeartbeat().catch((err: unknown) => {
      log.error("Heartbeat update failed", { error: String(err) });
    });
  }, 30_000);

  // 07:30 Mon-Fri: Run Agent 1 (scout-agent) followed immediately by Agent 2 <-> Agent 3 drafting.
  cron.schedule(
    "30 7 * * 1-5",
    async () => {
      try {
        await runDiscovery();
        await runDrafting();
      } catch (err: unknown) {
        log.error("Scheduled discovery/drafting cycle failed", {
          error: err instanceof Error ? err.message : String(err),
        });
      }
    },
    { timezone: env.TIMEZONE }
  );

  // Every 30 min Mon-Fri: Pick up any manually discovered ENRICHED jobs (0 LLM calls when empty).
  cron.schedule(
    "*/30 * * * 1-5",
    () => {
      runDrafting().catch((err: unknown) => {
        log.error("Scheduled drafting poll failed", {
          error: err instanceof Error ? err.message : String(err),
        });
      });
    },
    { timezone: env.TIMEZONE }
  );

  // Every 5 min during Mon-Fri 09:00-17:00: Send at most 1 APPROVED email per randomized window.
  cron.schedule(
    "*/5 9-16 * * 1-5",
    () => {
      runSendingTick().catch((err: unknown) => {
        log.error("Scheduled sending tick failed", {
          error: err instanceof Error ? err.message : String(err),
        });
      });
    },
    { timezone: env.TIMEZONE }
  );

  // Every 2h 08:00-20:00 Mon-Fri: IMAP reply checker (wired in Phase 5).
  cron.schedule(
    "0 8-20/2 * * 1-5",
    () => {
      log.info("Scheduled 2-hour IMAP reply check (Phase 5 pipeline hook)");
    },
    { timezone: env.TIMEZONE }
  );
}

startWorker().catch((err: unknown) => {
  log.error("Fatal worker startup error", { error: String(err) });
  process.exit(1);
});
