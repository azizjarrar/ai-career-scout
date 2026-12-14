// Nodemailer Gmail SMTP adapter sending plain-text outreach with the finalized CV PDF attached.
import { randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import nodemailer, { type Transporter } from "nodemailer";
import { getEnv } from "../../config/env";
import { createLogger } from "../../utils/logger";
import type { EmailSender, SendApplicationRequest, SendApplicationResult } from "./types";

const log = createLogger("gmail-smtp");

export class GmailSmtpAdapter implements EmailSender {
  private readonly fromAddress: string;
  private readonly fromName: string;
  private readonly transporter: Transporter;

  constructor() {
    const env = getEnv();
    if (!env.SMTP_USER || !env.SMTP_PASS) {
      throw new Error("Missing SMTP_USER or SMTP_PASS in .env for Gmail SMTP.");
    }
    this.fromAddress = env.SMTP_USER;
    this.fromName = env.EMAIL_FROM_NAME;
    this.transporter = nodemailer.createTransport({
      host: env.SMTP_HOST,
      port: env.SMTP_PORT,
      secure: env.SMTP_PORT === 465,
      auth: {
        user: env.SMTP_USER,
        pass: env.SMTP_PASS,
      },
    });
  }

  async verifyConnection(): Promise<boolean> {
    await this.transporter.verify();
    return true;
  }

  async sendApplicationEmail(request: SendApplicationRequest): Promise<SendApplicationResult> {
    if (!existsSync(request.cvAbsolutePath)) {
      throw new Error(`Static CV PDF not found at ${request.cvAbsolutePath}`);
    }

    const domain = this.fromAddress.split("@")[1] ?? "gmail.com";
    const messageId = `<applyjobs-${randomUUID()}@${domain}>`;

    if (request.dryRun) {
      log.info("[DRY_RUN] Simulated email send (nothing sent over SMTP)", {
        to: request.toEmail,
        subject: request.subject,
        cvAttached: request.cvAttachmentFilename,
        messageId,
      });
      return { messageId, simulatedDryRun: true };
    }

    const toHeader = request.toName
      ? `"${request.toName.replace(/"/g, "")}" <${request.toEmail}>`
      : request.toEmail;

    const info = await this.transporter.sendMail({
      from: `"${this.fromName}" <${this.fromAddress}>`,
      to: toHeader,
      subject: request.subject,
      text: request.plainTextBody,
      messageId,
      attachments: [
        {
          filename: request.cvAttachmentFilename,
          path: request.cvAbsolutePath,
          contentType: "application/pdf",
        },
      ],
    });

    log.info("Sent plain-text application email via Gmail SMTP", {
      to: request.toEmail,
      subject: request.subject,
      messageId: info.messageId || messageId,
    });

    return {
      messageId: info.messageId || messageId,
      simulatedDryRun: false,
    };
  }
}
