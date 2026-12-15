// Agent 1 (Step 4): Finds & MX-verifies real hiring emails (never hallucinates addresses).
import { z } from "zod";
import type { LlmProvider, LlmUsage } from "../../adapters/llm/types";
import type { SearchProvider } from "../../adapters/search/types";
import { getEnv } from "../../config/env";
import { normalizeDomain } from "../../db/repositories/company-repo";
import { extractPlausibleEmails, verifyEmailMx } from "../../guardrails/verify-mx";
import type { ContactSource, RecipientType } from "../../types/schemas";
import { fetchCleanPage } from "../../utils/fetch-page";

interface CandidateEmailEvidence {
  email: string;
  source: ContactSource;
  contextSnippet: string;
}

export interface ResearchedContact {
  email: string;
  name?: string;
  roleTitle?: string;
  recipientType: RecipientType;
  source: ContactSource;
  mxVerified: boolean;
}

const classificationSchema = z.object({
  bestEmail: z.string().email().nullable(),
  name: z.string().nullable().optional(),
  roleTitle: z.string().nullable().optional(),
  recipientType: z.enum(["TECHNICAL", "HR"]).default("HR"),
  rejectReason: z.string().nullable().optional(),
});

const HIRING_LOCAL_HINTS = [
  "career",
  "jobs",
  "talent",
  "recruit",
  "hiring",
  "hr",
  "people",
  "apply",
  "team",
  "cto",
  "founder",
  "engineering",
  "hello",
  "contact",
  "info",
];

function isRelevantEmailForCompany(email: string, companyDomain: string, companyName: string): boolean {
  const [localPart, emailDomain] = email.toLowerCase().split("@");
  if (!localPart || !emailDomain) return false;

  // Exact or subdomain match with the company domain.
  if (emailDomain === companyDomain || emailDomain.endsWith(`.${companyDomain}`)) {
    return true;
  }

  // Brand-root match (handles e.g. eqtpartners.com vs eqtgroup.com, or grafana.com vs grafanalabs.com).
  const companyToken = companyName
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "")
    .slice(0, 6);
  const domainRoot = emailDomain.split(".")[0] ?? "";
  if (companyToken.length >= 4 && (domainRoot.includes(companyToken) || companyToken.includes(domainRoot))) {
    return true;
  }

  // Hiring inbox explicitly hosted on a related corporate domain discovered on the company's own site.
  return HIRING_LOCAL_HINTS.some((hint) => localPart.includes(hint));
}

async function lookupHunterDomain(domain: string): Promise<CandidateEmailEvidence[]> {
  const apiKey = getEnv().HUNTER_API_KEY;
  if (!apiKey) return [];

  try {
    const url = `https://api.hunter.io/v2/domain-search?domain=${encodeURIComponent(domain)}&limit=5&api_key=${encodeURIComponent(apiKey)}`;
    const res = await fetch(url);
    if (!res.ok) return [];
    const data = (await res.json()) as {
      data?: {
        emails?: Array<{
          value?: string;
          first_name?: string;
          last_name?: string;
          position?: string;
        }>;
      };
    };

    return (data.data?.emails ?? [])
      .filter((e): e is { value: string; first_name?: string; last_name?: string; position?: string } =>
        Boolean(e.value)
      )
      .map((e) => ({
        email: e.value.toLowerCase(),
        source: "HUNTER" as const,
        contextSnippet: `Hunter match: ${[e.first_name, e.last_name].filter(Boolean).join(" ")} (${e.position ?? "unknown role"})`,
      }));
  } catch {
    return [];
  }
}

