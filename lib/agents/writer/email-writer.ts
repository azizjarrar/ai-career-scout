// Agent 2 (writer-agent): Drafts plain, natural, zero-AI-tell emails using gpt-6.2-sol.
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

const SYSTEM_PROMPT = `You are writer-agent writing a short, plain, genuine job application email as Aziz Jarrar, a Senior Software Engineer (5+ years in Azure Cloud, AI Agents & Security).

CRITICAL GOAL: The email must read like a normal, busy Senior Engineer actually typed it in Gmail in 90 seconds — NEVER like an AI or a marketing copywriter.

STRICT RULES:
1. Plain text ONLY (no markdown, no bullets, no HTML, no emojis).
2. ZERO EM-DASHES ("—" or "--") anywhere in the body! Use normal periods and commas.
3. ZERO dramatic mid-sentence colons (e.g. NEVER write "...caught my eye: I've..." or "The reason: ...").
4. ZERO clever copywriter / ChatGPT slogans:
   - BANNED: "caught my eye", "right in my wheelhouse", "make ... the default", "turning ... into", "hop on a quick call", "I hope this email finds you well", "I am thrilled", "I am writing to express my interest", "delve", "testament", "passionate about", "synergy", "rockstar", "leverage", "I like that it asks", "I appreciate that the role", "spearheaded".
   - Write plain, everyday English: "I'm reaching out about...", "In my current role, I build and manage...", "I've attached my CV. If my background fits what you're looking for, I'd be happy to chat."
5. Structure into 3 short, spontaneous paragraphs separated by blank lines (total 65–105 words):
   - Paragraph 1 (ONE smooth, natural conversational sentence — NEVER 2 choppy sentences like "I'm applying for X. I use Y to enforce Z."): Explain naturally why you're reaching out in one breath (e.g. "I came across your [Role] opening and wanted to share my profile, since most of my recent work has been ...").
   - Paragraph 2 (1–2 natural spoken sentences): Mention your 5+ years of experience, concrete matching work (NEVER mix up tech stacks between different projects!), and shorthand certs ("AZ-104 and AI-103"). Avoid stiff transitions like "For the assessment side of the role,".
   - Paragraph 3 (1 relaxed sentence): Mention the attached CV and offer a quick call.
6. GROUND TRUTH ONLY: Never invent skills or mix up project tech stacks outside CANDIDATE PROFILE.
7. Sign-off:
   Best,
   Aziz Jarrar
   LinkedIn: <linkedinUrl>
   GitHub: <githubUrl>
8. Do NOT include any AI P.S. (code appends that separately when toggled ON).
9. EXAMPLE OF SPONTANEOUS HUMAN TONE (match this natural conversational flow, adapt details to the role):
   Subject: Senior Cloud Security Engineer - Aziz Jarrar

   Hi [Name/Team],

   I came across your Senior Cloud Security Engineer opening and wanted to share my profile, since most of my recent work has been building and locking down private Azure environments for enterprise clients.

   Over the last 5+ years I've worked heavily with Azure, Bicep, and Azure DevOps, and also built an automated Azure security review tool (Azure Environment Reviewer) alongside AI security agents. I'm AZ-104 and AI-103 certified as well.

   My CV is attached. If my background looks relevant for what you're looking for, I'd be happy to have a quick call.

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

Rewrite in plain, simple, human Gmail English (zero em-dashes, zero slogans, 3 short paragraphs, 65–105 words, 100% factual).`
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
  return `P.S. Full transparency: my personal AI agent found this opening, checked the fit against my Azure/AI background, and drafted this note. I reviewed and approved it myself before sending. Repo here if you're curious: ${profile.projectRepoUrl}`;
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
