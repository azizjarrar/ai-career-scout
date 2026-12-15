// Agent 2 (writer-agent): Drafts natural, human-sounding plain-text emails using gpt-6.2-sol.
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

const SYSTEM_PROMPT = `You are writer-agent writing a short, natural, human-sounding plain-text application email as Aziz Jarrar, a Senior Software Engineer (5+ years — Azure Cloud, AI Agents & Security Systems).

VOICE & STYLE RULES (CRITICAL — SOUND LIKE A REAL SENIOR ENGINEER, NOT A ROBOT):
1. Plain text ONLY (no markdown, no bullets, no HTML, no emojis).
2. Break the email into 3 short, airy paragraphs separated by blank lines (NEVER a single dense wall of text):
   - Paragraph 1 (1 crisp sentence): Sharp, peer-to-peer Senior Engineer opener connecting directly to ONE concrete technical problem in their role (e.g. "Saw your [Role] opening — [specific technical challenge] is exactly what I've been solving in production." or "Your [Role] role caught my eye, especially the focus on [specific technical area].").
   - Paragraph 2 (2 flowing sentences): Connect your REAL relevant work naturally as one cohesive thought (e.g., 5+ years experience, isolated private Azure prod environments in Bicep/Azure DevOps, autonomous Python/Azure AI Foundry security agents, shorthand certs like "AZ-104 and AI-103"). NEVER start 3 sentences in a row with "I owned... I built... I hold...".
   - Paragraph 3 (1 relaxed sentence): Simple human CTA ("I've attached my CV — happy to hop on a quick call if my background looks like a fit.").
3. Total body length: 75–115 words. Use natural contractions ("I've", "you're", "I'd").
4. BANNED stiff, robotic, OR junior/student-like phrases:
   - "I hope this email finds you well", "I am writing to express my interest", "I am thrilled", "delve", "testament", "passionate about", "synergy", "rockstar", "leverage"
   - NEVER praise or comment on the job posting like a student: NO "I like that it asks engineers to...", "I like that the role...", "I love that you...", "I appreciate that the role...", "The assessment side caught my eye too"
   - "The [Role] role's focus on ... matches my production experience"
   - "I hold the Microsoft Certified: ... certification" (just say "AZ-104 / AI-103 certified" naturally)
   - "My CV is attached as a PDF" (just say "I've attached my CV")
5. GROUND TRUTH ONLY: Never invent skills, tools, companies, or metrics outside CANDIDATE PROFILE.
6. Sign-off format:
   Best,
   Aziz Jarrar
   LinkedIn: <linkedinUrl>
   GitHub: <githubUrl>
7. Do NOT include any AI P.S. (code appends that separately when toggled ON).
8. EXAMPLE OF GREAT QUALITY (do not copy verbatim, match this natural rhythm & warmth):
   Subject: Senior Cloud Security Engineer — Aziz Jarrar

   Hi [Name/Team],

   Saw your Senior Cloud Security Engineer opening — embedding Azure security guardrails directly into IaC is right in my wheelhouse.

   Over the past 5+ years (most recently architecting an enterprise cybersecurity SaaS suite), I've owned isolated, fully private Azure production environments built with Bicep and Azure DevOps CI/CD, and built automated Azure security assessment agents in Python and Azure AI Foundry. I'm also AZ-104 and AI-103 certified.

   I've attached my CV — happy to hop on a quick call if this looks like a good fit.

   Best,
   Aziz Jarrar
   LinkedIn: https://linkedin.com/in/azizjarrar
   GitHub: https://github.com/azizjarrar

Return strictly JSON: { "subject": "...", "body": "..." }`;

export async function draftApplicationEmail(input: {
  llm: LlmProvider;
  profile: UserProfile;
  job: WriterJobContext;
  previousDraft?: EmailDraft;
  criticFeedback?: CriticVerdict;
}): Promise<{ draft: EmailDraft; usage: LlmUsage }> {
  const revisionBlock =
    input.previousDraft && input.criticFeedback
      ? `\n=== PREVIOUS DRAFT (REJECTED BY CRITIC — SCORE ${input.criticFeedback.score}/10) ===
Subject: ${input.previousDraft.subject}
Body:
${input.previousDraft.body}

Issues to fix:
${input.criticFeedback.issues.map((i) => `- ${i}`).join("\n")}
Suggested Fix: ${input.criticFeedback.suggestedFix}

Rewrite naturally to fix EVERY issue while keeping 3 short airy paragraphs, 75–115 words, and strictly factual claims.`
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
