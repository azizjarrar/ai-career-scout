// Agent 1 (Step 1): Plans diverse, high-signal European Google Search queries using gpt-6-luna.
import { z } from "zod";
import type { LlmProvider, LlmUsage } from "../../adapters/llm/types";
import type { SearchTimeRange } from "../../adapters/search/types";
import type { UserProfile } from "../../types/schemas";

export const plannedQuerySchema = z.object({
  query: z.string().min(8).max(200),
  category: z.enum(["ATS_BOARD", "DIRECT_EMAIL", "COMPANY_CAREERS"]),
  countryCode: z.string().length(2),
  timeRange: z.enum(["day", "week", "month", "any"]),
});

const queryPlanResponseSchema = z.object({
  queries: z.array(plannedQuerySchema).min(1).max(20),
});

export type PlannedQuery = z.infer<typeof plannedQuerySchema>;

export interface HistoricalQueryStat {
  query: string;
  timesRun: number;
  qualifiedFound: number;
  avgMatchScore: number;
}

const SYSTEM_PROMPT = `You are scout-agent's Google Search Query Planner for a Senior Azure Cloud, AI Agents & Security Engineer targeting ALL EUROPE (Remote EU/UK + European Relocation / Visa Sponsorship).

CRITICAL rules so Google returns REAL active European job postings (NOT 0 results):
1. Keep every query SIMPLE and high-yield (2–3 concepts max, NEVER stack 4+ filters):
   - GOOD: site:job-boards.greenhouse.io "AI Engineer" Europe
   - GOOD: site:job-boards.eu.greenhouse.io ("AI Engineer" OR "Cloud Security" OR "Azure")
   - GOOD: site:jobs.ashbyhq.com "AI Engineer" (Europe OR London OR Berlin OR Remote)
   - GOOD: site:jobs.lever.co ("AI Engineer" OR "Cloud Engineer") (Europe OR UK OR Germany)
   - GOOD: site:apply.workable.com ("Azure" OR "AI Engineer") (Remote OR Europe)
   - GOOD: ("careers@" OR "jobs@") "AI Engineer" (Berlin OR Amsterdam OR London OR Paris OR Remote)
2. IMPORTANT: For Greenhouse, prefer site:job-boards.greenhouse.io and site:job-boards.eu.greenhouse.io (modern Greenhouse URLs with 10x more active EU postings than boards.greenhouse.io).
3. Use timeRange "any" for ATS_BOARD (ATS platforms automatically delete closed roles; adding strict date filters hides most live postings), and "month" for DIRECT_EMAIL / COMPANY_CAREERS.
4. Mix categories: ~70% ATS_BOARD (Greenhouse, Ashby, Lever, Workable), ~20% DIRECT_EMAIL, ~10% COMPANY_CAREERS.
5. Rotate countryCode across European hubs (de, nl, fr, gb, ch, se, ie, es).
6. NEVER include blacklisted companies or the literal words "company careers".
7. Return strictly valid JSON: { "queries": [ { "query", "category", "countryCode", "timeRange" } ] }`;

export async function planSearchQueries(input: {
  llm: LlmProvider;
  profile: UserProfile;
  maxQueries: number;
  history: HistoricalQueryStat[];
}): Promise<{ queries: PlannedQuery[]; usage: LlmUsage }> {
  const historySummary =
    input.history.length > 0
      ? input.history
          .slice(0, 12)
          .map(
            (h) =>
              `- "${h.query}" (runs=${h.timesRun}, qualified=${h.qualifiedFound}, avgScore=${h.avgMatchScore})`
          )
          .join("\n")
      : "No historical runs yet — create a balanced first-day mix.";

  const userPrompt = `Generate exactly ${input.maxQueries} diverse Google Search queries for today.

Candidate Headline: ${input.profile.headline}
Target Roles: ${input.profile.targetRoles.join(", ")}
Top Skills: ${input.profile.coreSkills.slice(0, 14).join(", ")}
Target Countries (2-letter codes): ${input.profile.targetSearchCountries.join(", ")}
Blacklisted companies (NEVER target): ${input.profile.blacklistedCompanies.join(", ")}

Past Query Performance:
${historySummary}

Double down on patterns that found qualified jobs and explore fresh combinations across European ATS boards and direct-email job posts.`;

  const res = await input.llm.completeJson(
    {
      systemPrompt: SYSTEM_PROMPT,
      userPrompt,
      temperature: 0.5,
      maxTokens: 1600,
    },
    queryPlanResponseSchema
  );

  return {
    queries: res.data.queries.slice(0, input.maxQueries),
    usage: res.usage,
  };
}

export function toSearchTimeRange(value: PlannedQuery["timeRange"]): SearchTimeRange {
  return value;
}
