// Generic text helpers and the quality rules every source shares. Niche-specific rules
// (which topics count, which words to exclude) are data on each niche and assignment.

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

/** The feed is English-only, and Google News occasionally returns other scripts. */
export function isOtherScript(text: string): boolean {
  return /[\u0400-\u04ff\u0600-\u06ff\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af]/.test(text);
}

/** Items that are never news, whatever the niche. */
export function isLowQuality(title: string, url = ""): boolean {
  return isEvergreen(title, url) || isOtherScript(title);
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
