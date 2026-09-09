import type { UpdateTag } from "./types";

const ALLOW =
  /\b(uscis|green\s*card|visa\s*bulletin|h-?1b|h-?2[ab]?|l-?1|o-?1|eb-?[123]|i-?485|i-?140|i-?130|i-?129|permanent\s*resident|adjustment\s*of\s*status|immigrant\s*visa|nonimmigrant|naturalization|citizenship|tps|temporary\s*protected|asylum|public\s*charge|deport|removal|ice\b|cbp\b|dhs\b|consular|diversity\s*visa|dv\s*lottery|parole|refugee|f-?1\b|opt\b|ead\b|employment\s*authorization|immigration)\b/i;

const BLOCK =
  /\b(credit\s*card|schengen|uk\s*visa|canadian\s*visa|tourist\s*packing|visa\s*gift\s*card|mastercard|visa\s*inc\.?|stock\s*price)\b/i;

const FORM_NOISE =
  /\b(how\s+to\s+change\s+your\s+address|resources\b.*form|form\s+i-\d+\b.*instructions|affidavit of support|contract between sponsor|i-\d+[a-z]?,?\s|alien registration requirement)\b/i;

const EVERGREEN_PAGE =
  /\b(religious worker \(r-1\) resources|adjustment of status filing charts from the visa bulletin)\b/i;

export function isRelevant(title: string, summary = "", url = ""): boolean {
  const text = `${title} ${summary}`;
  if (BLOCK.test(text)) return false;
  if (EVERGREEN_PAGE.test(title)) return false;
  // Drop USCIS form/landing pages that Google resurfaces without being news.
  if (
    FORM_NOISE.test(title) &&
    !/newsroom|alert|announce|guidance|policy memo|final rule|proposed rule|fee/i.test(text)
  ) {
    return false;
  }
  if (/uscis\.gov\/(i-\d+|forms)\b/i.test(url) && !/newsroom|alert|news/i.test(url)) {
    return false;
  }
  return ALLOW.test(text);
}

export function tagItem(title: string, summary = ""): UpdateTag[] {
  const text = `${title} ${summary}`.toLowerCase();
  const tags = new Set<UpdateTag>();

  if (/visa bulletin|priority date|cutoff/.test(text)) tags.add("visa-bulletin");
  if (/h-?1b/.test(text)) tags.add("h1b");
  if (/green\s*card|permanent\s*resident|i-?485|adjustment of status|eb-?[123]/.test(text)) {
    tags.add("green-card");
  }
  if (/uscis|policy|guidance|memo|rule|federal register/.test(text)) tags.add("uscis-policy");
  if (/form i-|revised form|fee/.test(text)) tags.add("forms");
  if (/\btps\b|temporary protected/.test(text)) tags.add("tps");
  if (/travel|consular|visa interview|entry-exit|cbp/.test(text)) tags.add("travel");
  if (tags.size === 0) tags.add("general");

  return [...tags];
}

export function stripHtml(html: string): string {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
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
    // Google News often wraps destinations; keep as-is for click-through.
    return u.toString();
  } catch {
    return url;
  }
}

export function titleKey(title: string): string {
  return title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .slice(0, 120);
}
