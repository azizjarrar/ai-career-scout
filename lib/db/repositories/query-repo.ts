// Repository for AI-generated Google Search queries and historical performance metrics.
import { db } from "../client";

export async function upsertSearchQuery(input: {
  query: string;
  category: string;
  countryCode?: string;
}) {
  const query = input.query.trim();
  return db.searchQuery.upsert({
    where: { query },
    create: {
      query,
      category: input.category,
      countryCode: input.countryCode,
    },
    update: {
      category: input.category,
      countryCode: input.countryCode,
      isActive: true,
    },
  });
}

export async function recordQueryRunMetrics(
  queryId: number,
  qualifiedAdded: number,
  scores: number[]
) {
  const current = await db.searchQuery.findUnique({ where: { id: queryId } });
  if (!current) return null;

  const avgNew =
    scores.length > 0 ? scores.reduce((acc, n) => acc + n, 0) / scores.length : current.avgMatchScore;
  const blendedAvg =
    current.timesRun === 0 ? avgNew : (current.avgMatchScore * current.timesRun + avgNew) / (current.timesRun + 1);

  return db.searchQuery.update({
    where: { id: queryId },
    data: {
      timesRun: { increment: 1 },
      qualifiedFound: { increment: qualifiedAdded },
      avgMatchScore: Number(blendedAvg.toFixed(2)),
      lastRunAt: new Date(),
    },
  });
}

export async function listTopSearchQueries(limit = 20) {
  return db.searchQuery.findMany({
    where: { isActive: true },
    orderBy: [{ qualifiedFound: "desc" }, { avgMatchScore: "desc" }],
    take: limit,
  });
}
