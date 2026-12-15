// CLI entrypoint to run Agent 1 (scout-agent) manually with optional small test caps.
import { db } from "../lib/db/client";
import { runDiscovery } from "../lib/pipelines/run-discovery";
import { createLogger } from "../lib/utils/logger";

const log = createLogger("scout-cli");

async function main(): Promise<void> {
  const isSmoke = process.argv.includes("--smoke");
  const summary = await runDiscovery({
    ignorePause: true,
    isManual: true,
    maxQueriesOverride: isSmoke ? 4 : undefined,
    maxPagesOverride: isSmoke ? 8 : undefined,
  });
  log.info("CLI discovery summary", { ...summary });
}

main()
  .catch((err: unknown) => {
    log.error("CLI discovery error", { error: err instanceof Error ? err.message : String(err) });
    process.exitCode = 1;
  })
  .finally(async () => {
    await db.$disconnect();
  });
