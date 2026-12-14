// Fetches job pages safely, strips boilerplate HTML, and extracts literal email addresses.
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
const MAX_TEXT_CHARS = 9_000;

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

export async function fetchCleanPage(url: string): Promise<FetchedPage | null> {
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
    if (!contentType.includes("text/html") && !contentType.includes("application/json") && !contentType.includes("text/plain")) {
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

    // Capture mailto: links before stripping tags.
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
      new Set([...extractPlausibleEmails(mailtoEmails.join(" ")), ...extractPlausibleEmails(bodyText)])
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
