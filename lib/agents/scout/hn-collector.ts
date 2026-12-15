// Free Hacker News "Who is hiring?" collector using the official HN Algolia API (0 Serper credits).
import * as cheerio from "cheerio";
import { extractPlausibleEmails } from "../../guardrails/verify-mx";
import type { FetchedPage } from "../../utils/fetch-page";
import { createLogger } from "../../utils/logger";

const log = createLogger("hn-collector");

const REGION_REGEX =
  /\b(europe|european|eu|uk|united kingdom|london|berlin|munich|amsterdam|paris|zurich|stockholm|dublin|madrid|barcelona|lisbon|warsaw|emea|cet|cest|remote|worldwide|visa|relocation)\b/i;

const TECH_REGEX =
  /\b(azure|ai|llm|agent|agentic|rag|openai|python|typescript|node\.?js|next\.?js|security|devsecops|cloud|bicep|terraform|iam|cybersecurity)\b/i;

const US_ONLY_REGEX = /\b(us[- ]only|usa only|u\.s\. only|must reside in the us|us citizens? only)\b/i;

interface AlgoliaStoryHit {
  objectID?: string;
  title?: string;
}

interface AlgoliaCommentHit {
  objectID?: string;
  author?: string;
  comment_text?: string;
  parent_id?: number;
  story_id?: number;
}

function stripHtmlComment(html: string): string {
  const $ = cheerio.load(html);
  $("p").each((_i, el) => {
    $(el).append("\n");
  });
  return $.text().replace(/\r/g, "").replace(/[ \t]+/g, " ").replace(/\n{3,}/g, "\n\n").trim();
}

async function fetchLatestHiringStoryIds(maxStories: number): Promise<string[]> {
  const url =
    'https://hn.algolia.com/api/v1/search_by_date?query="Ask HN: Who is hiring"&tags=story&hitsPerPage=6';
  const res = await fetch(url);
  if (!res.ok) return [];
  const data = (await res.json()) as { hits?: AlgoliaStoryHit[] };
  return (data.hits ?? [])
    .filter((h) => h.objectID && h.title && /who is hiring/i.test(h.title))
    .slice(0, maxStories)
    .map((h) => h.objectID!);
}

export async function collectHnDirectEmailJobs(input: {
  maxJobs: number;
  blacklistedCompanies: string[];
}): Promise<FetchedPage[]> {
  const blacklistLower = input.blacklistedCompanies
    .map((b) => b.trim().toLowerCase())
    .filter(Boolean);

  try {
    const storyIds = await fetchLatestHiringStoryIds(2);
    if (storyIds.length === 0) return [];

    const results: FetchedPage[] = [];

    for (const storyId of storyIds) {
      if (results.length >= input.maxJobs) break;

      const url = `https://hn.algolia.com/api/v1/search_by_date?tags=comment,story_${encodeURIComponent(storyId)}&hitsPerPage=150`;
      const res = await fetch(url);
      if (!res.ok) continue;

      const data = (await res.json()) as { hits?: AlgoliaCommentHit[] };
      const topLevelComments = (data.hits ?? []).filter(
        (c) => c.objectID && c.comment_text && String(c.parent_id) === String(storyId)
      );

      for (const comment of topLevelComments) {
        if (results.length >= input.maxJobs) break;

        const text = stripHtmlComment(comment.comment_text ?? "");
        if (text.length < 150) continue;

        const emailsFound = extractPlausibleEmails(text);
        if (emailsFound.length === 0) continue;
        if (US_ONLY_REGEX.test(text)) continue;
        if (!REGION_REGEX.test(text)) continue;
        if (!TECH_REGEX.test(text)) continue;

        const lower = text.toLowerCase();
        if (blacklistLower.some((b) => lower.includes(b))) continue;

        const firstLine = text.split("\n")[0]?.slice(0, 120) ?? "HN Hiring Post";
        const itemUrl = `https://news.ycombinator.com/item?id=${comment.objectID}`;

        results.push({
          url: itemUrl,
          finalUrl: itemUrl,
          pageTitle: `HN Who is Hiring: ${firstLine}`,
          text: `Source: Hacker News Who is Hiring (Direct CTO/Founder/Team Email)\nAuthor: ${comment.author ?? "unknown"}\n\n${text}`.slice(
            0,
            6000
          ),
          emailsFound,
          hostDomain: "news.ycombinator.com",
        });
      }
    }

    log.info("Collected direct-email European HN hiring posts", { count: results.length });
    return results;
  } catch (err) {
    log.warn("HN collector failed gracefully", {
      error: err instanceof Error ? err.message : String(err),
    });
    return [];
  }
}
