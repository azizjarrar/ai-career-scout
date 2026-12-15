// Deterministic non-LLM guardrails checked before queuing or sending any outreach email.
import { existsSync } from "node:fs";
import { resolveCvAbsolutePath } from "../config/load-config";
import { isCompanyBlockedOrCoolingDown } from "../db/repositories/company-repo";
import type { AppSettings, UserProfile } from "../types/schemas";

const BANNED_CLICHE_PATTERNS: RegExp[] = [
  /i hope this email finds you well/i,
  /i am writing to express my interest/i,
  /i am thrilled to/i,
  /\bdelve\b/i,
  /\btestament to\b/i,
  /\bpassionate about\b/i,
  /\bsynergy\b/i,
  /\brockstar\b/i,
  /\bgame[- ]changer\b/i,
  /caught my eye/i,
  /in my wheelhouse/i,
  /the default in production/i,
  /—/,
];

export interface EmailGuardrailResult {
  ok: boolean;
  wordCount: number;
  errors: string[];
}

export function countWords(text: string): number {
  return text.trim().split(/\s+/).filter(Boolean).length;
}

export async function validateOutreachGuardrails(input: {
  subject: string;
  baseBody: string;
  companyDomain: string;
  mxVerified: boolean;
  settings: AppSettings;
  profile: UserProfile;
  requireCvFileOnDisk: boolean;
}): Promise<EmailGuardrailResult> {
  const errors: string[] = [];
  const subject = input.subject.trim();
  const body = input.baseBody.trim();
  const wordCount = countWords(body);

  if (subject.length < 5 || subject.length > 110) {
    errors.push(`Subject length (${subject.length}) must be between 5 and 110 characters.`);
  }

  if (wordCount < 25) {
    errors.push(`Email body too short (${wordCount} words).`);
  }
  if (wordCount > input.settings.maxEmailBodyWords) {
    errors.push(
      `Email body too long (${wordCount} words > max ${input.settings.maxEmailBodyWords}).`
    );
  }

  for (const pattern of BANNED_CLICHE_PATTERNS) {
    if (pattern.test(body)) {
      errors.push(`Contains banned AI cliché matching ${pattern.toString()}.`);
    }
  }

  if (!input.mxVerified) {
    errors.push("Recipient email has not passed DNS MX verification.");
  }

  const companyCheck = await isCompanyBlockedOrCoolingDown(
    input.companyDomain,
    input.settings.companyCooldownDays,
    input.profile.blacklistedCompanies
  );
  if (companyCheck.blocked) {
    errors.push(companyCheck.reason ?? "Company is blacklisted or within 90-day cooldown.");
  }

  if (input.requireCvFileOnDisk) {
    const cvPath = resolveCvAbsolutePath(input.settings);
    if (!existsSync(cvPath)) {
      errors.push(`Static CV PDF missing at ${cvPath}.`);
    }
  }

  return {
    ok: errors.length === 0,
    wordCount,
    errors,
  };
}
