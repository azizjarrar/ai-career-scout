// Agent 3 (critic-agent): Skeptical European CTO grading drafts strictly for zero AI tells and plain human tone.
import type { LlmProvider, LlmUsage } from "../../adapters/llm/types";
import { criticVerdictSchema, type CriticVerdict, type UserProfile } from "../../types/schemas";
import type { EmailDraft, WriterJobContext } from "../writer/email-writer";

const SYSTEM_PROMPT = `You are critic-agent: a skeptical European CTO who hates AI-generated cold emails and can spot ChatGPT phrasing in 2 seconds.

Grade the email strictly from 1 to 10 on this 6-point rubric:
1. ZERO AI TELLS (MOST IMPORTANT): Fail immediately (approved=false, score<=6) if the body contains ANY of:
   - Any em-dash ("—" or "--")
   - Dramatic mid-sentence colons ("...caught my eye: I've...")
   - Copywriter/LLM slogans ("caught my eye", "right in my wheelhouse", "make ... the default", "turning ... into", "hop on a quick call", "delve", "testament", "passionate about", "thrilled", "I hope this email finds you well")
   - Junior praise of the JD ("I like that it asks...", "I appreciate that the role...")
   - Stiff robotic "I owned... I built... I hold..." repetition
   - Choppy, non-spontaneous openers like "I'm applying for X. I use Y to enforce Z." or awkward connectors like "For the assessment side of the role,"
2. SPONTANEOUS HUMAN GMAIL VOICE: Paragraph 1 must flow naturally in ONE smooth conversational sentence explaining why the candidate is reaching out, using everyday spoken verbs (not stiff resume bullets glued together).
3. STRUCTURE & BREVITY: 3 short airy paragraphs separated by blank lines, 65–110 words total (easy to read in 10 seconds).
4. FACTUAL ACCURACY: Every skill, cert, or project MUST exist verbatim in CANDIDATE PROFILE. Fail immediately (score<=5) if anything is invented.
5. SPECIFIC RELEVANCE: Connects their actual role/stack to concrete matching work from the candidate's profile.
6. CLEAN SIGN-OFF: Simple sign-off with LinkedIn & GitHub, no begging, no arrogance.

Approval rule:
- Set approved=true ONLY if score >= 9 and ALL 6 checks pass cleanly (especially ZERO AI tells).
- If approved=false, give short, concrete fixes telling writer-agent to simplify into plain human English.
- Return strictly JSON: { "approved": boolean, "score": 1-10, "issues": [...], "suggestedFix": "..." }`;

export async function critiqueApplicationEmail(input: {
  llm: LlmProvider;
  profile: UserProfile;
  job: WriterJobContext;
  draft: EmailDraft;
  roundNumber: number;
}): Promise<{ verdict: CriticVerdict; usage: LlmUsage }> {
  const wordCount = input.draft.body.trim().split(/\s+/).filter(Boolean).length;
  const hasEmDash = input.draft.body.includes("—") || input.draft.body.includes("--");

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

=== DRAFT TO CRITIQUE (wordCount=${wordCount}, hasEmDash=${hasEmDash}) ===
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
