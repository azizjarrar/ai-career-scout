// Agent 2 (writer-agent): Drafts concise, hyper-specific plain-text application emails using gpt-6.2-sol.
import { z } from "zod";
import type { LlmProvider, LlmUsage } from "../../adapters/llm/types";
import type { CriticVerdict, RecipientType, UserProfile } from "../../types/schemas";

export const emailDraftSchema = z.object({
  subject: z.string().min(5).max(110),
  body: z.string().min(40).max(1600),
});

export type EmailDraft = z.infer<typeof emailDraftSchema>;

export interface WriterJobContext {
  companyName: string;
  companyDomain: string;
  jobTitle: string;
  location: string;
  techStack: string[];
  painPoints: string[];
  matchReasons: string[];
  contactName?: string | null;
  contactRole?: string | null;
  recipientType: RecipientType;
}

const SYSTEM_PROMPT = `You are writer-agent drafting a short, authentic plain-text job application email for a Senior Software Engineer (Azure Cloud, AI Agents & Security Systems).

STRICT RULES:
1. Plain text ONLY (no markdown bold/bullets, no HTML, no emojis).
2. Body MUST be <= 115 words (4–5 crisp sentences). Busy engineers and hiring managers skim.
3. NEVER use robotic AI clichés: "I hope this email finds you well", "I am thrilled", "I am writing to express my interest", "delve", "testament", "passionate about", "synergy", "rockstar", "leverage".
4. ONLY claim skills, certifications, and projects explicitly present in CANDIDATE PROFILE. Zero fabrication.
5. Structure:
   - Greeting ("Hi [FirstName]," if contactName is known, else "Hi [CompanyName] team,")
   - Sentence 1: Direct hook referencing ONE specific technical detail or pain point from their role.
   - Sentences 2–3: Concrete matching proof from the candidate's real background (e.g., isolated private Azure production environments in Bicep, Python/Azure AI Foundry autonomous security agents, AI-103/AZ-104).
   - Sentence 4: Simple, low-pressure CTA mentioning the attached CV PDF and availability for a quick chat.
   - Clean sign-off ("Best,\nAziz Jarrar" + LinkedIn URL).
6. Do NOT include any P.S. about the AI agent — that P.S. is appended deterministically by code when enabled.
7. Tone: Peer-to-peer & technical for TECHNICAL recipients; clear, structured & easy to forward for HR recipients.
8. Return strictly JSON: { "subject": "...", "body": "..." }`;

export async function draftApplicationEmail(input: {
  llm: LlmProvider;
  profile: UserProfile;
  job: WriterJobContext;
  previousDraft?: EmailDraft;
  criticFeedback?: CriticVerdict;
}): Promise<{ draft: EmailDraft; usage: LlmUsage }> {
  const revisionBlock =
    input.previousDraft && input.criticFeedback
      ? `\n=== PREVIOUS DRAFT (REJECTED BY CTO CRITIC — SCORE ${input.criticFeedback.score}/10) ===
Subject: ${input.previousDraft.subject}
Body:
${input.previousDraft.body}

Issues to fix:
${input.criticFeedback.issues.map((i) => `- ${i}`).join("\n")}
Suggested Fix: ${input.criticFeedback.suggestedFix}

Rewrite the email to fix EVERY issue while staying <= 115 words and strictly factual.`
      : "";

  const userPrompt = `=== CANDIDATE PROFILE (GROUND TRUTH — DO NOT INVENT ANYTHING OUTSIDE THIS) ===
Name: ${input.profile.fullName}
Headline: ${input.profile.headline}
Years Experience: ${input.profile.yearsExperience}+
Education: ${input.profile.education ?? "M.Sc. in Computer Science"}
Certifications: ${input.profile.certifications.join(", ")}
Core Skills: ${input.profile.coreSkills.join(", ")}
Highlights:
${input.profile.keyHighlights.map((h) => `- ${h}`).join("\n")}
LinkedIn: ${input.profile.linkedinUrl}
GitHub: ${input.profile.githubUrl}

=== TARGET OPPORTUNITY ===
Company: ${input.job.companyName} (${input.job.companyDomain})
Role: ${input.job.jobTitle}
Location: ${input.job.location}
Recipient Type: ${input.job.recipientType}
Recipient Name: ${input.job.contactName ?? "Unknown"}
Recipient Title: ${input.job.contactRole ?? "Hiring Team"}
Their Tech Stack: ${input.job.techStack.join(", ") || "See match reasons"}
Their Key Challenges / Pain Points: ${input.job.painPoints.join("; ") || "Not explicitly stated"}
Why Candidate Matches: ${input.job.matchReasons.join("; ")}${revisionBlock}

Return strictly JSON: { "subject", "body" }.`;

  const res = await input.llm.completeJson(
    {
      systemPrompt: SYSTEM_PROMPT,
      userPrompt,
      maxTokens: 1200,
    },
    emailDraftSchema
  );

  return { draft: res.data, usage: res.usage };
}

export function buildAiTransparencyPs(profile: UserProfile): string {
  return `P.S. Full transparency — my personal AI agent discovered this role, scored the fit against my Azure/AI Security background, and drafted this note; I personally reviewed and approved it before sending. Architecture & guardrails here if you're curious: ${profile.projectRepoUrl}`;
}

export function composeFinalEmailBody(
  baseBody: string,
  includeAiPs: boolean,
  profile: UserProfile
): string {
  const clean = baseBody.trim();
  if (!includeAiPs) return clean;
  if (clean.includes(profile.projectRepoUrl)) return clean;
  return `${clean}\n\n${buildAiTransparencyPs(profile)}`;
}
