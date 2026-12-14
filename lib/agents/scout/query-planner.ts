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
1. Keep every query BROAD enough to hit 5–10 real results — NEVER stack more than 3–4 concepts in a single query!
   - BAD (too narrow, 0 results): company careers Azure AI Foundry Bicep jobs France
   - GOOD: site:boards.greenhouse.io ("AI Engineer" OR "Cloud Security") (Europe OR Remote)
   - GOOD: site:jobs.ashbyhq.com ("AI Engineer" OR "Azure") (London OR Berlin OR Amsterdam OR Remote)
   - GOOD: site:jobs.lever.co ("Azure" OR "AI Engineer") (Europe OR UK OR Germany)
   - GOOD: site:apply.workable.com ("Azure" OR "AI Engineer") (Remote OR Europe)
   - GOOD: ("careers@" OR "jobs@") ("Azure" OR "AI Engineer") (Berlin OR Amsterdam OR London OR Paris OR Remote)
2. Use timeRange "month" or "any" for ATS_BOARD (Greenhouse/Lever/Ashby/Workable remove closed jobs automatically, and Google often indexes them over 2–4 weeks), and "month" or "week" for DIRECT_EMAIL / COMPANY_CAREERS.
3. Mix all 3 categories: ATS_BOARD (majority, highest quality), DIRECT_EMAIL (highest email reply rate), COMPANY_CAREERS.
4. Rotate countryCode across European hubs (de, nl, fr, gb, ch, se, ie, es).
5. NEVER include blacklisted companies or the literal words "company careers".
6. Return strictly valid JSON: { "queries": [ { "query", "category", "countryCode", "timeRange" } ] }`;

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
