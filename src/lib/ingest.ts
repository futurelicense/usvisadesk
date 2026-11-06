import dns from "node:dns";
import net from "node:net";
import Parser from "rss-parser";
import { FEED_SOURCES, type FeedSource } from "./sources";
import {
  isRelevant,
  normalizeUrl,
  parseDate,
  shorten,
  splitPublisher,
  stripHtml,
  tagItem,
} from "./filter";
import { makeId, mergeItems, readStore, writeStore } from "./store";
import type { UpdateItem, UpdatesStore } from "./types";

const USER_AGENT = "USVisaDesk/1.1 (visa and green card news aggregator)";
const RETENTION_DAYS = 90;
const MAX_ITEMS = 300;

const FETCH_TIMEOUT_MS = 30_000;
const RETRY_DELAY_MS = 2_000;

// Node's connection racing gives each address only 250ms. Agency CDNs can take several
// seconds to connect, so on networks without IPv6 every attempt fails with an empty
// ETIMEDOUT. Try IPv4 first and let the request timeout below decide instead.
dns.setDefaultResultOrder("ipv4first");
net.setDefaultAutoSelectFamily(false);

// Google News gives <source> as the publisher name, e.g. "USCIS (.gov)".
const parser = new Parser<Record<string, unknown>, { source?: string }>({
  customFields: { item: ["source"] },
});

