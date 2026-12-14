// Repository for company records, 90-day contact cooldowns, and blacklists.
import { db } from "../client";

export function normalizeDomain(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//, "")
    .replace(/^www\./, "")
    .split("/")[0] ?? raw.trim().toLowerCase();
}

export async function upsertCompany(input: {
  domain: string;
  name: string;
  isBlacklisted?: boolean;
}) {
  const domain = normalizeDomain(input.domain);
  return db.company.upsert({
    where: { domain },
    create: {
      domain,
      name: input.name.trim(),
      isBlacklisted: input.isBlacklisted ?? false,
    },
    update: {
      name: input.name.trim(),
    },
  });
}

export async function isCompanyBlockedOrCoolingDown(
  domainRaw: string,
  cooldownDays: number,
  profileBlacklist: string[]
): Promise<{ blocked: boolean; reason?: string }> {
  const domain = normalizeDomain(domainRaw);

  const matchesProfileBlacklist = profileBlacklist.some((entry) => {
    const clean = entry.trim().toLowerCase();
    return clean.length > 0 && (domain === clean || domain.includes(clean));
  });
  if (matchesProfileBlacklist) {
    return { blocked: true, reason: "Matches profile employer blacklist" };
  }

  const existing = await db.company.findUnique({ where: { domain } });
  if (!existing) return { blocked: false };

  if (existing.isBlacklisted) {
    return { blocked: true, reason: "Company blacklisted in SQLite" };
  }

  if (existing.lastContactedAt) {
    const msSinceContact = Date.now() - existing.lastContactedAt.getTime();
    const daysSinceContact = msSinceContact / (1000 * 60 * 60 * 24);
    if (daysSinceContact < cooldownDays) {
      return {
        blocked: true,
        reason: `Contacted ${Math.floor(daysSinceContact)}d ago (cooldown ${cooldownDays}d)`,
      };
    }
  }

  return { blocked: false };
}

export async function markCompanyContacted(companyId: number) {
  return db.company.update({
    where: { id: companyId },
    data: { lastContactedAt: new Date() },
  });
}

export async function blacklistCompany(companyId: number) {
  return db.company.update({
    where: { id: companyId },
    data: { isBlacklisted: true },
  });
}
