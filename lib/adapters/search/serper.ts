// Serper.dev Google Search adapter with country/date filters and automatic /resolve handling.
import { getEnv } from "../../config/env";
import type { SearchHit, SearchProvider, SearchRequest, SearchTimeRange } from "./types";

interface SerperOrganicItem {
  title?: string;
  link?: string;
  snippet?: string;
  date?: string;
  position?: number;
}

interface SerperResponse {
  organic?: SerperOrganicItem[];
}

function mapTimeRangeToTbs(range?: SearchTimeRange): string | undefined {
  switch (range) {
    case "day":
      return "qdr:d";
    case "week":
      return "qdr:w";
    case "month":
      return "qdr:m";
    default:
      return undefined;
  }
}

function needsUrlResolution(items: SerperOrganicItem[]): boolean {
  return items.some((item) => item.link?.includes("google.com/goto?url="));
}

export class SerperSearchAdapter implements SearchProvider {
  public readonly providerName = "serper";
  private readonly apiKey: string;

  constructor(apiKey?: string) {
    this.apiKey = apiKey ?? getEnv().SERPER_API_KEY;
  }

  private async resolveRedirectLinks(rawResponse: SerperResponse): Promise<SerperResponse> {
    const res = await fetch("https://google.serper.dev/resolve", {
      method: "POST",
      headers: {
        "X-API-KEY": this.apiKey,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(rawResponse),
    });

    if (!res.ok) return rawResponse;
    return (await res.json()) as SerperResponse;
  }

  async search(request: SearchRequest): Promise<SearchHit[]> {
    const payload: Record<string, unknown> = {
      q: request.query,
      hl: request.languageCode ?? "en",
      num: request.limit ?? 10,
    };

    if (request.countryCode) payload.gl = request.countryCode.toLowerCase();
    const tbs = mapTimeRangeToTbs(request.timeRange);
    if (tbs) payload.tbs = tbs;

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 20_000);

    try {
      const response = await fetch("https://google.serper.dev/search", {
        method: "POST",
        headers: {
          "X-API-KEY": this.apiKey,
          "Content-Type": "application/json",
        },
        body: JSON.stringify(payload),
        signal: controller.signal,
      });

      if (!response.ok) {
        throw new Error(`Serper search failed with HTTP ${response.status}`);
      }

      let data = (await response.json()) as SerperResponse;
      const organic = data.organic ?? [];

      if (needsUrlResolution(organic)) {
        data = await this.resolveRedirectLinks(data);
      }

      return (data.organic ?? [])
        .filter((item): item is Required<Pick<SerperOrganicItem, "title" | "link">> & SerperOrganicItem =>
          Boolean(item.title && item.link && !item.link.includes("google.com/goto?url="))
        )
        .map((item, idx) => ({
          title: item.title,
          url: item.link,
          snippet: item.snippet ?? "",
          date: item.date,
          position: item.position ?? idx + 1,
        }));
    } finally {
      clearTimeout(timeout);
    }
  }
}
