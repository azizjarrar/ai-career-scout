// Shared Zod schemas and TypeScript domain types for config, agents, and pipelines.
import { z } from "zod";

export const aiProjectKnowledgeSchema = z.object({
  name: z.string().min(1),
  role: z.string().min(1),
  stack: z.array(z.string()).min(1),
  summary: z.string().min(1),
  technicalDetails: z.array(z.string()).min(1),
});

export type AiProjectKnowledge = z.infer<typeof aiProjectKnowledgeSchema>;

export const profileSchema = z.object({
  fullName: z.string().min(1),
  email: z.string().email(),
  linkedinUrl: z.string().url(),
  githubUrl: z.string().url(),
  projectRepoUrl: z.string().url(),
  location: z.string().min(1),
  yearsExperience: z.number().int().min(0),
  education: z.string().optional(),
  headline: z.string().min(1),
  certifications: z.array(z.string()),
  coreSkills: z.array(z.string()).min(1),
  languages: z.array(z.string()),
  targetRoles: z.array(z.string()).min(1),
  targetRegions: z.array(z.string()).min(1),
  targetSearchCountries: z.array(z.string().length(2)).min(1),
  keyHighlights: z.array(z.string()).min(1),
  aiProjectsKnowledge: z.array(aiProjectKnowledgeSchema).optional(),
  blacklistedCompanies: z.array(z.string()),
  dealbreakers: z.array(z.string()),
});

export type UserProfile = z.infer<typeof profileSchema>;

export const settingsSchema = z.object({
  cvFilePath: z.string().min(1),
  minMatchScore: z.number().int().min(0).max(100),
  maxSearchQueriesPerRun: z.number().int().min(1).max(50),
  maxSearchCallsPerDay: z.number().int().min(1).max(200),
  maxPagesToFetchPerRun: z.number().int().min(1).max(100),
  maxContactFollowUpSearches: z.number().int().min(0).max(5),
  maxDraftJobsPerRun: z.number().int().min(1).max(50),
  maxCriticRounds: z.number().int().min(1).max(5),
  criticApprovalScore: z.number().int().min(1).max(10),
  maxEmailBodyWords: z.number().int().min(40).max(300),
  maxEmailsSentPerDay: z.number().int().min(1).max(30),
  minSendDelayMinutes: z.number().int().min(1),
  maxSendDelayMinutes: z.number().int().min(2),
  sendWindowStartHour: z.number().int().min(0).max(23),
  sendWindowEndHour: z.number().int().min(1).max(24),
  companyCooldownDays: z.number().int().min(1),
  followUpAfterBusinessDays: z.number().int().min(1),
  includeAiPsForTechnical: z.boolean(),
  includeAiPsForHr: z.boolean(),
  dryRun: z.boolean(),
});

export type AppSettings = z.infer<typeof settingsSchema>;

export const jobStatusSchema = z.enum([
  "DISCOVERED",
  "EXTRACTED",
  "QUALIFIED",
  "SKIPPED",
  "MANUAL_APPLY",
  "ENRICHED",
  "PENDING_APPROVAL",
  "APPROVED",
  "SENDING",
  "SENT",
  "FOLLOW_UP_PENDING",
  "FOLLOWED_UP",
  "REPLIED",
  "DONE",
]);

export type JobStatus = z.infer<typeof jobStatusSchema>;

export const recipientTypeSchema = z.enum(["TECHNICAL", "HR"]);
export type RecipientType = z.infer<typeof recipientTypeSchema>;

export const contactSourceSchema = z.enum([
  "JOB_PAGE",
  "GOOGLE_AGENT",
  "HUNTER",
  "APOLLO",
]);
export type ContactSource = z.infer<typeof contactSourceSchema>;

export const criticVerdictSchema = z.object({
  approved: z.boolean(),
  score: z.number().int().min(1).max(10),
  issues: z.array(z.string()),
  suggestedFix: z.string(),
});
export type CriticVerdict = z.infer<typeof criticVerdictSchema>;
