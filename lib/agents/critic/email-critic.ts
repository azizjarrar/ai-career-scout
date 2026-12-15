// Agent 3 (critic-agent): Skeptical European CTO reviewing drafts for natural human flow, accuracy, and brevity.
import type { LlmProvider, LlmUsage } from "../../adapters/llm/types";
import { criticVerdictSchema, type CriticVerdict, type UserProfile } from "../../types/schemas";
import type { EmailDraft, WriterJobContext } from "../writer/email-writer";

const SYSTEM_PROMPT = `You are critic-agent: a busy, skeptical European CTO / Hiring Manager reviewing a cold job application email before it is sent.

Grade the email strictly from 1 to 10 on this 6-point rubric:
1. NATURAL SENIOR PEER-TO-PEER FLOW (NO ROBOTIC OR JUNIOR PHRASING): Fail immediately (approved=false, score<=6) if:
   - Consecutive sentences repetitively start with "I ..." ("I owned... I built... I hold..."), reading like a stiff list of CV bullets.
   - The body is crammed into 1 unbroken wall-of-text paragraph instead of 2–3 short airy paragraphs separated by blank lines.
   - It uses robotic phrasing like "The [Role] role's focus on ... matches my experience", "I hold the Microsoft Azure Administrator Associate certification", or "My CV is attached as a PDF".
   - It uses junior/student-like praise of the job posting such as "I like that it asks engineers to...", "I like that the role...", "I love that...", or "I appreciate that the role...". A Senior Engineer speaks peer-to-peer about the technical problem itself.
2. ZERO AI CLICHÉS: Fail immediately if it contains "I hope this email finds you well", "thrilled", "delve", "testament", "passionate about", "synergy", "excited to apply", or generic filler.
3. CONCISENESS: Body MUST be 70–120 words and effortless to skim in 10–15 seconds.
4. FACTUAL ACCURACY: Cross-check EVERY claimed skill, cert, or project strictly against CANDIDATE PROFILE. Fail immediately (score<=5) if anything is hallucinated.
5. SPECIFICITY: Connects 1 real technical detail from the TARGET ROLE to concrete matching production experience from the candidate's background.
6. TONE FIT: Confident, warm, peer-to-peer Senior Engineer tone (uses natural contractions like "I've", "I'm"); easy to read and reply to.

Approval rule:
- Set approved=true ONLY if score >= 9 and ALL 6 rubric checks pass cleanly.
- If approved=false, give short surgical fixes (never ask the writer to bloat the email).
- Return strictly JSON: { "approved": boolean, "score": 1-10, "issues": [...], "suggestedFix": "..." }`;

export async function critiqueApplicationEmail(input: {
  llm: LlmProvider;
  profile: UserProfile;
  job: WriterJobContext;
  draft: EmailDraft;
  roundNumber: number;
}): Promise<{ verdict: CriticVerdict; usage: LlmUsage }> {
  const wordCount = input.draft.body.trim().split(/\s+/).filter(Boolean).length;

  const userPrompt = `=== ROUND ${input.roundNumber} REVIEW ===
=== CANDIDATE PROFILE (GROUND TRUTH) ===
Headline: ${input.profile.headline}
Years Experience: ${input.profile.yearsExperience}+
Certifications: ${input.profile.certifications.join(", ")}
Core Skills: ${input.profile.coreSkills.join(", ")}
Highlights:
${input.profile.keyHighlights.map((h) => `- ${h}`).join("\n")}

=== TARGET ROLE ===
Company: ${input.job.companyName}
Role: ${input.job.jobTitle}
Recipient Type: ${input.job.recipientType}
Tech Stack: ${input.job.techStack.join(", ")}
Pain Points: ${input.job.painPoints.join("; ")}

=== DRAFT TO CRITIQUE (wordCount=${wordCount}) ===
Subject: ${input.draft.subject}
Body:
${input.draft.body}

Return strictly JSON: { "approved", "score", "issues", "suggestedFix" }.`;

  const res = await input.llm.completeJson(
    {
      systemPrompt: SYSTEM_PROMPT,
      userPrompt,
      maxTokens: 900,
    },
    criticVerdictSchema
  );

  return { verdict: res.data, usage: res.usage };
}
