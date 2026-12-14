// Crash-safe, human-paced sender sending at most 1 APPROVED email per randomized window.
import path from "node:path";
import { GmailSmtpAdapter } from "../adapters/email/gmail-smtp";
import { composeFinalEmailBody } from "../agents/writer/email-writer";
import { getEnv } from "../config/env";
import { loadAppSettings, loadUserProfile, resolveCvAbsolutePath } from "../config/load-config";
import { db } from "../db/client";
import { markCompanyContacted } from "../db/repositories/company-repo";
import { countEmailsSentToday } from "../db/repositories/email-repo";
import { updateJobStatus } from "../db/repositories/job-repo";
import { finishRunLog, startRunLog } from "../db/repositories/run-log-repo";
import {
  getOrInitWorkerStatus,
  setNextAllowedSendAt,
} from "../db/repositories/worker-status-repo";
import { validateOutreachGuardrails } from "../guardrails/validate-email";
import { createLogger } from "../utils/logger";
import { computeNextSendTimestamp } from "../utils/sleep";

const log = createLogger("paced-sender");

export interface SendingTickResult {
  sent: boolean;
  simulatedDryRun: boolean;
  reason: string;
  emailId?: number;
  toEmail?: string;
  nextAllowedSendAt?: string;
}

function isInsideSendWindow(timezone: string, startHour: number, endHour: number): boolean {
  const formatter = new Intl.DateTimeFormat("en-US", {
    timeZone: timezone,
    weekday: "short",
    hour: "2-digit",
    hour12: false,
  });
  const parts = formatter.formatToParts(new Date());
  const weekday = parts.find((p) => p.type === "weekday")?.value ?? "";
  const hour = Number(parts.find((p) => p.type === "hour")?.value ?? "-1");

  if (weekday === "Sat" || weekday === "Sun") return false;
  return hour >= startHour && hour < endHour;
}

function addBusinessDays(start: Date, businessDays: number): Date {
  const result = new Date(start);
  let added = 0;
  while (added < businessDays) {
    result.setDate(result.getDate() + 1);
    const day = result.getDay();
    if (day !== 0 && day !== 6) added += 1;
  }
  return result;
}

