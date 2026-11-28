import type { AssignmentFilters, Connector, SourceConfig, Topic } from "@/lib/catalog";

/**
 * Starting catalog. Seeding only adds what's missing, so admin edits made later in the
 * dashboard are never overwritten. The immigration rules here were code before the platform;
 * as data, admins can tune them without a deploy.
 */

export interface SeedNiche {
  slug: string;
  name: string;
  description: string;
  topics: Topic[];
}

export interface SeedSource {
  slug: string;
  name: string;
  connector: Connector;
  url: string;
  tier: "official" | "news";
  refreshMinutes: number;
  config: SourceConfig;
  /** niche slug -> filters for that assignment */
  niches: Record<string, AssignmentFilters>;
}

const googleNews = (query: string) =>
  `https://news.google.com/rss/search?${new URLSearchParams({ q: query, hl: "en-US", gl: "US", ceid: "US:en" })}`;

// Immigration ---------------------------------------------------------------

/** Words that make an item about U.S. immigration. Used on broad sources. */
export const IMMIGRATION_KEYWORDS = [
  "uscis", "green card*", "visa bulletin", "visa", "visas", "H-1B", "H-2A", "H-2B", "L-1", "O-1", "J-1", "E-2",
  "EB-1", "EB-2", "EB-3", "EB-4", "EB-5", "I-90", "I-129", "I-130", "I-131", "I-140", "I-485", "I-539", "I-751",
  "I-765", "I-821", "N-400", "permanent residen*", "adjustment of status", "immigra*", "nonimmigrant*", "naturaliz*",
  "citizenship", "temporary protected status", "asylum", "asylee*", "refugee*", "public charge", "deport*",
  "removal proceedings", "removal order*", "removal flight*", "immigration judge*", "eoir", "consulate*", "consular",
  "embassy", "embassies", "diversity visa", "dv lottery", "humanitarian parole", "parole in place", "parole program*",
  "parole process", "daca", "dreamer*", "sevis", "sevp", "student visa*", "employment authorization", "work permit*",
  "travel ban", "border patrol", "ICE", "TPS", "OPT", "EAD", "CHNV",
];

/** "Visa" the payment network, and other countries' visas. */
export const IMMIGRATION_EXCLUDE = [
  "credit card*", "debit card*", "schengen", "uk visa", "canadian visa", "canadian citizenship", "australian visa",
  "tourist packing", "visa gift card*", "mastercard", "visa inc", "visa payment*", "visa signature", "visa network",
  "stock price",
];

const IMMIGRATION_HEADLINE = [
  "immigra*", "asylum", "deport*", "citizenship", "visa", "visas", "green card*", "TPS", "H-1B", "refugee*",
];

const IMMIGRATION_TOPICS: Topic[] = [
  { slug: "visa-bulletin", label: "Visa Bulletin", keywords: ["visa bulletin", "priority date*", "final action date*", "dates for filing"] },
  { slug: "h1b", label: "H-1B", keywords: ["H-1B"] },
  {
    slug: "green-card",
    label: "Green cards",
    keywords: ["green card*", "permanent residen*", "I-485", "adjustment of status", "EB-1", "EB-2", "EB-3", "EB-4", "EB-5"],
  },
  {
    slug: "uscis-policy",
    label: "Policy and rules",
    keywords: ["policy", "policies", "guidance", "memo", "rule", "rules", "rulemaking", "federal register", "interim final", "proposed"],
  },
  { slug: "forms", label: "Forms", keywords: ["form i-*", "form n-*", "revised form", "new edition"] },
  { slug: "fees", label: "Fees", keywords: ["fee", "fees"] },
  { slug: "tps", label: "TPS", keywords: ["TPS", "temporary protected status"] },
  { slug: "asylum", label: "Asylum and refugees", keywords: ["asylum", "asylee*", "refugee*"] },
  { slug: "students", label: "Students", keywords: ["F-1", "J-1", "OPT", "SEVIS", "SEVP", "student*"] },
  {
    slug: "travel",
    label: "Travel and consulates",
    keywords: ["travel*", "travel ban", "consular", "consulate*", "embassy", "embassies", "visa interview*", "entry-exit", "CBP"],
  },
  {
    slug: "enforcement",
    label: "Enforcement",
    // Title only: summaries of ordinary rules often mention fraud or removal in passing.
    titleOnly: true,
    keywords: [
      "arrest", "arrested", "arrests", "charged", "charge", "charges", "indict*", "sentenced", "convicted", "admits",
      "conspir*", "pleads guilty", "removes alien*", "deport*", "detain*", "denaturaliz*", "strip citizenship",
      "enforcement action*", "ICE raid*",
    ],
  },
  { slug: "pre-publication", label: "Filed for publication", keywords: [] },
];

