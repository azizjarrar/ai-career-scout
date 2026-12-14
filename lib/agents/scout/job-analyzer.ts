// Agent 1 (Step 3): Extracts structured job fields and scores 0-100 match against profile.json.
import { z } from "zod";
import type { LlmProvider, LlmUsage } from "../../adapters/llm/types";
import type { UserProfile } from "../../types/schemas";
import { isAtsDomain, type FetchedPage } from "../../utils/fetch-page";

export const jobAnalysisSchema = z.object({
  isValidJobPosting: z.boolean(),
  companyName: z.string().default(""),
  companyDomain: z.string().default(""),
  jobTitle: z.string().default(""),
  location: z.string().default("Unknown"),
  isRemote: z.boolean().default(false),
  techStack: z.array(z.string()).max(20).default([]),
  painPoints: z.array(z.string()).max(5).default([]),
  matchScore: z.number().int().min(0).max(100),
  matchReasons: z.array(z.string()).max(5).default([]),
  dealbreakers: z.array(z.string()).max(5).default([]),
  roleCategory: z
    .enum(["AI_ENGINEER", "CLOUD_SECURITY", "AZURE_ARCHITECT", "FULLSTACK_AI", "OTHER"])
    .default("OTHER"),
});

export type JobAnalysis = z.infer<typeof jobAnalysisSchema>;

const SYSTEM_PROMPT = `You are scout-agent's strict Job Extractor & Match Scorer.
Read the fetched webpage text and evaluate it honestly against the candidate's CV profile.

Rules:
1. Set isValidJobPosting=false if the page is closed, 404, a generic homepage, a blog post, or not an actual job opening.
2. companyDomain MUST be the hiring company's real root domain (e.g. "acme.de"), NEVER an ATS domain like "greenhouse.io", "lever.co", or "ashbyhq.com". If the page is on an ATS and the real domain isn't explicit, infer the clean company domain from companyName only if obvious, or use the ATS slug + ".com".
3. Score 0–100 honestly:
   - 85–100: Strong overlap with Azure / Bicep / AI Agents / Cloud Security / Python / TypeScript + Europe/Remote compatible.
   - 75–84: Good overlap on 2+ core pillars (e.g. AI + Python/Node or Azure + Security) and Europe/Remote compatible.
   - < 75: Weak tech overlap, wrong seniority, or major mismatch.
4. Check dealbreakers strictly: US-only residency/citizenship/clearance, strict onsite outside Europe, mandatory native non-English/French language with no English option, or junior/intern role. If a clear dealbreaker exists, list it in dealbreakers and cap matchScore <= 40.
5. Extract 1–3 concrete technical painPoints or goals from the job description so writer-agent can craft a specific hook later.
6. Return strictly valid JSON matching the schema.`;

export async function analyzeAndScoreJob(input: {
  llm: LlmProvider;
  page: FetchedPage;
  profile: UserProfile;
}): Promise<{ analysis: JobAnalysis; usage: LlmUsage }> {
  const hostHint = isAtsDomain(input.page.hostDomain)
    ? `ATS hosted on ${input.page.hostDomain} (extract the real employer domain, not the ATS host)`
    : input.page.hostDomain;

  const userPrompt = `=== CANDIDATE PROFILE ===
Headline: ${input.profile.headline}
Years Experience: ${input.profile.yearsExperience}+
Education: ${input.profile.education ?? "Computer Science degree"}
Certifications: ${input.profile.certifications.join(", ")}
Core Skills: ${input.profile.coreSkills.join(", ")}
Key Highlights:
${input.profile.keyHighlights.map((h) => `- ${h}`).join("\n")}
Languages: ${input.profile.languages.join(", ")}
Target Regions: ${input.profile.targetRegions.join(", ")}
Dealbreakers: ${input.profile.dealbreakers.join("; ")}

=== JOB PAGE ===
URL: ${input.page.finalUrl}
Host Hint: ${hostHint}
Page Title: ${input.page.pageTitle}

Page Text:
${input.page.text}

Return strict JSON with keys: isValidJobPosting, companyName, companyDomain, jobTitle, location, isRemote, techStack, painPoints, matchScore, matchReasons, dealbreakers, roleCategory.`;

  const res = await input.llm.completeJson(
    {
      systemPrompt: SYSTEM_PROMPT,
      userPrompt,
      temperature: 0.1,
      maxTokens: 900,
    },
    jobAnalysisSchema
  );

  return { analysis: res.data, usage: res.usage };
}
