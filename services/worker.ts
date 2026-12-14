// PM2 background worker (applyjobs-worker): heartbeat and Africa/Tunis cron scheduler.
import cron from "node-cron";
import { getEnv } from "../lib/config/env";
import { loadAppSettings } from "../lib/config/load-config";
import { getOrInitWorkerStatus, recordWorkerHeartbeat } from "../lib/db/repositories/worker-status-repo";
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

  // Scheduled slots (wired to pipelines in Phases 2–5).
  cron.schedule(
    "30 7 * * 1-5",
    () => {
      log.info("Scheduled 07:30 discovery tick (Phase 2 pipeline hook)");
    },
    { timezone: env.TIMEZONE }
  );

  cron.schedule(
    "*/30 * * * 1-5",
    () => {
      log.info("Scheduled 30-min drafting poll (Phase 3 pipeline hook)");
    },
    { timezone: env.TIMEZONE }
  );

  cron.schedule(
    "*/5 9-16 * * 1-5",
    () => {
      log.info("Scheduled 5-min paced sender tick (Phase 4 pipeline hook)");
    },
    { timezone: env.TIMEZONE }
  );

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
