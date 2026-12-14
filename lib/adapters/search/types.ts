// Provider-agnostic Google Search interface used by scout-agent.
export type SearchTimeRange = "day" | "week" | "month" | "any";

export interface SearchRequest {
  query: string;
  countryCode?: string;
  languageCode?: string;
  timeRange?: SearchTimeRange;
  limit?: number;
}

export interface SearchHit {
  title: string;
  url: string;
  snippet: string;
  date?: string;
  position: number;
}

export interface SearchProvider {
  readonly providerName: string;
  search(request: SearchRequest): Promise<SearchHit[]>;
}
