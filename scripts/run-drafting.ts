// CLI entrypoint to run Agent 2 (writer-agent) <-> Agent 3 (critic-agent) manually.
import { db } from "../lib/db/client";
import { runDrafting } from "../lib/pipelines/run-drafting";
import { createLogger } from "../lib/utils/logger";

const log = createLogger("draft-cli");

async function main(): Promise<void> {
  const summary = await runDrafting({ ignorePause: true });
  log.info("CLI drafting summary", { ...summary });
}

main()
  .catch((err: unknown) => {
    log.error("CLI drafting error", { error: err instanceof Error ? err.message : String(err) });
    process.exitCode = 1;
  })
  .finally(async () => {
    await db.$disconnect();
  });