// Employment and labor ------------------------------------------------------

const LABOR_KEYWORDS = [
  "labor", "employment", "employer*", "employee*", "worker*", "workplace*", "wage*", "overtime", "OSHA", "EEOC", "NLRB",
  "apprenticeship*", "pension*", "ERISA", "union*", "discriminat*",
];

const LABOR_TOPICS: Topic[] = [
  {
    slug: "wages",
    label: "Wages and hours",
    keywords: ["wage*", "overtime", "minimum wage", "FLSA", "back wages", "independent contractor*", "joint employer*"],
  },
  { slug: "safety", label: "Workplace safety", keywords: ["OSHA", "safety", "injur*", "hazard*", "heat illness", "fatalit*"] },
  {
    slug: "discrimination",
    label: "Discrimination",
    keywords: ["EEOC", "discriminat*", "harass*", "retaliat*", "equal pay", "disabilit*", "Title VII"],
  },
  {
    slug: "unions",
    label: "Unions",
    keywords: ["NLRB", "union*", "collective bargaining", "labor relations", "unfair labor practice*", "strike*"],
  },
  {
    slug: "benefits",
    label: "Benefits",
    keywords: ["benefit*", "retirement", "ERISA", "pension*", "unemployment insurance", "health plan*"],
  },
  { slug: "workforce", label: "Workforce and training", keywords: ["apprenticeship*", "workforce", "job training", "grant*"] },
  {
    slug: "foreign-labor",
    label: "Foreign labor",
    keywords: ["H-1B", "H-2A", "H-2B", "PERM", "foreign labor", "labor certification", "foreign worker*"],
  },
  {
    slug: "enforcement",
    label: "Enforcement",
    titleOnly: true,
    keywords: ["penalt*", "settle*", "lawsuit*", "violat*", "citation*", "recover*", "back wages", "charged", "sued"],
  },
  { slug: "pre-publication", label: "Filed for publication", keywords: [] },
];

export const SEED_NICHES: SeedNiche[] = [
  {
    slug: "immigration",
    name: "U.S. immigration",
    description: "Visas, green cards, citizenship, and immigration policy, from USCIS, the Federal Register, and the press.",
    topics: IMMIGRATION_TOPICS,
  },
  {
    slug: "employment-labor",
    name: "Employment and labor",
    description: "Wage, safety, discrimination, union, and benefits rules for employers, from DOL, EEOC, NLRB, and the press.",
    topics: LABOR_TOPICS,
  },
];

const imm = (filters: AssignmentFilters = {}): AssignmentFilters => ({
  ...filters,
  exclude: [...(filters.exclude ?? []), ...IMMIGRATION_EXCLUDE],
});
const immTopical = imm({ include: IMMIGRATION_KEYWORDS });

