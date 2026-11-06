import type { SourceTier, UpdateTag } from "./types";

export interface FeedSource {
  id: string;
  name: string;
  tier: SourceTier;
  kind: "rss" | "google-news" | "federal-register" | "public-inspection";
  url: string;
  /** Immigration-agency feed: skip topic matching (evergreen/block rules still apply). */
  trusted?: boolean;
  /** Google News only: keep only items published by a .gov site. */
  requireGovPublisher?: boolean;
  /** Keep only items whose title matches. */
  requireTitle?: RegExp;
  /** Tag added to everything from this source. */
  alwaysTag?: UpdateTag;
}

const FR_TYPES = ["RULE", "PRORULE", "NOTICE", "PRESDOCU"];

function federalRegisterUrl(params: { perPage: number; agencies: string[]; term?: string }): string {
  const q = new URLSearchParams();
  q.set("per_page", String(params.perPage));
  q.set("order", "newest");
  for (const a of params.agencies) q.append("conditions[agencies][]", a);
  for (const t of FR_TYPES) q.append("conditions[type][]", t);
  if (params.term) q.set("conditions[term]", params.term);
  for (const f of ["title", "abstract", "html_url", "publication_date", "type", "agencies"]) {
    q.append("fields[]", f);
  }
  return `https://www.federalregister.gov/api/v1/documents.json?${q.toString()}`;
}

/** General-interest feeds only count when the headline itself is about immigration. */
const IMMIGRATION_TITLE = /immigra|asylum|deport|citizenship|\bvisas?\b|green card|\bTPS\b|H-?1B|refugee/i;

function googleNewsUrl(query: string): string {
  const q = new URLSearchParams({ q: query, hl: "en-US", gl: "US", ceid: "US:en" });
  return `https://news.google.com/rss/search?${q.toString()}`;
}

export const FEED_SOURCES: FeedSource[] = [
  // All News also contains the alerts. Alerts comes second so its label wins when they merge.
  {
    id: "uscis-news",
    name: "USCIS Newsroom",
    tier: "official",
    kind: "rss",
    trusted: true,
    url: "https://www.uscis.gov/news/rss-feed/59144",
  },
  {
    id: "uscis-alerts",
    name: "USCIS Alerts",
    tier: "official",
    kind: "rss",
    trusted: true,
    url: "https://www.uscis.gov/news/rss-feed/22984",
  },
  {
    // Documents filed for publication, usually a day before they appear in the Register.
    id: "fr-public-inspection",
    name: "Federal Register · Public Inspection",
    tier: "official",
    kind: "public-inspection",
    url: "https://www.federalregister.gov/api/v1/public-inspection-documents/current.json",
  },
  {
    id: "ice-news",
    name: "ICE Newsroom",
    tier: "official",
    kind: "rss",
    trusted: true,
    alwaysTag: "enforcement",
    // ICE also covers counterfeit goods and drug cases.
    requireTitle: /\baliens?\b|immigra|deport|removal|\bvisas?\b|detainer|asylum|SEVP|SEVIS|student/i,
    url: "https://www.ice.gov/rss/news/356",
  },
  {
    id: "cbp-news",
    name: "CBP Newsroom",
    tier: "official",
    kind: "rss",
    trusted: true,
    // CBP is mostly seizures and trade; keep traveler and immigration news.
    requireTitle: /\baliens?\b|immigra|\bvisas?\b|global entry|entry-exit|biometric|traveler|asylum|parole|green card/i,
    url: "https://www.cbp.gov/rss/newsroom/media-releases",
  },
  {
    id: "dol-news",
    name: "Department of Labor",
    tier: "official",
    kind: "rss",
    requireTitle: /H-?1B|H-?2[AB]|foreign labor|labor certification|\bPERM\b|\bvisas?\b|immigra|foreign workers?/i,
    url: "https://www.dol.gov/rss/releases.xml",
  },
  {
    id: "fr-immigration",
    name: "Federal Register",
    tier: "official",
    kind: "federal-register",
    trusted: true,
    url: federalRegisterUrl({
      perPage: 40,
      agencies: [
        "u-s-citizenship-and-immigration-services",
        "u-s-immigration-and-customs-enforcement",
        "executive-office-for-immigration-review",
      ],
    }),
  },
  {
    id: "fr-dhs-cbp",
    name: "Federal Register",
    tier: "official",
    kind: "federal-register",
    url: federalRegisterUrl({
      perPage: 25,
      agencies: ["homeland-security-department", "u-s-customs-and-border-protection"],
      term: 'visa | immigration | "temporary protected status" | asylum | "green card" | nonimmigrant | parole | "entry-exit"',
    }),
  },
  {
    id: "fr-state",
    name: "Federal Register",
    tier: "official",
    kind: "federal-register",
    url: federalRegisterUrl({
      perPage: 20,
      agencies: ["state-department"],
      term: 'visa | visas | immigrant | nonimmigrant | "visa bulletin" | consular',
    }),
  },
  {
    id: "gnews-bulletin",
    name: "Visa Bulletin",
    tier: "official",
    kind: "google-news",
    requireGovPublisher: true,
    requireTitle: /visa bulletin/i,
    url: googleNewsUrl('"visa bulletin" (site:travel.state.gov OR site:uscis.gov) when:120d'),
  },
  {
    id: "npr-news",
    name: "NPR",
    tier: "news",
    kind: "rss",
    requireTitle: IMMIGRATION_TITLE,
    url: "https://feeds.npr.org/1003/rss.xml",
  },
  {
    id: "scotusblog",
    name: "SCOTUSblog",
    tier: "news",
    kind: "rss",
    requireTitle: IMMIGRATION_TITLE,
    url: "https://www.scotusblog.com/feed/",
  },
  {
    id: "gnews-greencard",
    name: "U.S. Visa News",
    tier: "news",
    kind: "google-news",
    url: googleNewsUrl(
      '(USCIS OR "green card" OR "H-1B" OR "visa bulletin" OR "permanent resident" OR "immigrant visa" OR "EB-5" OR "adjustment of status") when:14d',
    ),
  },
  {
    id: "gnews-visa-policy",
    name: "U.S. Visa News",
    tier: "news",
    kind: "google-news",
    url: googleNewsUrl(
      '("State Department" visa OR "travel ban" OR "visa interview" OR "student visa" OR "visa pause" OR "temporary protected status" OR "asylum" OR "naturalization") when:14d',
    ),
  },
];

/** Always-visible reference links shown in the official strip even without feed hits. */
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
    title: "USCIS Alerts",
    url: "https://www.uscis.gov/newsroom/alerts",
    sourceName: "USCIS",
  },
  {
    title: "Case Processing Times",
    url: "https://egov.uscis.gov/processing-times/",
    sourceName: "USCIS",
  },
];
