// Agent 3 (critic-agent): Skeptical European CTO reviewing drafts on a strict rubric using gpt-6.2-sol.
import type { LlmProvider, LlmUsage } from "../../adapters/llm/types";
import { criticVerdictSchema, type CriticVerdict, type UserProfile } from "../../types/schemas";
import type { EmailDraft, WriterJobContext } from "../writer/email-writer";

const SYSTEM_PROMPT = `You are critic-agent: a busy, skeptical European CTO / Hiring Manager reviewing a cold job application email before it is sent.

Grade the email strictly from 1 to 10 on this 5-point rubric:
1. ZERO AI CLICHÉS: Fail immediately (approved=false, score<=6) if it contains fluff like "I hope this email finds you well", "thrilled", "delve", "testament", "passionate about", "synergy", "excited to apply", or generic filler.
2. CONCISENESS: Body MUST be <= 120 words and easy to scan in 15 seconds. Fail if bloated or repetitive.
3. FACTUAL ACCURACY: Cross-check EVERY claimed skill, tool, cert, or project strictly against CANDIDATE PROFILE. Fail immediately (score<=5) if ANY skill or achievement is hallucinated or exaggerated.
4. SPECIFICITY: Does it connect at least 1 real detail from the TARGET ROLE to 1 concrete project/skill from the candidate's background? Generic emails fail.
5. TONE FIT: Peer-to-peer, sharp, and low-ego for TECHNICAL recipients; crisp and easy to forward for HR. No begging, no arrogance.

Approval rule:
- Set approved=true ONLY if score >= 9 and ALL 5 rubric checks pass cleanly.
- If approved=false, list concrete, short issues and a surgical suggestedFix (do not tell the writer to make it longer!).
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
