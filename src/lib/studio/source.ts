import { stripHtml } from "../filter";
import { fetchWithRetry } from "../http";

export const MAX_SOURCE_CHARS = 60_000;
export const MIN_SOURCE_CHARS = 200;
const MAX_DOWNLOAD_CHARS = 3_000_000;

export interface SourceText {
  text: string;
  /** The source was longer than we send, so the draft covers only the first part. */
  truncated: boolean;
}

/** Google News links are redirects with no article text, so those items need pasted text. */
export function canFetchSource(url: string): boolean {
  try {
    const { protocol, hostname } = new URL(url);
    return (
      protocol === "https:" &&
      (/(^|\.)[a-z0-9-]+\.gov$/i.test(hostname) || /(^|\.)(npr\.org|scotusblog\.com)$/i.test(hostname))
    );
  } catch {
    return false;
  }
}

/** Prefers the page's main content so menus and footers don't reach the model. */
export function extractMainText(html: string): string {
  const main =
    html.match(/<main[\s>][\s\S]*<\/main>/i)?.[0] ??
    html.match(/<article[\s>][\s\S]*<\/article>/i)?.[0] ??
    html.match(/<body[\s>][\s\S]*<\/body>/i)?.[0] ??
    html;
  return stripHtml(main.replace(/<(nav|header|footer|aside|noscript|svg)[\s>][\s\S]*?<\/\1>/gi, " "));
}

export function limitSource(text: string): SourceText {
  return text.length > MAX_SOURCE_CHARS
    ? { text: text.slice(0, MAX_SOURCE_CHARS), truncated: true }
    : { text, truncated: false };
}

/** Federal Register web pages can return a stub to scripts, but the API has the full text. */
async function fetchFederalRegisterText(url: string): Promise<string | null> {
  const number = url.match(/federalregister\.gov\/documents\/\d{4}\/\d{2}\/\d{2}\/([\w-]+)/i)?.[1];
  const inspection = url.match(/federalregister\.gov\/public-inspection\/([\w-]+)/i)?.[1];
  if (inspection) {
    const res = await fetchWithRetry(
      `https://www.federalregister.gov/api/v1/public-inspection-documents/${inspection}.json`,
      "application/json",
    );
    const doc = (await res.json()) as { raw_text_url?: string };
    if (!doc.raw_text_url) return null;
    return (await (await fetchWithRetry(doc.raw_text_url, "text/plain", { truncate: true })).text()).trim();
  }
  if (!number) return null;

  const res = await fetchWithRetry(
    `https://www.federalregister.gov/api/v1/documents/${number}.json?fields[]=raw_text_url&fields[]=abstract`,
    "application/json",
  );
  const doc = (await res.json()) as { raw_text_url?: string; abstract?: string };
  if (doc.raw_text_url) {
    const raw = await fetchWithRetry(doc.raw_text_url, "text/plain, text/html", { truncate: true });
    return stripHtml((await raw.text()).slice(0, MAX_DOWNLOAD_CHARS));
  }
  return doc.abstract ? stripHtml(doc.abstract) : null;
}

/** Returns the page's text, or null when there isn't enough to draft from. */
export async function loadSource(url: string): Promise<SourceText | null> {
  if (!canFetchSource(url)) return null;
  const item = { url };

  let text: string | null;
  if (/(^|\.)federalregister\.gov$/i.test(new URL(item.url).hostname)) {
    text = await fetchFederalRegisterText(item.url);
  } else {
    const res = await fetchWithRetry(item.url, "text/html, application/xhtml+xml", { truncate: true });
    if (!canFetchSource(res.url)) return null; // Redirected somewhere we don't read from.
    if (!/html|text\/plain/i.test(res.headers.get("content-type") ?? "")) return null;
    text = extractMainText((await res.text()).slice(0, MAX_DOWNLOAD_CHARS));
  }
  return text && text.length >= MIN_SOURCE_CHARS ? limitSource(text) : null;
}
