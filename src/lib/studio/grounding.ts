/**
 * Checks AI output against the source without using AI: every figure, date, and form number
 * in a draft should appear in the text it was drafted from. Anything else is flagged for the
 * person reviewing the draft. A clean result doesn't prove a draft is right, because a real
 * figure can still be used wrongly, so people still approve every post.
 */

const MONTHS = "jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec";
const FULL_MONTH = new RegExp(`\\b(${MONTHS})[a-z]*\\.?(?=\\s+\\d)`, "gi");

function normalize(text: string): string {
  return text
    .toLowerCase()
    .replace(/[“”]/g, '"')
    .replace(/[‘’]/g, "'")
    .replace(/[‐-―]/g, "-")
    .replace(/(\d),(?=\d{3}\b)/g, "$1")
    .replace(FULL_MONTH, "$1")
    .replace(/\s+/g, " ")
    .trim();
}

const hasToken = (source: string, token: string) =>
  new RegExp(`(^|[^a-z0-9.])${token.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}($|[^a-z0-9])`).test(source);

const DATE = new RegExp(`\\b(?:${MONTHS})[a-z]*\\.? \\d{1,2}(?:, \\d{4})?`, "gi");
const FORM = /\b[A-Z]{1,2}-\d+[A-Z]?\b/g;
const NUMBER = /\$?\b\d[\d,]*(?:\.\d+)?%?/g;

/** Returns each figure, date, or form number in the draft that isn't in the source. */
export function findUnverifiedFigures(draftTexts: string[], source: string): string[] {
  const src = normalize(source);
  const flagged = new Set<string>();

  for (const text of draftTexts) {
    for (const match of text.match(DATE) ?? []) {
      const [monthDay, year] = normalize(match).split(",").map((part) => part.trim());
      if (!hasToken(src, monthDay) || (year && !hasToken(src, year))) flagged.add(match);
    }
    for (const match of text.match(FORM) ?? []) {
      if (!hasToken(src, match.toLowerCase())) flagged.add(match);
    }
    // Dates were checked above, so their day and year aren't checked again as plain numbers.
    for (const match of text.replace(DATE, " ").match(NUMBER) ?? []) {
      const digits = match.replace(/[$,%]/g, "");
      // Single digits are usually ordinary words ("3 steps") and are too common to check.
      if (digits.replace(".", "").length < 2) continue;
      if (!hasToken(src, digits)) flagged.add(match);
    }
  }
  return [...flagged];
}

/** True when the quote is really in the source, ignoring case, spacing, and quote styles. */
export function quoteAppearsInSource(quote: string, source: string): boolean {
  const q = normalize(quote);
  return q.length > 0 && normalize(source).includes(q);
}
