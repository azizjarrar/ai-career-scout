// Repository for discovered jobs, URL deduplication, and pipeline status transitions.
import type { JobStatus } from "../../types/schemas";
import { db } from "../client";

export async function jobUrlExists(url: string): Promise<boolean> {
  const row = await db.job.findUnique({
    where: { url },
    select: { id: true },
  });
  return row !== null;
}

export async function createDiscoveredJob(input: {
  url: string;
  companyId: number;
  searchQueryId?: number;
  title: string;
  location: string;
  isRemote: boolean;
  rawDescription: string;
  techStack: string[];
  painPoints: string[];
  matchScore: number;
  matchReasons: string[];
  dealbreakers: string[];
  roleCategory: string;
  status: JobStatus;
}) {
  return db.job.create({
    data: {
      url: input.url,
      companyId: input.companyId,
      searchQueryId: input.searchQueryId,
      title: input.title,
      location: input.location,
      isRemote: input.isRemote,
      rawDescription: input.rawDescription,
      techStackJson: JSON.stringify(input.techStack),
      painPointsJson: JSON.stringify(input.painPoints),
      matchScore: input.matchScore,
      matchReasonsJson: JSON.stringify(input.matchReasons),
      dealbreakersJson: JSON.stringify(input.dealbreakers),
      roleCategory: input.roleCategory,
      status: input.status,
    },
  });
}

export async function updateJobStatus(jobId: number, status: JobStatus) {
  return db.job.update({
    where: { id: jobId },
    data: { status },
  });
}

export async function listJobsByStatus(status: JobStatus, limit = 25) {
  return db.job.findMany({
    where: { status },
    include: { company: true, contacts: true, outreachEmail: true },
    orderBy: [{ matchScore: "desc" }, { createdAt: "desc" }],
    take: limit,
  });
}
