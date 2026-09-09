import Parser from "rss-parser";
import { FEED_SOURCES, type FeedSource } from "./sources";
import {
  isRelevant,
  normalizeUrl,
  shorten,
  stripHtml,
  tagItem,
} from "./filter";
import { makeId, mergeItems, readStore, writeStore } from "./store";
import type { UpdateItem, UpdatesStore } from "./types";

const parser = new Parser({
  timeout: 20000,
  headers: {
    "User-Agent": "USVisaDesk/1.0 (+local news aggregator; contact: local)",
    Accept: "application/rss+xml, application/xml, text/xml, */*",
  },
});

interface FederalRegisterDoc {
  title?: string;
  abstract?: string;
  html_url?: string;
  publication_date?: string;
  document_number?: string;
  type?: string;
  agencies?: { name?: string }[];
}

async function fetchRss(source: FeedSource): Promise<UpdateItem[]> {
  const feed = await parser.parseURL(source.url);
  const items: UpdateItem[] = [];

  for (const entry of feed.items.slice(0, 40)) {
    const title = (entry.title || "").trim();
    const url = normalizeUrl(entry.link || entry.guid || "");
    if (!title || !url) continue;

    const summary = shorten(stripHtml(entry.contentSnippet || entry.content || entry.summary || ""));
    if (!isRelevant(title, summary, url)) continue;

    const publishedAt = entry.isoDate
      ? new Date(entry.isoDate).toISOString()
      : entry.pubDate
        ? new Date(entry.pubDate).toISOString()
        : new Date().toISOString();

    if (Number.isNaN(new Date(publishedAt).getTime())) continue;

    items.push({
      id: makeId(url, title),
      title,
      summary,
      url,
      publishedAt,
      sourceName: source.name,
      sourceTier: source.tier,
      tags: tagItem(title, summary),
    });
  }

  return items;
}

async function fetchFederalRegister(source: FeedSource): Promise<UpdateItem[]> {
  const res = await fetch(source.url, {
    headers: { Accept: "application/json", "User-Agent": "USVisaDesk/1.0" },
    next: { revalidate: 0 },
  });
  if (!res.ok) {
    throw new Error(`Federal Register ${res.status}`);
  }

  const data = (await res.json()) as { results?: FederalRegisterDoc[] };
  const items: UpdateItem[] = [];

  for (const doc of data.results || []) {
    const title = (doc.title || "").trim();
    const url = doc.html_url || "";
    if (!title || !url) continue;

    const summary = shorten(stripHtml(doc.abstract || doc.type || ""));
    if (!isRelevant(title, summary, url)) continue;

    const publishedAt = doc.publication_date
      ? new Date(`${doc.publication_date}T12:00:00.000Z`).toISOString()
      : new Date().toISOString();

    const agency = doc.agencies?.[0]?.name;
    items.push({
      id: makeId(url, title),
      title,
      summary,
      url,
      publishedAt,
      sourceName: agency ? `${source.name.replace(/ \(.*\)/, "")} · ${agency}` : source.name,
      sourceTier: "official",
      tags: tagItem(title, summary),
    });
  }

  return items;
}

async function fetchSource(source: FeedSource): Promise<{ items: UpdateItem[]; error?: string }> {
  try {
    const items =
      source.kind === "federal-register"
        ? await fetchFederalRegister(source)
        : await fetchRss(source);
    return { items };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return { items: [], error: `${source.id}: ${message}` };
  }
}

export async function ingestAll(): Promise<{
  store: UpdatesStore;
  errors: string[];
  fetched: number;
}> {
  const results = await Promise.all(FEED_SOURCES.map(fetchSource));
  const incoming = results.flatMap((r) => r.items);
  const errors = results.flatMap((r) => (r.error ? [r.error] : []));

  const existing = await readStore();
  // Keep a rolling 90-day window.
  const cutoff = Date.now() - 90 * 24 * 60 * 60 * 1000;
  const retained = existing.items.filter((i) => new Date(i.publishedAt).getTime() >= cutoff);
  const merged = mergeItems(retained, incoming).slice(0, 200);

  const store: UpdatesStore = {
    lastRefreshedAt: new Date().toISOString(),
    items: merged,
  };
  await writeStore(store);

  return { store, errors, fetched: incoming.length };
}
