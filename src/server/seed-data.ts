import type { AssignmentFilters, Connector, SourceConfig, Topic } from "@/lib/catalog";
import type { IndustrySettings } from "@/lib/industry";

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
  settings: IndustrySettings;
}

const LEGAL_DISCLAIMER = "General information only, not legal advice. Check the source for details.";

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

// Tax ------------------------------------------------------------------------

const TAX_KEYWORDS = [
  "tax", "taxes", "taxpayer*", "IRS", "Treasury", "deduction*", "credit*", "filing", "refund*", "withholding",
  "1099", "W-2", "estate tax", "gift tax", "capital gain*", "depreciation", "IRA", "401(k)",
];

const TAX_TOPICS: Topic[] = [
  { slug: "individuals", label: "Individuals", keywords: ["individual*", "taxpayer*", "refund*", "standard deduction", "W-2", "withholding", "filing season"] },
  { slug: "business", label: "Business", keywords: ["business*", "employer*", "corporat*", "partnership*", "S corporation*", "payroll", "1099"] },
  { slug: "credits", label: "Credits and deductions", keywords: ["credit*", "deduction*", "EITC", "child tax credit", "energy credit*"] },
  { slug: "deadlines", label: "Deadlines and filing", keywords: ["deadline*", "due date*", "extension*", "filing season", "estimated tax*"] },
  { slug: "retirement", label: "Retirement", keywords: ["IRA", "401(k)", "retirement", "pension*", "required minimum distribution*", "RMD"] },
  { slug: "international", label: "International", keywords: ["international", "foreign", "FBAR", "FATCA", "treaty", "expatriat*"] },
  { slug: "guidance", label: "Rules and guidance", keywords: ["regulation*", "proposed", "final rule*", "notice", "revenue procedure*", "revenue ruling*", "guidance"] },
  { slug: "rates", label: "Rates and amounts", keywords: ["interest rate*", "inflation adjustment*", "threshold*", "limit*"] },
  {
    slug: "enforcement",
    label: "Enforcement",
    titleOnly: true,
    keywords: ["charged", "indict*", "sentenced", "convicted", "pleads guilty", "fraud", "scam*", "evasion", "criminal"],
  },
  { slug: "pre-publication", label: "Filed for publication", keywords: [] },
];

// Starter packs beyond regulated industries --------------------------------
// These industries aren't regulated like immigration or tax, so posts carry no legal
// disclaimer and the source check is optional. Politics keeps both, for accuracy.

/** Shopping roundups that general publishers mix into their feeds. */
const SHOPPING_EXCLUDE = ["deals", "black friday", "cyber monday", "gift guide", "gift guides", "coupon*", "promo code*", "best gifts"];

const TECH_TOPICS: Topic[] = [
  { slug: "ai", label: "AI", keywords: ["artificial intelligence", "AI", "machine learning", "OpenAI", "Anthropic", "chatbot*", "LLM*", "Gemini", "ChatGPT"] },
  { slug: "devices", label: "Devices", keywords: ["phone*", "smartphone*", "iPhone", "Pixel", "laptop*", "tablet*", "iPad", "wearable*", "headphone*", "Kindle"] },
  { slug: "software", label: "Software and apps", keywords: ["app", "apps", "software", "iOS", "Android", "Windows", "macOS", "browser*"] },
  { slug: "security", label: "Security and privacy", keywords: ["security", "hack*", "breach*", "ransomware", "vulnerabilit*", "privacy", "malware"] },
  { slug: "business", label: "Business and funding", keywords: ["funding", "raises", "acquisition*", "acquire*", "layoff*", "IPO", "earnings", "valuation", "startup*"] },
  { slug: "policy", label: "Policy and courts", keywords: ["FTC", "antitrust", "regulat*", "lawsuit*", "countersuit", "court", "ban", "bans", "banned"] },
  { slug: "gaming", label: "Gaming", keywords: ["game", "games", "gaming", "console*", "Xbox", "PlayStation", "Nintendo", "Steam"] },
  { slug: "space-evs", label: "Space and EVs", keywords: ["space", "SpaceX", "NASA", "rocket*", "satellite*", "electric vehicle*", "EV", "EVs", "Tesla"] },
];