export async function runSendingTick(options: {
  ignoreWindowAndDelay?: boolean;
  ignorePause?: boolean;
} = {}): Promise<SendingTickResult> {
  const env = getEnv();
  const profile = loadUserProfile();
  const settings = loadAppSettings();
  const worker = await getOrInitWorkerStatus();

  if (worker.isPaused && !options.ignorePause) {
    return { sent: false, simulatedDryRun: settings.dryRun, reason: "Worker is paused." };
  }

  if (
    !options.ignoreWindowAndDelay &&
    !isInsideSendWindow(env.TIMEZONE, settings.sendWindowStartHour, settings.sendWindowEndHour)
  ) {
    return {
      sent: false,
      simulatedDryRun: settings.dryRun,
      reason: `Outside Mon–Fri ${settings.sendWindowStartHour}:00–${settings.sendWindowEndHour}:00 (${env.TIMEZONE}) window.`,
    };
  }

  if (
    !options.ignoreWindowAndDelay &&
    worker.nextAllowedSendAt &&
    worker.nextAllowedSendAt.getTime() > Date.now()
  ) {
    return {
      sent: false,
      simulatedDryRun: settings.dryRun,
      reason: `Waiting for next randomized send slot (${worker.nextAllowedSendAt.toISOString()}).`,
      nextAllowedSendAt: worker.nextAllowedSendAt.toISOString(),
    };
  }

  const sentToday = await countEmailsSentToday();
  if (sentToday >= settings.maxEmailsSentPerDay) {
    return {
      sent: false,
      simulatedDryRun: settings.dryRun,
      reason: `Daily email cap reached (${sentToday}/${settings.maxEmailsSentPerDay}).`,
    };
  }

  const nextEmail = await db.outreachEmail.findFirst({
    where: { status: "APPROVED" },
    include: {
      job: { include: { company: true } },
      contact: true,
    },
    orderBy: [{ createdAt: "asc" }],
  });

  if (!nextEmail) {
    return {
      sent: false,
      simulatedDryRun: settings.dryRun,
      reason: "No APPROVED emails in queue.",
    };
  }

  // Atomic claim so overlapping ticks or PM2 restarts can never double-send.
  const claimed = await db.outreachEmail.updateMany({
    where: { id: nextEmail.id, status: "APPROVED" },
    data: { status: "SENDING" },
  });
  if (claimed.count === 0) {
    return { sent: false, simulatedDryRun: settings.dryRun, reason: "Email already claimed." };
  }

  const run = await startRunLog("SENDING");

  try {
    const guardrail = await validateOutreachGuardrails({
      subject: nextEmail.subject,
      baseBody: nextEmail.body,
      companyDomain: nextEmail.job.company.domain,
      mxVerified: nextEmail.contact.mxVerified,
      settings,
      profile,
      requireCvFileOnDisk: true,
    });

    if (!guardrail.ok) {
      const reason = guardrail.errors.join(" | ");
      await db.outreachEmail.update({
        where: { id: nextEmail.id },
        data: { status: "FAILED", lastError: reason },
      });
      await finishRunLog(run.id, { status: "FAILED", errorMessage: reason });
      return { sent: false, simulatedDryRun: settings.dryRun, reason, emailId: nextEmail.id };
    }

    const cvAbsolutePath = resolveCvAbsolutePath(settings);
    const finalBody = composeFinalEmailBody(nextEmail.body, nextEmail.includedAiPs, profile);
    const sender = new GmailSmtpAdapter();

    const result = await sender.sendApplicationEmail({
      toEmail: nextEmail.contact.email,
      toName: nextEmail.contact.name,
      subject: nextEmail.subject,
      plainTextBody: finalBody,
      cvAbsolutePath,
      cvAttachmentFilename: path.basename(cvAbsolutePath),
      dryRun: settings.dryRun,
    });

    const now = new Date();
    const nextSlot = computeNextSendTimestamp(
      settings.minSendDelayMinutes,
      settings.maxSendDelayMinutes
    );

    if (result.simulatedDryRun) {
      // In DRY_RUN, revert back to APPROVED so nothing is falsely marked SENT in SQLite.
      await db.outreachEmail.update({
        where: { id: nextEmail.id },
        data: { status: "APPROVED", lastError: null },
      });
      await finishRunLog(run.id, {
        status: "COMPLETED",
        summary: {
          dryRun: true,
          emailId: nextEmail.id,
          toEmail: nextEmail.contact.email,
          company: nextEmail.job.company.name,
        },
      });
      return {
        sent: false,
        simulatedDryRun: true,
        reason: `[DRY_RUN] Verified & simulated send to ${nextEmail.contact.email} (set DRY_RUN=false in .env and settings.json when ready to send for real).`,
        emailId: nextEmail.id,
        toEmail: nextEmail.contact.email,
      };
    }

    await db.outreachEmail.update({
      where: { id: nextEmail.id },
      data: {
        status: "SENT",
        messageIdHeader: result.messageId,
        sentAt: now,
        followUpScheduledFor: addBusinessDays(now, settings.followUpAfterBusinessDays),
        lastError: null,
      },
    });
    await updateJobStatus(nextEmail.jobId, "SENT");
    await markCompanyContacted(nextEmail.job.companyId);
    await setNextAllowedSendAt(nextSlot);

    await finishRunLog(run.id, {
      status: "COMPLETED",
      summary: {
        dryRun: false,
        emailId: nextEmail.id,
        toEmail: nextEmail.contact.email,
        company: nextEmail.job.company.name,
        messageId: result.messageId,
      },
    });

    log.info("Email sent and paced", {
      emailId: nextEmail.id,
      to: nextEmail.contact.email,
      nextAllowedSendAt: nextSlot.toISOString(),
    });

    return {
      sent: true,
      simulatedDryRun: false,
      reason: `Sent to ${nextEmail.contact.email}`,
      emailId: nextEmail.id,
      toEmail: nextEmail.contact.email,
      nextAllowedSendAt: nextSlot.toISOString(),
    };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    await db.outreachEmail.update({
      where: { id: nextEmail.id },
      data: { status: "FAILED", lastError: message },
    });
    await finishRunLog(run.id, { status: "FAILED", errorMessage: message });
    log.error("Sending tick failed", { emailId: nextEmail.id, error: message });
    throw err;
  }
}