export const SEED_SOURCES: SeedSource[] = [
  // Immigration agencies.
  {
    slug: "uscis-news",
    name: "USCIS Newsroom",
    connector: "rss",
    url: "https://www.uscis.gov/news/rss-feed/59144",
    tier: "official",
    refreshMinutes: 60,
    config: {},
    niches: { immigration: imm() },
  },
  {
    slug: "uscis-alerts",
    name: "USCIS Alerts",
    connector: "rss",
    url: "https://www.uscis.gov/news/rss-feed/22984",
    tier: "official",
    refreshMinutes: 60,
    config: {},
    niches: { immigration: imm() },
  },
  {
    slug: "ice-news",
    name: "ICE Newsroom",
    connector: "rss",
    url: "https://www.ice.gov/rss/news/356",
    tier: "official",
    refreshMinutes: 120,
    config: { alwaysTopics: ["enforcement"] },
    // ICE also covers counterfeit goods and drug cases.
    niches: {
      immigration: imm({
        include: ["alien*", "immigra*", "deport*", "removal", "visa*", "detainer*", "asylum", "SEVP", "SEVIS", "student*"],
        includeIn: "title",
      }),
    },
  },
  {
    slug: "cbp-news",
    name: "CBP Newsroom",
    connector: "rss",
    url: "https://www.cbp.gov/rss/newsroom/media-releases",
    tier: "official",
    refreshMinutes: 120,
    config: {},
    // CBP is mostly seizures and trade; keep traveler and immigration news.
    niches: {
      immigration: imm({
        include: ["alien*", "immigra*", "visa*", "global entry", "entry-exit", "biometric*", "traveler*", "asylum", "parole", "green card*"],
        includeIn: "title",
      }),
    },
  },
  // Shared by both niches with different filters: the brief's one-source, two-niches case.
  {
    slug: "dol-news",
    name: "Department of Labor",
    connector: "rss",
    url: "https://www.dol.gov/rss/releases.xml",
    tier: "official",
    refreshMinutes: 120,
    config: {},
    niches: {
      immigration: imm({
        include: ["H-1B", "H-2A", "H-2B", "foreign labor", "labor certification", "PERM", "visa*", "immigra*", "foreign worker*"],
        includeIn: "title",
      }),
      "employment-labor": { exclude: ["unemployment insurance weekly claims"] },
    },
  },
  {
    slug: "fr-public-inspection",
    name: "Federal Register · Public Inspection",
    connector: "federal_register",
    url: "",
    tier: "official",
    refreshMinutes: 60,
    config: { mode: "public_inspection", alwaysTopics: ["pre-publication"] },
    niches: { immigration: immTopical, "employment-labor": { include: LABOR_KEYWORDS } },
  },
  {
    slug: "fr-immigration",
    name: "Federal Register · Immigration agencies",
    connector: "federal_register",
    url: "",
    tier: "official",
    refreshMinutes: 120,
    config: {
      agencies: ["u-s-citizenship-and-immigration-services", "u-s-immigration-and-customs-enforcement", "executive-office-for-immigration-review"],
      perPage: 40,
    },
    niches: { immigration: imm() },
  },
  {
    slug: "fr-dhs-cbp",
    name: "Federal Register · DHS and CBP",
    connector: "federal_register",
    url: "",
    tier: "official",
    refreshMinutes: 120,
    config: {
      agencies: ["homeland-security-department", "u-s-customs-and-border-protection"],
      term: 'visa | immigration | "temporary protected status" | asylum | "green card" | nonimmigrant | parole | "entry-exit"',
      perPage: 25,
    },
    niches: { immigration: immTopical },
  },
  {
    slug: "fr-state",
    name: "Federal Register · State Department",
    connector: "federal_register",
    url: "",
    tier: "official",
    refreshMinutes: 120,
    config: { agencies: ["state-department"], term: 'visa | visas | immigrant | nonimmigrant | "visa bulletin" | consular', perPage: 20 },
    niches: { immigration: immTopical },
  },
  {
    slug: "gnews-bulletin",
    name: "Visa Bulletin",
    connector: "rss",
    url: googleNews('"visa bulletin" (site:travel.state.gov OR site:uscis.gov) when:120d'),
    tier: "official",
    refreshMinutes: 240,
    config: { googleNews: true, requireGovPublisher: true },
    niches: { immigration: imm({ include: ["visa bulletin"], includeIn: "title" }) },
  },
  {
    slug: "npr-news",
    name: "NPR",
    connector: "rss",
    url: "https://feeds.npr.org/1003/rss.xml",
    tier: "news",
    refreshMinutes: 60,
    config: {},
    niches: {
      immigration: imm({ include: IMMIGRATION_HEADLINE, includeIn: "title" }),
      "employment-labor": { include: ["labor", "union*", "wage*", "workers", "OSHA", "NLRB", "EEOC", "strike*"], includeIn: "title" },
    },
  },
  {
    slug: "scotusblog",
    name: "SCOTUSblog",
    connector: "rss",
    url: "https://www.scotusblog.com/feed/",
    tier: "news",
    refreshMinutes: 120,
    config: {},
    niches: { immigration: imm({ include: IMMIGRATION_HEADLINE, includeIn: "title" }) },
  },
  {
    slug: "gnews-greencard",
    name: "U.S. Visa News",
    connector: "rss",
    url: googleNews(
      '(USCIS OR "green card" OR "H-1B" OR "visa bulletin" OR "permanent resident" OR "immigrant visa" OR "EB-5" OR "adjustment of status") when:14d',
    ),
    tier: "news",
    refreshMinutes: 60,
    config: { googleNews: true },
    niches: { immigration: immTopical },
  },
  {
    slug: "gnews-visa-policy",
    name: "U.S. Visa Policy News",
    connector: "rss",
    url: googleNews(
      '("State Department" visa OR "travel ban" OR "visa interview" OR "student visa" OR "visa pause" OR "temporary protected status" OR "asylum" OR "naturalization") when:14d',
    ),
    tier: "news",
    refreshMinutes: 60,
    config: { googleNews: true },
    niches: { immigration: immTopical },
  },

  // Employment and labor.
  {
    slug: "fr-labor",
    name: "Federal Register · Labor agencies",
    connector: "federal_register",
    url: "",
    tier: "official",
    refreshMinutes: 120,
    config: {
      agencies: ["labor-department", "equal-employment-opportunity-commission", "national-labor-relations-board"],
      perPage: 40,
    },
    niches: { "employment-labor": { exclude: ["sunshine act"] } },
  },
  {
    slug: "gnews-labor",
    name: "Employment Law News",
    connector: "rss",
    url: googleNews(
      '("Department of Labor" OR NLRB OR EEOC OR OSHA OR "minimum wage" OR "overtime rule" OR "union election" OR "non-compete") when:14d',
    ),
    tier: "news",
    refreshMinutes: 60,
    config: { googleNews: true },
    niches: { "employment-labor": { include: LABOR_KEYWORDS } },
  },

  // Reference links: shown as pinned resources, never fetched.
  ...(
    [
      ["ref-visa-bulletin", "Visa Bulletin (State Department)", "https://travel.state.gov/content/travel/en/legal/visa-law0/visa-bulletin.html", "immigration"],
      ["ref-uscis-newsroom", "USCIS Newsroom", "https://www.uscis.gov/newsroom", "immigration"],
      ["ref-uscis-alerts", "USCIS Alerts", "https://www.uscis.gov/newsroom/alerts", "immigration"],
      ["ref-processing-times", "Case Processing Times", "https://egov.uscis.gov/processing-times/", "immigration"],
      ["ref-dol-newsroom", "DOL News Releases", "https://www.dol.gov/newsroom/releases", "employment-labor"],
      ["ref-eeoc-newsroom", "EEOC Newsroom", "https://www.eeoc.gov/newsroom", "employment-labor"],
      ["ref-nlrb-news", "NLRB News", "https://www.nlrb.gov/news-outreach/news-story", "employment-labor"],
      ["ref-osha-news", "OSHA News Releases", "https://www.osha.gov/news/newsreleases", "employment-labor"],
    ] as const
  ).map(
    ([slug, name, url, niche]): SeedSource => ({
      slug,
      name,
      connector: "reference",
      url,
      tier: "official",
      refreshMinutes: 1440,
      config: {},
      niches: { [niche]: {} },
    }),
  ),
];

/** Legacy file-feed source names, mapped to seeded source slugs for the one-time import. */
export function legacySourceSlug(sourceName: string, tier: string): string {
  if (sourceName.startsWith("Federal Register · Public Inspection")) return "fr-public-inspection";
  if (sourceName.startsWith("Federal Register")) return "fr-immigration";
  const direct: Record<string, string> = {
    "USCIS Alerts": "uscis-alerts",
    "USCIS Newsroom": "uscis-news",
    "ICE Newsroom": "ice-news",
    "CBP Newsroom": "cbp-news",
    "Department of Labor": "dol-news",
    "Visa Bulletin": "gnews-bulletin",
    NPR: "npr-news",
    SCOTUSblog: "scotusblog",
  };
  return direct[sourceName] ?? (tier === "news" ? "gnews-greencard" : "uscis-news");
}
