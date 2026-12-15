// Deterministic email syntax validation, junk filtering, and live DNS MX verification.
import { resolve4, resolveMx } from "node:dns/promises";

const EMAIL_SYNTAX = /^[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}$/i;

const BLOCKED_LOCAL_PARTS = new Set([
  "noreply",
  "no-reply",
  "donotreply",
  "do-not-reply",
  "mailer-daemon",
  "postmaster",
  "privacy",
  "gdpr",
  "dpo",
  "legal",
  "abuse",
  "security",
  "support",
  "help",
  "billing",
  "sales",
  "marketing",
  "press",
  "media",
  "webmaster",
  "admin",
  "unsubscribe",
  "onvousrepond",
  "freelancer",
  "freelancers",
  "service",
  "services",
  "kundenservice",
  "customerservice",
  "customer-service",
  "customercare",
  "client",
  "clients",
  "feedback",
  "orders",
  "invoices",
  "accounting",
]);

const BLOCKED_DOMAINS = new Set([
  "example.com",
  "example.org",
  "sentry.io",
  "wixpress.com",
  "cloudflare.com",
  "greenhouse.io",
  "lever.co",
  "ashbyhq.com",
  "workable.com",
  "linkedin.com",
  "indeed.com",
  "glassdoor.com",
  "gmail.com.png",
  "schema.org",
  "w3.org",
]);

const IMAGE_EXTENSIONS = [".png", ".jpg", ".jpeg", ".gif", ".svg", ".webp", ".ico", ".css", ".js"];

export interface MxVerifyResult {
  email: string;
  validSyntax: boolean;
  mxVerified: boolean;
  reason?: string;
}

export function isPlausibleHiringEmail(rawEmail: string): boolean {
  const email = rawEmail.trim().toLowerCase();
  if (!EMAIL_SYNTAX.test(email)) return false;
  if (IMAGE_EXTENSIONS.some((ext) => email.endsWith(ext))) return false;

  const [localPart, domain] = email.split("@");
  if (!localPart || !domain) return false;
  if (BLOCKED_LOCAL_PARTS.has(localPart)) return false;
  if (BLOCKED_DOMAINS.has(domain)) return false;
  if (localPart.length > 64 || domain.length > 253) return false;

  return true;
}

export function extractPlausibleEmails(text: string): string[] {
  const matches = text.match(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g) ?? [];
  const unique = new Set<string>();
  for (const match of matches) {
    const clean = match.trim().toLowerCase().replace(/\.$/, "");
    if (isPlausibleHiringEmail(clean)) {
      unique.add(clean);
    }
  }
  return Array.from(unique);
}

export async function verifyEmailMx(rawEmail: string): Promise<MxVerifyResult> {
  const email = rawEmail.trim().toLowerCase();
  if (!isPlausibleHiringEmail(email)) {
    return { email, validSyntax: false, mxVerified: false, reason: "Invalid or non-hiring email" };
  }

  const domain = email.split("@")[1];
  if (!domain) {
    return { email, validSyntax: false, mxVerified: false, reason: "Missing domain" };
  }

  try {
    const mxRecords = await resolveMx(domain);
    if (mxRecords.length > 0) {
      return { email, validSyntax: true, mxVerified: true };
    }
  } catch {
    // Fallback to A record per RFC 5321 when MX is absent.
    try {
      const aRecords = await resolve4(domain);
      if (aRecords.length > 0) {
        return { email, validSyntax: true, mxVerified: true };
      }
    } catch {
      return { email, validSyntax: true, mxVerified: false, reason: "No MX or A DNS records found" };
    }
  }

  return { email, validSyntax: true, mxVerified: false, reason: "No MX records" };
}
