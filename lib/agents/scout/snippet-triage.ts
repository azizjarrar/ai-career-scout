// Agent 1 (Step 2): Batch-filters Google search hits to drop aggregators/junk before page fetching.
import { z } from "zod";
import type { LlmProvider, LlmUsage } from "../../adapters/llm/types";
import type { SearchHit } from "../../adapters/search/types";
import type { UserProfile } from "../../types/schemas";

const JUNK_HOST_PATTERNS = [
  "linkedin.com",
  "indeed.",
  "glassdoor.",
  "ziprecruiter.",
  "jooble.",
  "adzuna.",
  "talent.com",
  "simplyhired.",
  "monster.",
  "stepstone.",
  "xing.com",
  "youtube.com",
  "reddit.com",
  "medium.com",
  "wikipedia.org",
  "facebook.com",
  "instagram.com",
  "x.com",
  "twitter.com",
  "tiktok.com",
  "dailyremote.com",
  "jobgether.com",
  "remoterocketship.com",
  "himalayas.app",
];

const triageResponseSchema = z.object({
  keepIndices: z.array(z.number().int().min(0)),
});

export function filterObviousJunkHits(
  hits: SearchHit[],
  blacklistedCompanies: string[]
): SearchHit[] {
  const blacklistLower = blacklistedCompanies.map((b) => b.trim().toLowerCase()).filter(Boolean);

  return hits.filter((hit) => {
    try {
      const hostname = new URL(hit.url).hostname.toLowerCase();
      if (JUNK_HOST_PATTERNS.some((junk) => hostname.includes(junk))) return false;
      const combined = `${hostname} ${hit.title} ${hit.snippet}`.toLowerCase();
      if (blacklistLower.some((b) => combined.includes(b))) return false;
      return true;
    } catch {
      return false;
    }
  });
}

const SYSTEM_PROMPT = `You are scout-agent's fast Snippet Triage filter.
Given a list of Google Search results (index, title, url, snippet), return ONLY the indices that look like genuine active engineering job postings or direct company hiring pages in Europe / Remote Europe relevant to Azure, AI/LLM, Cloud Security, Python, or Node.js/TypeScript.

Drop:
- Blog articles, tutorials, news stories, salary surveys, courses, agency spam lists
- Clearly US-only onsite jobs, non-tech roles, or unpaid internships
- Generic company homepages with no specific role or hiring call

Return strictly JSON: { "keepIndices": [0, 2, ...] }`;

export async function triageSearchSnippets(input: {
  llm: LlmProvider;
  hits: SearchHit[];
  profile: UserProfile;
}): Promise<{ keptHits: SearchHit[]; usage: LlmUsage }> {
  const preFiltered = filterObviousJunkHits(input.hits, input.profile.blacklistedCompanies);
  if (preFiltered.length === 0) {
    return {
      keptHits: [],
      usage: { inputTokens: 0, outputTokens: 0, estimatedCostUsd: 0 },
    };
  }

  const formatted = preFiltered
    .map(
      (hit, idx) =>
        `[${idx}] Title: ${hit.title}\nURL: ${hit.url}\nSnippet: ${hit.snippet}${hit.date ? ` (${hit.date})` : ""}`
    )
    .join("\n\n");

  const res = await input.llm.completeJson(
    {
      systemPrompt: SYSTEM_PROMPT,
      userPrompt: `Target Roles: ${input.profile.targetRoles.join(", ")}\nTarget Regions: Europe / Remote EU / UK / Relocation\n\nSearch Results:\n${formatted}`,
      temperature: 0.1,
      maxTokens: 400,
    },
    triageResponseSchema
  );

  const validSet = new Set(
    res.data.keepIndices.filter((idx) => idx >= 0 && idx < preFiltered.length)
  );
  const keptHits = preFiltered.filter((_hit, idx) => validSet.has(idx));

  return { keptHits, usage: res.usage };
}
