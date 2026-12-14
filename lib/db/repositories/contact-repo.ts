// Repository for verified hiring contacts discovered per job.
import type { ContactSource, RecipientType } from "../../types/schemas";
import { db } from "../client";

export async function saveContact(input: {
  companyId: number;
  jobId: number;
  name?: string;
  roleTitle?: string;
  email: string;
  recipientType: RecipientType;
  source: ContactSource;
  mxVerified: boolean;
}) {
  const email = input.email.trim().toLowerCase();
  return db.contact.upsert({
    where: {
      jobId_email: { jobId: input.jobId, email },
    },
    create: {
      companyId: input.companyId,
      jobId: input.jobId,
      name: input.name,
      roleTitle: input.roleTitle,
      email,
      recipientType: input.recipientType,
      source: input.source,
      mxVerified: input.mxVerified,
    },
    update: {
      name: input.name,
      roleTitle: input.roleTitle,
      recipientType: input.recipientType,
      mxVerified: input.mxVerified,
    },
  });
}

export async function getBestVerifiedContact(jobId: number) {
  return db.contact.findFirst({
    where: { jobId, mxVerified: true },
    orderBy: [{ recipientType: "desc" }, { createdAt: "asc" }],
  });
}
