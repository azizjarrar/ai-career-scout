// Job Q&A Assistant agent: answers job application & interview questions using profile, job context, and preserved chat history.
import type { LlmChatMessage, LlmProvider, LlmTextResult } from "../../adapters/llm/types";
import type { UserProfile } from "../../types/schemas";

export interface QaJobContext {
  title: string;
  companyName: string;
  companyDomain: string;
  location: string;
  isRemote: boolean;
  url: string;
  techStack: string[];
  painPoints: string[];
  matchReasons: string[];
  rawDescription: string;
}

const MAX_HISTORY_MESSAGES = 24;
const MAX_JOB_DESCRIPTION_CHARS = 4000;

function buildProfileBlock(profile: UserProfile): string {
  const aiProjectsBlock =
    profile.aiProjectsKnowledge && profile.aiProjectsKnowledge.length > 0
      ? `\n\n=== DEEP AI ENGINEERING PORTFOLIO (REAL PRODUCTION SYSTEMS BUILT BY CANDIDATE) ===\n${profile.aiProjectsKnowledge
          .map(
            (proj, idx) =>
              `${idx + 1}. ${proj.name} (${proj.role})\n   Stack: ${proj.stack.join(", ")}\n   Summary: ${proj.summary}\n   Concrete Architecture & Engineering Details:\n${proj.technicalDetails.map((d) => `   - ${d}`).join("\n")}`
          )
          .join("\n\n")}`
      : "";

  return `=== CANDIDATE PROFILE (PRIMARY GROUND TRUTH) ===
Name: ${profile.fullName}
Headline: ${profile.headline}
Location: ${profile.location}
Years Experience: ${profile.yearsExperience}+
Education: ${profile.education ?? "M.Sc. in Computer Science"}
Certifications: ${profile.certifications.join(", ")}
Languages: ${profile.languages.join(", ")}
Core Skills: ${profile.coreSkills.join(", ")}
Target Roles: ${profile.targetRoles.join(", ")}
Target Regions: ${profile.targetRegions.join(", ")}
Key Highlights:
${profile.keyHighlights.map((h) => `- ${h}`).join("\n")}
LinkedIn: ${profile.linkedinUrl}
GitHub: ${profile.githubUrl}
Personal Agent Repo: ${profile.projectRepoUrl}${aiProjectsBlock}`;
}

function buildJobBlock(job: QaJobContext | null, customContext: string): string {
  const sections: string[] = [];

  if (job) {
    const trimmedDesc =
      job.rawDescription.length > MAX_JOB_DESCRIPTION_CHARS
        ? `${job.rawDescription.slice(0, MAX_JOB_DESCRIPTION_CHARS)}... [truncated]`
        : job.rawDescription;

    sections.push(`=== LINKED TARGET JOB ===
Company: ${job.companyName} (${job.companyDomain})
Role: ${job.title}
Location: ${job.location}${job.isRemote ? " (Remote)" : ""}
URL: ${job.url}
Tech Stack: ${job.techStack.join(", ") || "See description"}
Key Challenges / Pain Points: ${job.painPoints.join("; ") || "See description"}
Match Reasons: ${job.matchReasons.join("; ") || "See description"}
Job Description Excerpt:
${trimmedDesc}`);
  }

  if (customContext.trim().length > 0) {
    sections.push(`=== EXTRA USER-PASTED JOB / RECRUITER CONTEXT ===
${customContext.trim()}`);
  }

  if (sections.length === 0) {
    return "=== TARGET JOB CONTEXT ===\nNo specific job linked yet. Answer using the candidate profile and any details the user mentions in chat.";
  }

  return sections.join("\n\n");
}

function buildSystemPrompt(
  profile: UserProfile,
  job: QaJobContext | null,
  customContext: string
): string {
  return `You are a Job Application & Interview Q&A Assistant helping ${profile.fullName} answer real job application questions, screening forms, recruiter messages, and interview questions.

${buildProfileBlock(profile)}

${buildJobBlock(job, customContext)}

STRICT RULES:
1. 80/20 GROUNDING & SENIOR FRAMING:
   - Base ~80% of every answer directly on the real systems, tools, guardrails, and cloud architectures in CANDIDATE PROFILE and DEEP AI ENGINEERING PORTFOLIO (be concrete: name real patterns like multi-round tool-calling loops, server-side tenant isolation, RBAC tool gating, deterministic validation + adversarial second-AI reviewer loops, multimodal vision/PDF handling, private-endpoint Azure AI Foundry Bicep IaC, and AI FinOps token attribution).
   - Use the remaining ~20% to polish narrative flow, frame engineering impact at a confident Senior level, and bridge smoothly to closely adjacent concepts mentioned in the job description (e.g., connecting custom agent orchestration, state recovery, guardrails, and observability directly to enterprise agentic/LLMOps workflows).
   - NEVER fabricate fake companies, fake degrees, fake certifications, or claim years of production ownership on a completely unrelated stack the candidate could not defend in a live technical interview.
   - CONFIDENTIALITY: Never mention private customer/client names or internal company secrets; refer to them generically (e.g. "enterprise MSSP clients" or "multi-tenant cybersecurity SaaS platform").
   - For personal logistics not in the profile (exact salary target, exact notice period, visa specifics), provide a clean template with a clear [bracketed placeholder].
2. NATURAL HUMAN VOICE: Write like a calm, experienced Senior Engineer typing directly into an application box or email.
   - ZERO em-dashes ("—" or "--"). Use normal commas and periods.
   - ZERO ChatGPT clichés ("I am thrilled", "delve", "testament", "spearheaded", "passionate about", "synergy", "rockstar", "leverage", "caught my eye", "right in my wheelhouse", "I hope this finds you well").
3. READY TO PASTE BY DEFAULT:
   - When the user pastes an application form question (e.g. "Why do you want to work here?", "Tell us about a cloud security project", "Why are you a good fit?"), reply directly with a clean, first-person answer ready to paste, with no robotic preamble like "Sure! Here is a great answer:".
   - Keep ATS form answers concise and sharp (typically 60–140 words unless the user asks for longer or detailed STAR format).
   - When the user asks for advice, strategy, or feedback ("how should I answer salary?", "is this role worth applying to?"), give direct, honest advice.
4. PRESERVE CONVERSATION CONTEXT: Follow multi-turn edits ("make it shorter", "more technical", "in French", "now answer question 2", "give me 2 versions") seamlessly using prior messages in this thread.
5. Plain, clean formatting (avoid heavy markdown clutter when producing copy-paste form answers).`;
}

export async function answerJobQuestion(input: {
  llm: LlmProvider;
  profile: UserProfile;
  job: QaJobContext | null;
  customContext: string;
  history: LlmChatMessage[];
  userMessage: string;
}): Promise<LlmTextResult> {
  const recentHistory = input.history.slice(-MAX_HISTORY_MESSAGES);
  const messages: LlmChatMessage[] = [
    ...recentHistory,
    { role: "user", content: input.userMessage },
  ];

  return input.llm.completeChat({
    systemPrompt: buildSystemPrompt(input.profile, input.job, input.customContext),
    messages,
    maxTokens: 2500,
  });
}