async function fetchOnce(url: string, accept: string): Promise<Response> {
  const res = await fetch(url, {
    headers: { Accept: accept, "User-Agent": USER_AGENT },
    cache: "no-store",
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res;
}

async function fetchWithRetry(url: string, accept: string): Promise<Response> {
  try {
    return await fetchOnce(url, accept);
  } catch {
    await new Promise((resolve) => setTimeout(resolve, RETRY_DELAY_MS));
    return fetchOnce(url, accept);
  }
}

interface FederalRegisterDoc {
  title?: string;
  abstract?: string;
  html_url?: string;
  publication_date?: string;
  type?: string;
  agencies?: { name?: string; raw_name?: string }[];
}

async function fetchRss(source: FeedSource): Promise<UpdateItem[]> {
  const res = await fetchWithRetry(source.url, "application/rss+xml, application/xml, text/xml, */*");
  const feed = await parser.parseString(await res.text());
  // An empty feed means something is wrong upstream; report it rather than "0 items".
  if (feed.items.length === 0) throw new Error("feed returned no items");
  const items: UpdateItem[] = [];

  for (const entry of feed.items.slice(0, 60)) {
    let title = (entry.title || "").trim();
    const url = normalizeUrl(entry.link || entry.guid || "");
    if (!title || !url) continue;

    if (source.requireTitle && !source.requireTitle.test(title)) continue;

    let sourceName = source.name;
    if (source.kind === "google-news") {
      const publisher = typeof entry.source === "string" ? entry.source.trim() : undefined;
      const isGov = /\.gov\)?$/i.test(publisher ?? "");
      if (source.requireGovPublisher && !isGov) continue;
      // In the news section .gov results are resurfaced static pages (staff bios, forms);
      // real agency news already comes from the official feeds.
      if (source.tier === "news" && isGov) continue;
      const split = splitPublisher(title, publisher);
      title = split.title;
      if (source.tier === "news" && split.publisher) sourceName = split.publisher;
    }

    const rawSummary = stripHtml(entry.contentSnippet || entry.content || entry.summary || "");
    // Google News "summaries" just repeat the headline and publisher.
    const summary =
      source.kind === "google-news" &&
      rawSummary.toLowerCase().startsWith(title.toLowerCase().slice(0, 40))
        ? ""
        : shorten(rawSummary);

    if (!isRelevant(title, summary, url, source.trusted)) continue;

    const publishedAt = parseDate(entry.isoDate) ?? parseDate(entry.pubDate);
    if (!publishedAt) continue;

    items.push({
      id: makeId(url, title),
      title,
      summary,
      url,
      publishedAt,
      sourceName,
      sourceTier: source.tier,
      tags: tagItem(title, summary),
    });
  }

  return items;
}

async function fetchFederalRegister(source: FeedSource): Promise<UpdateItem[]> {
  const res = await fetchWithRetry(source.url, "application/json");
  const data = (await res.json()) as { results?: FederalRegisterDoc[] };
  const items: UpdateItem[] = [];

  for (const doc of data.results || []) {
    const title = (doc.title || "").trim();
    const url = doc.html_url || "";
    if (!title || !url) continue;

    const summary = shorten(stripHtml(doc.abstract || ""));
    if (!isRelevant(title, summary, url, source.trusted)) continue;

    const publishedAt = parseDate(
      doc.publication_date ? `${doc.publication_date}T12:00:00.000Z` : null,
    );
    if (!publishedAt) continue;

    // Prefer the most specific agency (e.g. USCIS over its parent DHS).
    const agencies = (doc.agencies || [])
      .map((a) => a.name || a.raw_name)
      .filter(Boolean) as string[];
    const agency = agencies.find((a) => !/Homeland Security Department/i.test(a)) ?? agencies[0];
    const docType = doc.type ? ` · ${doc.type}` : "";

    items.push({
      id: makeId(url, title),
      title,
      summary,
      url,
      publishedAt,
      sourceName: `${source.name}${agency ? ` · ${agency}` : ""}${docType}`,
      sourceTier: "official",
      tags: tagItem(title, `${summary} federal register`),
    });
  }

  return items;
}

export interface SourceResult {
  id: string;
  count: number;
  error?: string;
}

/** "fetch failed" alone says nothing, and connection errors can have an empty message. */
function describeError(err: unknown): string {
  if (!(err instanceof Error)) return String(err);
  const cause = err.cause as { code?: string; message?: string } | undefined;
  const detail = cause?.code ?? cause?.message;
  return [err.message || err.name, detail].filter(Boolean).join(": ");
}

async function fetchSource(
  source: FeedSource,
): Promise<{ items: UpdateItem[]; result: SourceResult }> {
  try {
    const items =
      source.kind === "federal-register"
        ? await fetchFederalRegister(source)
        : await fetchRss(source);
    return { items, result: { id: source.id, count: items.length } };
  } catch (err) {
    return { items: [], result: { id: source.id, count: 0, error: describeError(err) } };
  }
}

export interface IngestResult {
  store: UpdatesStore;
  sources: SourceResult[];
  errors: string[];
  fetched: number;
}

async function runIngest(): Promise<IngestResult> {
  // One at a time: opening many connections at once fails on slow networks.
  const results: Awaited<ReturnType<typeof fetchSource>>[] = [];
  for (const source of FEED_SOURCES) results.push(await fetchSource(source));
  const incoming = results.flatMap((r) => r.items);
  const sources = results.map((r) => r.result);
  const errors = sources.flatMap((s) => (s.error ? [`${s.id}: ${s.error}`] : []));

  if (errors.length === FEED_SOURCES.length) {
    throw new Error(`All sources failed: ${errors.join("; ")}`);
  }

  const existing = await readStore();
  const cutoff = Date.now() - RETENTION_DAYS * 24 * 60 * 60 * 1000;
  const inWindow = (i: UpdateItem) => new Date(i.publishedAt).getTime() >= cutoff;
  // Re-check cached items against the current rules so filter fixes clean the cache too.
  const retained = existing.items.filter(
    (i) => inWindow(i) && isRelevant(i.title, i.summary, i.url, i.sourceTier === "official"),
  );
  const merged = mergeItems(retained, incoming.filter(inWindow)).slice(0, MAX_ITEMS);

  const store: UpdatesStore = { lastRefreshedAt: new Date().toISOString(), items: merged };
  await writeStore(store);

  return { store, sources, errors, fetched: incoming.length };
}

// Held on globalThis because Next can bundle pages and route handlers as separate
// module instances, which would each get their own module-level variable.
const shared = globalThis as typeof globalThis & { __usvisaIngest?: Promise<IngestResult> | null };

/** Single-flight: concurrent callers share one ingest instead of racing on the file. */
export function ingestAll(): Promise<IngestResult> {
  if (!shared.__usvisaIngest) {
    shared.__usvisaIngest = runIngest().finally(() => {
      shared.__usvisaIngest = null;
    });
  }
  return shared.__usvisaIngest;
}
