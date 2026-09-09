import type { SourceTier } from "./types";

export interface FeedSource {
  id: string;
  name: string;
  tier: SourceTier;
  kind: "rss" | "federal-register";
  url: string;
}

function federalRegisterUrl(params: {
  perPage: number;
  agency: string;
  term: string;
}): string {
  const q = new URLSearchParams();
  q.set("per_page", String(params.perPage));
  q.set("order", "newest");
  q.set("conditions[publication_date][gte]", "2025-01-01");
  q.append("conditions[agencies][]", params.agency);
  q.set("conditions[term]", params.term);
  return `https://www.federalregister.gov/api/v1/documents.json?${q.toString()}`;
}

export const FEED_SOURCES: FeedSource[] = [
  {
    id: "fr-dhs",
    name: "Federal Register (DHS)",
    tier: "official",
    kind: "federal-register",
    url: federalRegisterUrl({
      perPage: 25,
      agency: "homeland-security-department",
      term: 'visa OR USCIS OR immigration OR H-1B OR "green card" OR "permanent resident"',
    }),
  },
  {
    id: "fr-state",
    name: "Federal Register (State)",
    tier: "official",
    kind: "federal-register",
    url: federalRegisterUrl({
      perPage: 15,
      agency: "state-department",
      term: 'visa OR immigrant OR nonimmigrant OR "visa bulletin"',
    }),
  },
  {
    id: "gnews-uscis",
    name: "USCIS via Google News",
    tier: "official",
    kind: "rss",
    url: "https://news.google.com/rss/search?q=site:uscis.gov+(newsroom+OR+alert+OR+guidance+OR+announces+OR+policy)+when:120d&hl=en-US&gl=US&ceid=US:en",
  },
  {
    id: "gnews-bulletin",
    name: "Visa Bulletin",
    tier: "official",
    kind: "rss",
    url: "https://news.google.com/rss/search?q=%22visa+bulletin%22+(site:travel.state.gov+OR+site:uscis.gov)+when:180d&hl=en-US&gl=US&ceid=US:en",
  },
  {
    id: "gnews-visa",
    name: "U.S. Visa News",
    tier: "news",
    kind: "rss",
    url: "https://news.google.com/rss/search?q=(USCIS+OR+%22green+card%22+OR+%22H-1B%22+OR+%22visa+bulletin%22+OR+%22permanent+resident%22+OR+%22immigrant+visa%22)+when:14d&hl=en-US&gl=US&ceid=US:en",
  },
];

/** Always-visible reference links shown in the official strip even without RSS hits. */
export const PINNED_OFFICIAL = [
  {
    title: "Visa Bulletin (State Department)",
    url: "https://travel.state.gov/content/travel/en/legal/visa-law0/visa-bulletin.html",
    sourceName: "travel.state.gov",
  },
  {
    title: "USCIS Newsroom",
    url: "https://www.uscis.gov/newsroom",
    sourceName: "USCIS",
  },
  {
    title: "USCIS All News",
    url: "https://www.uscis.gov/newsroom/all-news",
    sourceName: "USCIS",
  },
];
