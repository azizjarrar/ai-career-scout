// Fetches job pages via direct ATS JSON APIs (Greenhouse, Ashby, Lever, Workable) or clean HTML parsing.
import * as cheerio from "cheerio";
import { extractPlausibleEmails } from "../guardrails/verify-mx";

export interface FetchedPage {
  url: string;
  finalUrl: string;
  pageTitle: string;
  text: string;
  emailsFound: string[];
  hostDomain: string;
}

const MAX_HTML_BYTES = 1_500_000;
const MAX_TEXT_CHARS = 9_500;

const ATS_HOST_PATTERNS = [
  "greenhouse.io",
  "lever.co",
  "ashbyhq.com",
  "workable.com",
  "smartrecruiters.com",
  "bamboohr.com",
  "recruitee.com",
  "personio.de",
  "personio.com",
  "teamtailor.com",
  "welcometothejungle.com",
];

export function isAtsDomain(domain: string): boolean {
  const lower = domain.toLowerCase();
  return ATS_HOST_PATTERNS.some((ats) => lower === ats || lower.endsWith(`.${ats}`));
}

function cleanWhitespace(text: string): string {
  return text.replace(/\r/g, "").replace(/[ \t]+/g, " ").replace(/\n{3,}/g, "\n\n").trim();
}

function htmlToPlainText(html: string): string {
  const $ = cheerio.load(html);
  $("script, style, noscript, svg").remove();
  return cleanWhitespace($.text());
}

async function fetchJsonSafe<T>(url: string): Promise<T | null> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 12_000);
  try {
    const res = await fetch(url, {
      headers: { Accept: "application/json", "User-Agent": "CareerScoutBot/1.0" },
      signal: controller.signal,
    });
    if (!res.ok) return null;
    return (await res.json()) as T;
  } catch {
    return null;
  } finally {
    clearTimeout(timeout);
  }
}

async function tryFetchGreenhouseApi(parsed: URL, originalUrl: string): Promise<FetchedPage | null> {
  const match = parsed.pathname.match(/^\/([^/]+)\/jobs\/(\d+)/);
  if (!match?.[1] || !match[2]) return null;
  const [, org, jobId] = match;

  const data = await fetchJsonSafe<{
    title?: string;
    location?: { name?: string };
    content?: string;
    absolute_url?: string;
  }>(`https://boards-api.greenhouse.io/v1/boards/${encodeURIComponent(org)}/jobs/${encodeURIComponent(jobId)}`);
  if (!data?.title || !data.content) return null;

  // Greenhouse encodes HTML entities in content; decode twice cleanly via cheerio.
  const decodedHtml = cheerio.load(data.content).text();
  const plainDesc = htmlToPlainText(decodedHtml);
  const text = cleanWhitespace(
    `Company Slug: ${org}\nJob Title: ${data.title}\nLocation: ${data.location?.name ?? "Unknown"}\n\n${plainDesc}`
  ).slice(0, MAX_TEXT_CHARS);

  return {
    url: originalUrl,
    finalUrl: data.absolute_url ?? originalUrl,
    pageTitle: `${data.title} — ${org}`,
    text,
    emailsFound: extractPlausibleEmails(text),
    hostDomain: parsed.hostname.toLowerCase(),
  };
}

async function tryFetchAshbyApi(parsed: URL, originalUrl: string): Promise<FetchedPage | null> {
  const match = parsed.pathname.match(/^\/([^/]+)\/([a-f0-9-]{8,})/i);
  if (!match?.[1] || !match[2]) return null;
  const [, org, jobId] = match;

  const board = await fetchJsonSafe<{
    jobs?: Array<{
      id?: string;
      title?: string;
      location?: string;
      isRemote?: boolean;
      employmentType?: string;
      descriptionPlain?: string;
      descriptionHtml?: string;
      jobUrl?: string;
    }>;
  }>(`https://api.ashbyhq.com/posting-api/job-board/${encodeURIComponent(org)}`);

  const job = board?.jobs?.find((j) => j.id === jobId);
  if (!job?.title) return null;

  const desc = job.descriptionPlain ?? (job.descriptionHtml ? htmlToPlainText(job.descriptionHtml) : "");
  if (desc.length < 100) return null;

  const text = cleanWhitespace(
    `Company Slug: ${org}\nJob Title: ${job.title}\nLocation: ${job.location ?? "Unknown"} (isRemote=${Boolean(job.isRemote)})\n\n${desc}`
  ).slice(0, MAX_TEXT_CHARS);

  return {
    url: originalUrl,
    finalUrl: job.jobUrl ?? originalUrl,
    pageTitle: `${job.title} — ${org}`,
    text,
    emailsFound: extractPlausibleEmails(text),
    hostDomain: parsed.hostname.toLowerCase(),
  };
}

