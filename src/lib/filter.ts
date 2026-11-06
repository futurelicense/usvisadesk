import type { UpdateTag } from "./types";

/** Topic terms. Case-insensitive; stems use \w* so "deport" also matches "deportation". */
const ALLOW =
  /\b(uscis|green\s*cards?|visa\s*bulletin|visas?|h-?1b|h-?2[ab]|l-?1|o-?1|j-?1|e-?2|eb-?[1-5]|i-?\d{3}[a-z]?|n-?400|permanent\s*residen\w*|adjustment\s*of\s*status|immigra\w*|nonimmigrant|naturaliz\w*|citizenship|temporary\s*protected|asylum|asylee|refugees?|public\s*charge|deport\w*|removal\s+(proceedings|orders?|flights?)|immigration\s+judges?|eoir|consulates?|consular|embass(y|ies)|diversity\s*visa|dv\s*lottery|humanitarian\s*parole|parole\s+(in\s+place|programs?|process)|daca|dreamers?|sevis|sevp|student\s*visas?|employment\s*authorization|work\s*permits?|travel\s*ban|border\s*patrol)\b/i;

/** Acronyms that are ordinary words in lowercase ("ice", "opt"), so matched case-sensitively. */
// DHS and CBP are left out on purpose: they appear in plenty of trade and customs notices.
const ALLOW_ACRONYM = /\b(ICE|TPS|OPT|EAD|CHNV)\b/;

const BLOCK =
  /\b(credit\s*cards?|debit\s*cards?|schengen|uk\s*visa|canadian\s*(visa|citizenship)|australian\s*visa|tourist\s*packing|visa\s*gift\s*cards?|mastercard|visa\s*inc\.?|visa\s*(payments?|signature|network)|nyse:\s*v|stock\s*price)\b/i;

/**
 * Evergreen pages that search engines resurface but are not news:
 * form landing pages ("N-400, Application for Naturalization"), static guides,
 * and Federal Register paperwork-reduction notices.
 */
const EVERGREEN_TITLE: RegExp[] = [
  /^[A-Z]{1,2}-\d+[A-Z]{0,2}(\/[A-Z]{1,2}-\d+[A-Z]?)?,\s/, // form landing page
  /^agency information collection activities/i,
  /^\d+-day notice of proposed information collection/i,
  /^privacy act of 1974/i,
  /currently approved collection/i,
  /\b(religious worker \(r-1\) resources|adjustment of status filing charts from the visa bulletin)\b/i,
  /^when to file your adjustment of status application/i,
  /^(calculate your fees|benefit and license applicants|handbook for employers|h-1b electronic registration process|annual asylum fee)\b/i,
  /^temporary protected status designated country:/i,
  /^how to change your address/i,
];

export function isEvergreen(title: string, url = ""): boolean {
  if (EVERGREEN_TITLE.some((re) => re.test(title))) return true;
  // Direct links to USCIS form pages (not newsroom posts).
  if (/uscis\.gov\/(forms\/|[a-z]{1,2}-\d+[a-z]?(\/|$))/i.test(url)) return true;
  return false;
}

export function isOnTopic(text: string): boolean {
  if (BLOCK.test(text)) return false;
  // The page is English-only; Google News occasionally returns other scripts.
  if (/[\u0400-\u04ff\u0600-\u06ff\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af]/.test(text)) return false;
  return ALLOW.test(text) || ALLOW_ACRONYM.test(text);
}

/**
 * @param trusted  Source is itself an immigration agency feed, so topic matching is skipped
 *                 (evergreen and block rules still apply).
 */
export function isRelevant(title: string, summary = "", url = "", trusted = false): boolean {
  if (isEvergreen(title, url)) return false;
  const text = `${title} ${summary}`;
  if (BLOCK.test(text)) return false;
  return trusted || isOnTopic(text);
}