const POLITICS_TOPICS: Topic[] = [
  { slug: "congress", label: "Congress", keywords: ["Congress", "Senate", "House", "bill", "bills", "legislation", "lawmaker*", "Speaker", "senator*", "representative*"] },
  { slug: "white-house", label: "White House", keywords: ["White House", "president*", "executive order*", "administration", "proclamation*", "cabinet"] },
  { slug: "courts", label: "Courts", keywords: ["Supreme Court", "court", "courts", "judge*", "ruling*", "justice*"] },
  { slug: "elections", label: "Elections", keywords: ["election*", "campaign*", "voter*", "ballot*", "primar*", "poll", "polls", "polling", "midterm*"] },
  { slug: "policy", label: "Policy", keywords: ["tariff*", "budget", "tax", "taxes", "immigration", "health care", "healthcare", "spending", "shutdown"] },
  { slug: "states", label: "States", keywords: ["governor*", "state legislature*", "statehouse", "attorney general"] },
  { slug: "world", label: "Foreign policy", keywords: ["foreign policy", "NATO", "Ukraine", "China", "Russia", "Israel", "sanction*", "diplomat*", "summit"] },
];

const ENTERTAINMENT_TOPICS: Topic[] = [
  { slug: "film", label: "Film", keywords: ["film", "films", "movie*", "box office", "director*", "trailer*", "cinematograph*", "screenplay"] },
  { slug: "tv", label: "TV and streaming", keywords: ["TV", "series", "season", "streaming", "Netflix", "HBO", "Disney+", "Apple TV", "episode*", "showrunner*"] },
  { slug: "music", label: "Music", keywords: ["album*", "single", "tour", "tours", "concert*", "song*", "Billboard", "chart*", "rapper*", "singer*"] },
  { slug: "awards", label: "Awards", keywords: ["Oscar*", "Emmy*", "Grammy*", "Golden Globe*", "award*", "nominat*", "festival*"] },
  { slug: "business", label: "Industry business", keywords: ["deal", "studio*", "merger*", "ratings", "renew*", "cancel*", "greenlit", "box office", "acquire*"] },
  { slug: "people", label: "People", keywords: ["actor*", "actress*", "star", "stars", "celebrit*", "interview*", "dies", "obituary"] },
];

const FASHION_TOPICS: Topic[] = [
  { slug: "runway", label: "Runway", keywords: ["runway", "fashion week", "collection*", "couture", "catwalk", "show", "shows", "resort", "pre-fall"] },
  { slug: "brands", label: "Brands and designers", keywords: ["brand*", "luxury", "designer*", "creative director*", "LVMH", "Kering", "Gucci", "Chanel", "Prada", "Dior", "Hermes"] },
  { slug: "retail", label: "Retail", keywords: ["retail*", "store*", "sales", "e-commerce", "drop", "drops", "launch*", "pop-up*"] },
  { slug: "beauty", label: "Beauty", keywords: ["beauty", "fragrance*", "makeup", "skincare", "perfume*"] },
  { slug: "streetwear", label: "Streetwear and sneakers", keywords: ["streetwear", "sneaker*", "Nike", "Adidas", "New Balance", "collab*", "collaboration*"] },
  { slug: "sustainability", label: "Sustainability", keywords: ["sustainab*", "resale", "secondhand", "circular", "recycl*"] },
  {
    slug: "celebrity-style",
    label: "Celebrity style",
    keywords: ["wears", "wore", "wearing", "outfit*", "gown*", "red carpet", "ensemble*", "dressed", "dress", "LBD", "look", "looks"],
  },
  { slug: "business", label: "Business", keywords: ["earnings", "revenue", "acquisition*", "CEO", "appoint*", "layoff*", "settle*", "IPO"] },
];

const FASHION_KEYWORDS = [
  "fashion", "runway", "collection*", "designer*", "streetwear", "sneaker*", "luxury", "brand*", "collab*", "apparel", "footwear", "style",
];

const NO_DISCLAIMER = "";

