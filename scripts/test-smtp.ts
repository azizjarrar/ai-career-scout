// Verifies Gmail SMTP App Password authentication and static CV PDF without sending any email.
import { existsSync } from "node:fs";
import { GmailSmtpAdapter } from "../lib/adapters/email/gmail-smtp";
import { loadAppSettings, resolveCvAbsolutePath } from "../lib/config/load-config";
import { createLogger } from "../lib/utils/logger";

const log = createLogger("smtp-check");

async function main(): Promise<void> {
  const settings = loadAppSettings();
  const cvPath = resolveCvAbsolutePath(settings);
  const sender = new GmailSmtpAdapter();

  await sender.verifyConnection();
  log.info("Gmail SMTP authentication verified (no email sent)", {
    cvPath,
    cvExists: existsSync(cvPath),
    dryRun: settings.dryRun,
  });
}

main().catch((err: unknown) => {
  log.error("Gmail SMTP verification failed", {
    error: err instanceof Error ? err.message : String(err),
  });
  process.exitCode = 1;
});