export async function researchVerifiedContact(input: {
  llm: LlmProvider;
  search: SearchProvider;
  companyName: string;
  companyDomain: string;
  jobTitle: string;
  pageEmails: string[];
  maxFollowUpSearches: number;
  remainingSearchBudget: number;
}): Promise<{
  contact: ResearchedContact | null;
  searchCallsUsed: number;
  usage: LlmUsage;
}> {
  const domain = normalizeDomain(input.companyDomain);
  const evidenceMap = new Map<string, CandidateEmailEvidence>();
  let searchCallsUsed = 0;

  const addEvidence = (emailRaw: string, source: ContactSource, contextSnippet: string) => {
    const email = emailRaw.trim().toLowerCase();
    if (!evidenceMap.has(email)) {
      evidenceMap.set(email, { email, source, contextSnippet });
    }
  };

  // Priority 1: literal emails found directly on the job posting page (e.g. HN or direct apply post).
  for (const email of input.pageEmails) {
    addEvidence(email, "JOB_PAGE", `Listed directly on job posting for ${input.jobTitle}`);
  }

  // Priority 2 (0 search credits): scan company homepage + EU standard careers/contact/legal pages.
  if (evidenceMap.size === 0 && domain.includes(".")) {
    const directPages = [
      `https://${domain}/careers`,
      `https://${domain}/jobs`,
      `https://${domain}/contact`,
      `https://${domain}/contact-us`,
      `https://${domain}/impressum`,
      `https://${domain}/mentions-legales`,
      `https://${domain}/`,
    ];
    const fetched = await Promise.all(directPages.map((u) => fetchCleanPage(u)));
    for (const page of fetched) {
      if (!page) continue;
      for (const email of page.emailsFound) {
        if (isRelevantEmailForCompany(email, domain, input.companyName)) {
          addEvidence(email, "GOOGLE_AGENT", `Published on ${page.finalUrl}`);
        }
      }
    }
  }

  // Priority 3: up to maxFollowUpSearches targeted Google queries matching company hiring emails.
  const followUpQueries = [
    `"@${domain}" (careers OR jobs OR talent OR recruiting OR hr)`,
    `"${input.companyName}" ("careers@" OR "jobs@" OR "talent@" OR "recruiting@")`,
  ];

  const allowedFollowUps = Math.min(
    input.maxFollowUpSearches,
    input.remainingSearchBudget,
    followUpQueries.length
  );

  for (let i = 0; i < allowedFollowUps && evidenceMap.size === 0; i++) {
    const q = followUpQueries[i];
    if (!q) continue;

    searchCallsUsed += 1;
    try {
      const hits = await input.search.search({ query: q, limit: 6 });
      for (const hit of hits) {
        const snippetEmails = extractPlausibleEmails(`${hit.title} ${hit.snippet}`);
        for (const email of snippetEmails) {
          if (isRelevantEmailForCompany(email, domain, input.companyName)) {
            addEvidence(email, "GOOGLE_AGENT", `${hit.title} — ${hit.snippet}`);
          }
        }
      }

      if (evidenceMap.size === 0) {
        const onDomainHit = hits.find((h) => h.url.toLowerCase().includes(domain));
        if (onDomainHit) {
          const page = await fetchCleanPage(onDomainHit.url);
          if (page) {
            for (const email of page.emailsFound) {
              if (isRelevantEmailForCompany(email, domain, input.companyName)) {
                addEvidence(email, "GOOGLE_AGENT", `Found on ${page.finalUrl} (${page.pageTitle})`);
              }
            }
          }
        }
      }
    } catch {
      // Keep discovery resilient if a follow-up lookup fails.
    }
  }

  // Priority 4: optional Hunter.io domain lookup if configured.
  if (evidenceMap.size === 0) {
    const hunterMatches = await lookupHunterDomain(domain);
    for (const match of hunterMatches) {
      addEvidence(match.email, match.source, match.contextSnippet);
    }
  }

  // Verify MX records deterministically for all discovered literal candidates.
  const verifiedCandidates: CandidateEmailEvidence[] = [];
  for (const candidate of evidenceMap.values()) {
    const mx = await verifyEmailMx(candidate.email);
    if (mx.mxVerified) {
      verifiedCandidates.push(candidate);
    }
  }

  if (verifiedCandidates.length === 0) {
    return {
      contact: null,
      searchCallsUsed,
      usage: { inputTokens: 0, outputTokens: 0, estimatedCostUsd: 0 },
    };
  }

  // Use LLM strictly to rank and classify among ALREADY-VERIFIED literal emails.
  const listText = verifiedCandidates
    .map((c, idx) => `[${idx}] ${c.email} (source=${c.source}) — ${c.contextSnippet}`)
    .join("\n");

  const res = await input.llm.completeJson(
    {
      systemPrompt: `You strictly filter and classify verified email contacts for a Senior Azure/AI/Security job application.
CRITICAL RULES:
1. bestEmail MUST be copied verbatim from the provided list OR set to null if NONE of the emails are appropriate for a job application.
2. REJECT (set bestEmail=null) any customer-service, product-support, marketplace, sales, or unrelated inboxes (e.g. "onvousrepond@", "freelancer@", "service@", "support@", "clients@") AND reject generic "info@" at large enterprises (>500 employees).
3. ACCEPT only:
   - Direct CTO / VP Eng / Engineering Manager / Founder / Tech Recruiter personal email
   - Dedicated hiring inbox (careers@, jobs@, talent@, recruiting@, hr@, hiring@, people@, apply@)
   - Small-company/recruitment-agency general inbox ONLY if it clearly accepts job applications.
4. Set recipientType="TECHNICAL" for CTO, VP Eng, Engineering Manager, Founder, or Tech Lead; otherwise "HR".
Return strict JSON: { "bestEmail": string | null, "name": string | null, "roleTitle": string | null, "recipientType": "TECHNICAL" | "HR", "rejectReason": string | null }`,
      userPrompt: `Company: ${input.companyName} (${domain})\nRole: ${input.jobTitle}\n\nVerified Candidates:\n${listText}`,
      temperature: 0,
      maxTokens: 250,
    },
    classificationSchema
  );

  if (!res.data.bestEmail) {
    return { contact: null, searchCallsUsed, usage: res.usage };
  }

  const chosen = verifiedCandidates.find((c) => c.email === res.data.bestEmail!.toLowerCase());
  if (!chosen) {
    return { contact: null, searchCallsUsed, usage: res.usage };
  }

  return {
    contact: {
      email: chosen.email,
      name: res.data.name ?? undefined,
      roleTitle: res.data.roleTitle ?? undefined,
      recipientType: res.data.recipientType,
      source: chosen.source,
      mxVerified: true,
    },
    searchCallsUsed,
    usage: res.usage,
  };
}
