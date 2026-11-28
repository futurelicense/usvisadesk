import Parser from "rss-parser";
import type { Connector, FederalRegisterConfig, RssConfig, SourceConfig } from "@/lib/catalog";
import { isLowQuality, normalizeUrl, parseDate, shorten, splitPublisher, stripHtml } from "@/lib/filter";
import { makeId } from "@/lib/ids";
import { fetchWithRetry } from "@/lib/http";
import { assertPublicUrl } from "../net";

/** An item as a connector returns it, before it is stored. */
export interface FetchedItem {
  id: string;
  url: string;
  title: string;
  summary: string;
  publisher: string;
  publishedAt: string;
}

export interface ConnectorInput {
  name: string;
  connector: Connector;
  url: string;
  tier: "official" | "news";
  config: SourceConfig;
}

const MAX_ITEMS = 60;

// Google News gives <source> as the publisher name, e.g. "USCIS (.gov)".
const parser = new Parser<Record<string, unknown>, { source?: string }>({
  customFields: { item: ["source"] },
});

/** Some publishers' feeds contain a bare "&", which isn't valid XML. Escape those before parsing. */
export function escapeStrayAmpersands(xml: string): string {
  return xml.replace(/&(?!(?:[a-zA-Z][a-zA-Z0-9]*|#\d+|#x[0-9a-fA-F]+);)/g, "&amp;");
}

async function fetchRss(input: ConnectorInput, config: RssConfig): Promise<FetchedItem[]> {
  await assertPublicUrl(input.url);
  const res = await fetchWithRetry(input.url, "application/rss+xml, application/atom+xml, application/xml, text/xml, */*");
  // A redirect can land somewhere else, so check where it ended up too.
  if (res.url && res.url !== input.url) await assertPublicUrl(res.url);
  const feed = await parser.parseString(escapeStrayAmpersands(await res.text()));
  // An empty feed means something is wrong upstream; report it rather than "0 items".
  if (feed.items.length === 0) throw new Error("The feed returned no items.");

  const items: FetchedItem[] = [];
  for (const entry of feed.items.slice(0, MAX_ITEMS)) {
    let title = (entry.title || "").trim();
    const url = normalizeUrl(entry.link || entry.guid || "");
    if (!title || !url) continue;

    let publisher = input.name;
    if (config.googleNews) {
      const outlet = typeof entry.source === "string" ? entry.source.trim() : undefined;
      const isGov = /\.gov\)?$/i.test(outlet ?? "");
      if (config.requireGovPublisher && !isGov) continue;
      // In news feeds, .gov results are resurfaced static pages (staff bios, forms);
      // real agency news comes from the agencies' own feeds.
      if (input.tier === "news" && isGov) continue;
      const split = splitPublisher(title, outlet);
      title = split.title;
      if (input.tier === "news" && split.publisher) publisher = split.publisher;
    }

    if (isLowQuality(title, url)) continue;
    const rawSummary = stripHtml(entry.contentSnippet || entry.content || entry.summary || "");
    // Google News "summaries" just repeat the headline and publisher.
    const summary =
      config.googleNews && rawSummary.toLowerCase().startsWith(title.toLowerCase().slice(0, 40))
        ? ""
        : shorten(rawSummary);

    const publishedAt = parseDate(entry.isoDate) ?? parseDate(entry.pubDate);
    if (!publishedAt) continue;
    items.push({ id: makeId(url, title), url, title, summary, publisher, publishedAt });
  }
  return items;
}

interface FederalRegisterDoc {
  title?: string;
  abstract?: string;
  html_url?: string;
  publication_date?: string;
  filed_at?: string;
  type?: string;
  agencies?: { name?: string; raw_name?: string }[];
}

const FR_TYPES = ["RULE", "PRORULE", "NOTICE", "PRESDOCU"];

/** Builds the API URL from the source's settings, so admins never edit query strings. */
export function federalRegisterUrl(config: FederalRegisterConfig): string {
  if (config.mode === "public_inspection") {
    return "https://www.federalregister.gov/api/v1/public-inspection-documents/current.json";
  }
  const q = new URLSearchParams();
  q.set("per_page", String(Math.min(Math.max(config.perPage ?? 25, 1), 100)));
  q.set("order", "newest");
  for (const a of config.agencies ?? []) q.append("conditions[agencies][]", a);
  for (const t of config.types?.length ? config.types : FR_TYPES) q.append("conditions[type][]", t);
  if (config.term) q.set("conditions[term]", config.term);
  for (const f of ["title", "abstract", "html_url", "publication_date", "type", "agencies"]) {
    q.append("fields[]", f);
  }
  return `https://www.federalregister.gov/api/v1/documents.json?${q.toString()}`;
}

async function fetchFederalRegister(input: ConnectorInput, config: FederalRegisterConfig): Promise<FetchedItem[]> {
  const res = await fetchWithRetry(federalRegisterUrl(config), "application/json");
  const data = (await res.json()) as { results?: FederalRegisterDoc[]; errors?: unknown };
  if (data.errors) throw new Error(`The Federal Register rejected the settings: ${JSON.stringify(data.errors).slice(0, 200)}`);
  const preview = config.mode === "public_inspection";
  const wanted = new Set((config.agencies ?? []).map((a) => a.replace(/-/g, " ").toLowerCase()));

  const items: FetchedItem[] = [];
  for (const doc of data.results ?? []) {
    const title = (doc.title || "").trim();
    const url = doc.html_url || "";
    if (!title || !url || isLowQuality(title, url)) continue;

    const agencies = (doc.agencies ?? []).map((a) => a.name || a.raw_name).filter(Boolean) as string[];
    // The public inspection list covers every agency, so narrow it to the configured ones.
    if (preview && wanted.size && !agencies.some((a) => wanted.has(a.replace(/[-.,]/g, " ").replace(/\s+/g, " ").toLowerCase()))) {
      continue;
    }

    const publishedAt =
      (preview ? parseDate(doc.filed_at) : null) ??
      parseDate(doc.publication_date ? `${doc.publication_date}T12:00:00.000Z` : null);
    if (!publishedAt) continue;

    // Prefer the most specific agency (e.g. USCIS over its parent DHS).
    const agency = agencies.find((a) => !/Homeland Security Department|Labor Department/i.test(a)) ?? agencies[0];
    const docType = doc.type ? ` · ${doc.type}` : "";
    items.push({
      id: makeId(url, title),
      url,
      title,
      summary: shorten(stripHtml(doc.abstract || "")),
      publisher: `Federal Register${agency ? ` · ${agency}` : ""}${docType}`,
      publishedAt,
    });
  }
  return items;
}

/** Fetches a source once. Reference links have nothing to fetch. */
export async function fetchSourceItems(input: ConnectorInput): Promise<FetchedItem[]> {
  switch (input.connector) {
    case "rss":
      return fetchRss(input, input.config);
    case "federal_register":
      return fetchFederalRegister(input, input.config);
    case "reference":
      return [];
  }
}

/** "fetch failed" alone says nothing, and connection errors can have an empty message. */
export function describeError(err: unknown): string {
  if (!(err instanceof Error)) return String(err);
  const cause = err.cause as { code?: string; message?: string } | undefined;
  const detail = cause?.code ?? cause?.message;
  return [err.message || err.name, detail].filter(Boolean).join(": ").slice(0, 500);
}