async function tryFetchLeverApi(parsed: URL, originalUrl: string): Promise<FetchedPage | null> {
  const match = parsed.pathname.match(/^\/([^/]+)\/([a-f0-9-]{8,})/i);
  if (!match?.[1] || !match[2]) return null;
  const [, org, jobId] = match;

  const apiHost = parsed.hostname.includes(".eu.") ? "api.eu.lever.co" : "api.lever.co";
  const data = await fetchJsonSafe<{
    text?: string;
    categories?: { location?: string; team?: string };
    workplaceType?: string;
    descriptionPlain?: string;
    lists?: Array<{ text?: string; content?: string }>;
    additionalPlain?: string;
    hostedUrl?: string;
  }>(`https://${apiHost}/v0/postings/${encodeURIComponent(org)}/${encodeURIComponent(jobId)}`);
  if (!data?.text) return null;

  const sections = (data.lists ?? [])
    .map((l) => `${l.text ?? ""}\n${l.content ? htmlToPlainText(l.content) : ""}`)
    .join("\n\n");

  const fullText = cleanWhitespace(
    `Company Slug: ${org}\nJob Title: ${data.text}\nLocation: ${data.categories?.location ?? "Unknown"} (${data.workplaceType ?? ""})\n\n${data.descriptionPlain ?? ""}\n\n${sections}\n\n${data.additionalPlain ?? ""}`
  ).slice(0, MAX_TEXT_CHARS);

  if (fullText.length < 120) return null;

  return {
    url: originalUrl,
    finalUrl: data.hostedUrl ?? originalUrl,
    pageTitle: `${data.text} — ${org}`,
    text: fullText,
    emailsFound: extractPlausibleEmails(fullText),
    hostDomain: parsed.hostname.toLowerCase(),
  };
}

async function tryFetchWorkableApi(parsed: URL, originalUrl: string): Promise<FetchedPage | null> {
  const match = parsed.pathname.match(/^\/([^/]+)\/j\/([A-Za-z0-9]+)/);
  if (!match?.[1] || !match[2]) return null;
  const [, org, shortcode] = match;

  const data = await fetchJsonSafe<{
    title?: string;
    description?: string;
    requirements?: string;
    benefits?: string;
    location?: { country?: string; city?: string };
    remote?: boolean;
  }>(
    `https://apply.workable.com/api/v2/accounts/${encodeURIComponent(org)}/jobs/${encodeURIComponent(shortcode)}`
  );
  if (!data?.title) return null;

  const loc = [data.location?.city, data.location?.country].filter(Boolean).join(", ") || "Unknown";
  const body = [data.description, data.requirements, data.benefits]
    .filter((s): s is string => Boolean(s))
    .map(htmlToPlainText)
    .join("\n\n");

  const text = cleanWhitespace(
    `Company Slug: ${org}\nJob Title: ${data.title}\nLocation: ${loc} (remote=${Boolean(data.remote)})\n\n${body}`
  ).slice(0, MAX_TEXT_CHARS);

  if (text.length < 120) return null;

  return {
    url: originalUrl,
    finalUrl: originalUrl,
    pageTitle: `${data.title} — ${org}`,
    text,
    emailsFound: extractPlausibleEmails(text),
    hostDomain: parsed.hostname.toLowerCase(),
  };
}

async function tryFetchKnownAtsApi(url: string): Promise<FetchedPage | null> {
  try {
    const parsed = new URL(url);
    const host = parsed.hostname.toLowerCase();
    if (host.endsWith("greenhouse.io")) return await tryFetchGreenhouseApi(parsed, url);
    if (host === "jobs.ashbyhq.com") return await tryFetchAshbyApi(parsed, url);
    if (host.endsWith("lever.co")) return await tryFetchLeverApi(parsed, url);
    if (host === "apply.workable.com") return await tryFetchWorkableApi(parsed, url);
    return null;
  } catch {
    return null;
  }
}

export async function fetchCleanPage(url: string): Promise<FetchedPage | null> {
  // Fast path: direct structured JSON API for known SPA ATS boards.
  const atsResult = await tryFetchKnownAtsApi(url);
  if (atsResult) return atsResult;

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 14_000);

  try {
    const response = await fetch(url, {
      redirect: "follow",
      headers: {
        "User-Agent":
          "Mozilla/5.0 (compatible; CareerScoutBot/1.0; +https://github.com/azizjarrar/ai-career-scout)",
        Accept: "text/html,application/xhtml+xml,application/json;q=0.9,*/*;q=0.5",
        "Accept-Language": "en-US,en;q=0.9,fr;q=0.6",
      },
      signal: controller.signal,
    });

    if (!response.ok) return null;

    const contentType = response.headers.get("content-type") ?? "";
    if (
      !contentType.includes("text/html") &&
      !contentType.includes("application/json") &&
      !contentType.includes("text/plain")
    ) {
      return null;
    }

    const rawBody = (await response.text()).slice(0, MAX_HTML_BYTES);
    const finalUrl = response.url || url;
    const hostDomain = new URL(finalUrl).hostname.replace(/^www\./i, "").toLowerCase();

    if (contentType.includes("application/json")) {
      const text = cleanWhitespace(rawBody).slice(0, MAX_TEXT_CHARS);
      return {
        url,
        finalUrl,
        pageTitle: "",
        text,
        emailsFound: extractPlausibleEmails(rawBody),
        hostDomain,
      };
    }

    const $ = cheerio.load(rawBody);
    const pageTitle = cleanWhitespace($("title").first().text());

    const mailtoEmails: string[] = [];
    $('a[href^="mailto:"]').each((_idx, el) => {
      const href = $(el).attr("href") ?? "";
      const addr = href.replace(/^mailto:/i, "").split("?")[0]?.trim();
      if (addr) mailtoEmails.push(addr);
    });

    $("script, style, noscript, svg, iframe, footer, header, nav").remove();
    const bodyText = cleanWhitespace($("main").text() || $("article").text() || $("body").text());
    const text = bodyText.slice(0, MAX_TEXT_CHARS);

    const emailsFound = Array.from(
      new Set([
        ...extractPlausibleEmails(mailtoEmails.join(" ")),
        ...extractPlausibleEmails(bodyText),
      ])
    );

    if (text.length < 150) return null;

    return {
      url,
      finalUrl,
      pageTitle,
      text,
      emailsFound,
      hostDomain,
    };
  } catch {
    return null;
  } finally {
    clearTimeout(timeout);
  }
}