const ENFORCEMENT_TITLE =
  /\b(arrest(ed|s)?|charged?|charges|indict(s|ed|ment)?|sentenced|convicted|admits|conspir\w*|pleads?\s+guilty|removes\s+alien|deport(ed|ation|ations|s)?|detain(ed|s)?|denaturaliz\w*|strip\s+citizenship|enforcement\s+actions?|ICE\s+(raids?|agents?|arrests?))\b/i;

export function tagItem(title: string, summary = ""): UpdateTag[] {
  const raw = `${title} ${summary}`;
  const text = raw.toLowerCase();
  const tags = new Set<UpdateTag>();

  if (/visa bulletin|priority dates?|final action dates?|dates for filing/.test(text)) tags.add("visa-bulletin");
  if (/h-?1b/.test(text)) tags.add("h1b");
  if (/green\s*-?cards?|permanent\s*residen|i-?485|adjustment of status|eb-?[1-5]\b/.test(text)) tags.add("green-card");
  if (/\b(policy|guidance|memo|rule|rulemaking|federal register|interim final|proposed)\b/.test(text)) tags.add("uscis-policy");
  if (/\bform [a-z]-\d|revised form|new edition/.test(text)) tags.add("forms");
  if (/\bfees?\b/.test(text)) tags.add("fees");
  if (/\btps\b|temporary protected/.test(text)) tags.add("tps");
  if (/asylum|asylee|refugee/.test(text)) tags.add("asylum");
  if (/\bf-?1\b|sevis|sevp|student|\bj-?1\b/.test(text) || /\bOPT\b/.test(raw)) tags.add("students");
  if (/travel ban|consular|consulate|embass|visa interview|entry-exit|\bcbp\b|travel/.test(text)) tags.add("travel");
  // Title only: summaries of ordinary rules often mention fraud or removal in passing.
  if (ENFORCEMENT_TITLE.test(title)) tags.add("enforcement");
  if (tags.size === 0) tags.add("general");

  return [...tags];
}

const ENTITIES: Record<string, string> = {
  "&nbsp;": " ",
  "&amp;": "&",
  "&quot;": '"',
  "&#39;": "'",
  "&#039;": "'",
  "&apos;": "'",
  "&lt;": "<",
  "&gt;": ">",
  "&rsquo;": "’",
  "&lsquo;": "‘",
  "&rdquo;": "”",
  "&ldquo;": "“",
  "&mdash;": "—",
  "&ndash;": "–",
};

export function stripHtml(html: string): string {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&[a-z#0-9]+;/gi, (m) => ENTITIES[m.toLowerCase()] ?? " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function shorten(text: string, max = 220): string {
  if (text.length <= max) return text;
  return `${text.slice(0, max - 1).trimEnd()}…`;
}

export function normalizeUrl(url: string): string {
  try {
    const u = new URL(url);
    u.hash = "";
    for (const p of [...u.searchParams.keys()]) {
      if (/^utm_/i.test(p)) u.searchParams.delete(p);
    }
    return u.toString();
  } catch {
    return url;
  }
}

/** Lowercased alphanumeric key used to spot the same story from different URLs. */
export function titleKey(title: string): string {
  return title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .slice(0, 120);
}

/** Safe date parse: returns an ISO string, or null for missing/invalid input. */
export function parseDate(value: string | undefined | null): string | null {
  if (!value) return null;
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

/**
 * Google News titles end with " - Publisher". Split that off so the row shows the
 * real outlet and the headline reads cleanly.
 */
export function splitPublisher(title: string, publisher?: string): { title: string; publisher?: string } {
  if (publisher) {
    const suffix = ` - ${publisher}`;
    if (title.endsWith(suffix)) return { title: title.slice(0, -suffix.length).trim(), publisher };
    return { title, publisher };
  }
  const m = title.match(/^(.*\S)\s+-\s+([^-]{2,60})$/);
  return m ? { title: m[1], publisher: m[2].trim() } : { title };
}
