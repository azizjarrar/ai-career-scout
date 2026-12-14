// Repository for drafted/sent outreach emails, review rounds, and daily send counts.
import { db } from "../client";

export async function saveOutreachDraft(input: {
  jobId: number;
  contactId: number;
  subject: string;
  body: string;
  includedAiPs: boolean;
  cvFilePath: string;
  status: string;
}) {
  return db.outreachEmail.upsert({
    where: { jobId: input.jobId },
    create: input,
    update: {
      contactId: input.contactId,
      subject: input.subject,
      body: input.body,
      includedAiPs: input.includedAiPs,
      cvFilePath: input.cvFilePath,
      status: input.status,
    },
  });
}

export async function saveReviewRound(input: {
  outreachEmailId: number;
  roundNumber: number;
  writerSubject: string;
  writerDraft: string;
  criticScore: number;
  criticApproved: boolean;
  criticFeedback: string[];
}) {
  return db.agentReviewRound.upsert({
    where: {
      outreachEmailId_roundNumber: {
        outreachEmailId: input.outreachEmailId,
        roundNumber: input.roundNumber,
      },
    },
    create: {
      outreachEmailId: input.outreachEmailId,
      roundNumber: input.roundNumber,
      writerSubject: input.writerSubject,
      writerDraft: input.writerDraft,
      criticScore: input.criticScore,
      criticApproved: input.criticApproved,
      criticFeedbackJson: JSON.stringify(input.criticFeedback),
    },
    update: {
      writerSubject: input.writerSubject,
      writerDraft: input.writerDraft,
      criticScore: input.criticScore,
      criticApproved: input.criticApproved,
      criticFeedbackJson: JSON.stringify(input.criticFeedback),
    },
  });
}

export async function countEmailsSentToday(): Promise<number> {
  const startOfDay = new Date();
  startOfDay.setHours(0, 0, 0, 0);
  return db.outreachEmail.count({
    where: {
      sentAt: { gte: startOfDay },
      status: { in: ["SENT", "FOLLOW_UP_PENDING", "FOLLOWED_UP", "REPLIED"] },
    },
  });
}