export const SEED_NICHES: SeedNiche[] = [
  {
    slug: "immigration",
    name: "U.S. immigration",
    description: "Visas, green cards, citizenship, and immigration policy, from USCIS, the Federal Register, and the press.",
    topics: IMMIGRATION_TOPICS,
    settings: {
      disclaimer: LEGAL_DISCLAIMER,
      aiAudience: "immigration attorneys and consultants, writing about U.S. immigration developments",
      aiGuidance:
        'Where the source uses charged terms for people, such as "illegal alien", write "noncitizen" or a more specific status the source supports, unless you are quoting.',
      requireVerification: true,
      defaultPalette: "Harbor",
      templateLabels: {},
      originalBadge: "Announcement",
    },
  },
  {
    slug: "employment-labor",
    name: "Employment and labor",
    description: "Wage, safety, discrimination, union, and benefits rules for employers, from DOL, EEOC, NLRB, and the press.",
    topics: LABOR_TOPICS,
    settings: {
      disclaimer: LEGAL_DISCLAIMER,
      aiAudience: "employment lawyers, HR leaders, and employers, writing about U.S. labor and employment rules",
      aiGuidance: "Say which employers a rule covers (size, industry, location) when the source states it.",
      requireVerification: true,
      defaultPalette: "Ledger",
      templateLabels: { alert: { label: "Rule update", badge: "Rule update" } },
      originalBadge: "Announcement",
    },
  },
  {
    slug: "tax",
    name: "U.S. tax",
    description: "IRS and Treasury guidance, deadlines, credits, and enforcement for individuals and businesses.",
    topics: TAX_TOPICS,
    settings: {
      disclaimer: "General information only, not tax or legal advice. Check the source for details.",
      aiAudience: "CPAs, enrolled agents, and tax preparers, writing about U.S. federal tax developments",
      aiGuidance:
        "Give tax years, dollar thresholds, and due dates exactly as the source states them, and say which taxpayers they apply to. Don't calculate amounts the source doesn't give.",
      requireVerification: true,
      defaultPalette: "Evergreen",
      templateLabels: {
        alert: { label: "IRS guidance", badge: "IRS guidance" },
        fee: { label: "Amount change", badge: "New amount" },
        deadline: { label: "Due date", badge: "Due date" },
      },
      originalBadge: "Client update",
    },
  },
  {
    slug: "technology",
    name: "Technology",
    description: "AI, devices, software, security, and the business and policy of tech.",
    topics: TECH_TOPICS,
    settings: {
      disclaimer: NO_DISCLAIMER,
      aiAudience: "tech professionals, founders, and enthusiasts following technology news",
      aiGuidance:
        "Treat rumors and leaks as unconfirmed, and say so. Don't describe unannounced products or prices as fact. Give version numbers, prices, and release dates exactly as the source states them.",
      requireVerification: false,
      defaultPalette: "Ledger",
      templateLabels: {
        alert: { label: "Tech news", badge: "Tech news" },
        fee: { label: "Price change", badge: "New price" },
        deadline: { label: "Release date", badge: "Coming soon" },
        bulletin: { label: "By the numbers", badge: "By the numbers" },
      },
      originalBadge: "Update",
    },
  },
  {
    slug: "politics",
    name: "U.S. politics",
    description: "Congress, the White House, courts, elections, and policy, from official sources and nonpartisan reporting.",
    topics: POLITICS_TOPICS,
    settings: {
      disclaimer: "Summary of public reporting. Check the source for details.",
      aiAudience: "readers following U.S. politics and policy, of every political view",
      aiGuidance:
        "Stay strictly neutral: describe actions and votes, attribute every claim and characterization to whoever made it, and don't infer motives or predict outcomes. Distinguish proposals from enacted laws, and give vote counts, polls, and dates exactly as the source states them, with the pollster when there is one.",
      requireVerification: true,
      defaultPalette: "Paper",
      templateLabels: {
        alert: { label: "Policy update", badge: "Policy update" },
        fee: { label: "By the numbers", badge: "By the numbers" },
        deadline: { label: "Key date", badge: "Key date" },
        bulletin: { label: "The vote", badge: "The vote" },
      },
      originalBadge: "Statement",
    },
  },
  {
    slug: "entertainment",
    name: "Entertainment",
    description: "Film, TV and streaming, music, awards, and the entertainment business.",
    topics: ENTERTAINMENT_TOPICS,
    settings: {
      disclaimer: NO_DISCLAIMER,
      aiAudience: "entertainment fans and industry followers",
      aiGuidance:
        "Treat rumors and unconfirmed reports as unconfirmed. Don't speculate about people's private lives or health. Don't reveal plot details beyond what the source's headline already says.",
      requireVerification: false,
      defaultPalette: "Noir",
      templateLabels: {
        alert: { label: "Breaking", badge: "Breaking" },
        fee: { label: "Box office", badge: "Box office" },
        deadline: { label: "Release date", badge: "Out soon" },
        bulletin: { label: "Chart watch", badge: "Chart watch" },
      },
      originalBadge: "Announcement",
    },
  },
  {
    slug: "fashion",
    name: "Fashion",
    description: "Runway, designers and brands, retail, beauty, streetwear, and the business of fashion.",
    topics: FASHION_TOPICS,
    settings: {
      disclaimer: NO_DISCLAIMER,
      aiAudience: "fashion professionals, stylists, and brand teams",
      aiGuidance:
        "Name brands, designers, and collections exactly as the source does. Attribute trend claims to whoever made them. Don't comment on people's bodies or appearance beyond what they wore.",
      requireVerification: false,
      defaultPalette: "Blush",
      templateLabels: {
        alert: { label: "Fashion news", badge: "Fashion news" },
        fee: { label: "Price point", badge: "Price" },
        deadline: { label: "Drop date", badge: "Dropping soon" },
        bulletin: { label: "Trend report", badge: "Trend report" },
      },
      originalBadge: "Just in",
    },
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
    niches: {
      immigration: immTopical,
      "employment-labor": { include: LABOR_KEYWORDS },
      tax: { include: ["tax", "taxes", "taxpayer*", "Internal Revenue", "IRS", "excise"] },
    },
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

  // U.S. tax.
  {
    slug: "fr-tax",
    name: "Federal Register · IRS and Treasury tax",
    connector: "federal_register",
    url: "",
    tier: "official",
    refreshMinutes: 120,
    config: { agencies: ["internal-revenue-service"], perPage: 40 },
    niches: { tax: {} },
  },
  {
    slug: "gnews-irs",
    name: "IRS Newsroom",
    connector: "rss",
    // The IRS's own RSS isn't reachable by scripts; its newsroom comes through Google News, .gov only.
    url: googleNews('site:irs.gov (newsroom OR "news release" OR IR-2026 OR IR-2027) when:60d'),
    tier: "official",
    refreshMinutes: 120,
    config: { googleNews: true, requireGovPublisher: true },
    niches: { tax: { exclude: ["IRS news bulletins"] } },
  },
  {
    slug: "gnews-tax",
    name: "Tax News",
    connector: "rss",
    url: googleNews('("IRS" OR "tax deduction" OR "tax credit" OR "tax filing" OR "Treasury guidance" OR "tax law") when:14d'),
    tier: "news",
    refreshMinutes: 60,
    config: { googleNews: true },
    niches: { tax: { include: TAX_KEYWORDS } },
  },

  // Technology.
  ...(
    [
      ["the-verge", "The Verge", "https://www.theverge.com/rss/index.xml"],
      ["techcrunch", "TechCrunch", "https://techcrunch.com/feed/"],
      ["ars-technica", "Ars Technica", "https://feeds.arstechnica.com/arstechnica/index"],
      ["wired", "Wired", "https://www.wired.com/feed/rss"],
      ["engadget", "Engadget", "https://www.engadget.com/rss.xml"],
      ["mit-tech-review", "MIT Technology Review", "https://www.technologyreview.com/feed/"],
      ["hacker-news", "Hacker News", "https://hnrss.org/frontpage"],
    ] as const
  ).map(
    ([slug, name, url]): SeedSource => ({
      slug,
      name,
      connector: "rss",
      url,
      tier: "news",
      refreshMinutes: 60,
      config: {},
      niches: { technology: { exclude: SHOPPING_EXCLUDE } },
    }),
  ),
  {
    slug: "ftc-news",
    name: "FTC Press Releases",
    connector: "rss",
    url: "https://www.ftc.gov/feeds/press-release.xml",
    tier: "official",
    refreshMinutes: 120,
    config: {},
    niches: {
      technology: { include: ["tech*", "data", "privacy", "AI", "artificial intelligence", "app*", "online", "platform*", "software", "Amazon", "Google", "Meta", "Microsoft", "Apple"] },
      fashion: { include: ["Shein", "Temu", "apparel", "clothing", "textile*", "Made in USA", "retail*"] },
    },
  },
  {
    slug: "gnews-tech",
    name: "Tech News Search",
    connector: "rss",
    url: googleNews('("artificial intelligence" OR startup OR cybersecurity OR smartphone OR "tech company" OR semiconductor) when:7d'),
    tier: "news",
    refreshMinutes: 60,
    config: { googleNews: true },
    niches: { technology: { exclude: SHOPPING_EXCLUDE } },
  },

  // U.S. politics.
  {
    slug: "white-house",
    name: "White House",
    connector: "rss",
    url: "https://www.whitehouse.gov/news/feed/",
    tier: "official",
    refreshMinutes: 60,
    config: {},
    niches: { politics: {} },
  },
  {
    slug: "fr-presidential",
    name: "Federal Register · Presidential documents",
    connector: "federal_register",
    url: "",
    tier: "official",
    refreshMinutes: 120,
    config: { types: ["PRESDOCU"], perPage: 25 },
    niches: { politics: {} },
  },
  ...(
    [
      ["npr-politics", "NPR Politics", "https://feeds.npr.org/1014/rss.xml"],
      ["pbs-politics", "PBS NewsHour Politics", "https://www.pbs.org/newshour/feeds/rss/politics"],
      ["politico", "Politico", "https://rss.politico.com/politics-news.xml"],
      ["the-hill", "The Hill", "https://thehill.com/news/feed/"],
      ["roll-call", "Roll Call", "https://rollcall.com/feed/"],
      ["ballotpedia-news", "Ballotpedia News", "https://news.ballotpedia.org/feed/"],
    ] as const
  ).map(
    ([slug, name, url]): SeedSource => ({
      slug,
      name,
      connector: "rss",
      url,
      tier: "news",
      refreshMinutes: 60,
      config: {},
      niches: { politics: { exclude: SHOPPING_EXCLUDE } },
    }),
  ),

  // Entertainment.
  ...(
    [
      ["variety", "Variety", "https://variety.com/feed/"],
      ["hollywood-reporter", "The Hollywood Reporter", "https://www.hollywoodreporter.com/feed/"],
      ["deadline", "Deadline", "https://deadline.com/feed/"],
      ["billboard", "Billboard", "https://www.billboard.com/feed/"],
      ["rolling-stone", "Rolling Stone", "https://www.rollingstone.com/feed/"],
      ["indiewire", "IndieWire", "https://www.indiewire.com/feed/"],
    ] as const
  ).map(
    ([slug, name, url]): SeedSource => ({
      slug,
      name,
      connector: "rss",
      url,
      tier: "news",
      refreshMinutes: 60,
      config: {},
      // General newsrooms: keep entertainment and drop shopping posts and unrelated breaking news.
      niches: { entertainment: { exclude: [...SHOPPING_EXCLUDE, "earthquake*", "alarm*"] } },
    }),
  ),
  {
    slug: "gnews-entertainment",
    name: "Entertainment News Search",
    connector: "rss",
    url: googleNews('("box office" OR "streaming series" OR album OR "film festival" OR Emmys OR Grammys OR Oscars) when:7d'),
    tier: "news",
    refreshMinutes: 60,
    config: { googleNews: true },
    niches: { entertainment: { exclude: SHOPPING_EXCLUDE } },
  },

  // Fashion.
  ...(
    [
      ["wwd", "WWD", "https://wwd.com/feed/", false],
      ["vogue", "Vogue", "https://www.vogue.com/feed/rss", false],
      ["harpers-bazaar", "Harper's Bazaar", "https://www.harpersbazaar.com/rss/all.xml/", false],
      ["fashionista", "Fashionista", "https://fashionista.com/.rss/full/", false],
      ["hypebeast", "Hypebeast", "https://hypebeast.com/feed", true],
    ] as const
  ).map(
    ([slug, name, url, broad]): SeedSource => ({
      slug,
      name,
      connector: "rss",
      url,
      tier: "news",
      refreshMinutes: 60,
      config: {},
      // Hypebeast also covers TV and gadgets, so it keeps fashion headlines only.
      niches: {
        fashion: broad ? { include: FASHION_KEYWORDS, includeIn: "title", exclude: SHOPPING_EXCLUDE } : { exclude: SHOPPING_EXCLUDE },
      },
    }),
  ),
  {
    slug: "gnews-fashion",
    name: "Fashion News Search",
    connector: "rss",
    url: googleNews('("fashion week" OR runway OR "creative director" OR "luxury brand" OR streetwear OR "fashion brand") when:7d'),
    tier: "news",
    refreshMinutes: 60,
    config: { googleNews: true },
    niches: { fashion: { exclude: SHOPPING_EXCLUDE } },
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
      ["ref-irs-newsroom", "IRS Newsroom", "https://www.irs.gov/newsroom", "tax"],
      ["ref-irs-calendar", "IRS Tax Calendar", "https://www.irs.gov/businesses/small-businesses-self-employed/online-tax-calendar", "tax"],
      ["ref-treasury-press", "Treasury Press Releases", "https://home.treasury.gov/news/press-releases", "tax"],
      ["ref-ftc-newsroom", "FTC Newsroom", "https://www.ftc.gov/news-events/news/press-releases", "technology"],
      ["ref-congress", "Congress.gov", "https://www.congress.gov/", "politics"],
      ["ref-white-house", "White House Briefing Room", "https://www.whitehouse.gov/news/", "politics"],
      ["ref-supreme-court", "Supreme Court Opinions", "https://www.supremecourt.gov/opinions/opinions.aspx", "politics"],
      ["ref-box-office", "Box Office Mojo", "https://www.boxofficemojo.com/", "entertainment"],
      ["ref-billboard-charts", "Billboard Charts", "https://www.billboard.com/charts/", "entertainment"],
      ["ref-cfda", "CFDA", "https://cfda.com/", "fashion"],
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
