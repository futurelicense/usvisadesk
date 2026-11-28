import { titleKey } from "./filter";
import type { SourceTier, UpdateItem } from "./types";

export type Connector = "rss" | "federal_register" | "reference";
export type SourceStatus = "draft" | "active" | "paused";

export interface RssConfig {
  /** Google News search feed: titles end in " - Publisher" and links are redirects. */
  googleNews?: boolean;
  /** Google News only: keep items whose publisher is a .gov site. */
  requireGovPublisher?: boolean;
  /** Topics added to every item from this source, e.g. "enforcement" for ICE. */
  alwaysTopics?: string[];
}

export interface FederalRegisterConfig {
  mode?: "documents" | "public_inspection";
  agencies?: string[];
  /** Federal Register search syntax: use | for OR, quotes for phrases. */
  term?: string;
  types?: string[];
  perPage?: number;
  alwaysTopics?: string[];
}

export type SourceConfig = RssConfig & FederalRegisterConfig;

/** Stored per source-to-niche assignment, so one feed can serve niches differently. */
export interface AssignmentFilters {
  /** Keep an item when any of these appears. Empty keeps everything. */
  include?: string[];
  /** Where include is matched. Title-only suits broad feeds such as a whole agency newsroom. */
  includeIn?: "text" | "title";
  /** Drop an item when any of these appears in its title or summary. */
  exclude?: string[];
  /** Keep only items tagged with one of these niche topics. */
  topics?: string[];
  /** Keep only items mentioning one of these places. */
  locations?: string[];
}

export interface Topic {
  slug: string;
  label: string;
  keywords: string[];
  /** Match the title only, for topics whose words appear in passing in summaries. */
  titleOnly?: boolean;
}

/** An item as it is stored, before niche rules are applied. */
export interface StoredUpdate {
  id: string;
  title: string;
  summary: string;
  url: string;
  publishedAt: string;
  publisher: string;
}

export interface AssignmentForMatch {
  sourceId: string;
  sourceName: string;
  tier: SourceTier;
  filters: AssignmentFilters;
  alwaysTopics: string[];
}

export interface FeedItem extends UpdateItem {
  sources: { id: string; name: string }[];
}

// Keywords -----------------------------------------------------------------

/** Lowercase and drop hyphens, so "H-1B", "H1B" and "h-1b" all compare equal. */
export function normalizeForMatch(text: string): string {
  return text
    .toLowerCase()
    .replace(/[‐-―-]/g, "")
    .replace(/[“”]/g, '"')
    .replace(/[‘’]/g, "'");
}

const escapeRegex = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * Keyword rules, written for admins:
 * - Matching is case-insensitive and ignores hyphens ("H-1B" matches "h1b").
 * - A trailing * matches any ending ("deport*" matches "deportation").
 * - A short all-caps word matches only in capitals, so "ICE" doesn't match "ice".
 */
export function compileKeyword(keyword: string): ((raw: string, normalized: string) => boolean) | null {
  const k = keyword.trim();
  if (!k) return null;
  if (/^[A-Z0-9]{2,6}$/.test(k) && /[A-Z]/.test(k)) {
    const re = new RegExp(`(?<![A-Za-z0-9])${escapeRegex(k)}(?![A-Za-z0-9])`);
    return (raw) => re.test(raw);
  }
  const wildcard = k.endsWith("*");
  const body = normalizeForMatch(wildcard ? k.slice(0, -1) : k)
    .trim()
    .split(/\s+/)
    .map(escapeRegex)
    .join("\\s+");
  if (!body) return null;
  const re = new RegExp(`(?<![a-z0-9])${body}${wildcard ? "[a-z0-9]*" : ""}(?![a-z0-9])`);
  return (_raw, normalized) => re.test(normalized);
}

const compiled = new Map<string, ReturnType<typeof compileKeyword>>();

export function matchesAny(text: string, keywords: string[] | undefined): boolean {
  if (!keywords?.length) return false;
  const normalized = normalizeForMatch(text);
  return keywords.some((k) => {
    if (!compiled.has(k)) compiled.set(k, compileKeyword(k));
    return compiled.get(k)?.(text, normalized) ?? false;
  });
}

/** Parses a comma- or newline-separated admin field into keywords. */
export function parseKeywordList(value: string): string[] {
  return [...new Set(value.split(/[\n,]/).map((k) => k.trim()).filter(Boolean))];
}

// Topics and filters -------------------------------------------------------

export function topicsFor(item: Pick<StoredUpdate, "title" | "summary">, topics: Topic[], always: string[] = []): string[] {
  const found = new Set(always);
  for (const topic of topics) {
    const text = topic.titleOnly ? item.title : `${item.title} ${item.summary}`;
    if (matchesAny(text, topic.keywords)) found.add(topic.slug);
  }
  if (found.size === 0) found.add("general");
  return [...found];
}

export function passesFilters(
  item: Pick<StoredUpdate, "title" | "summary">,
  filters: AssignmentFilters,
  itemTopics: string[],
): boolean {
  const text = `${item.title} ${item.summary}`;
  if (filters.include?.length && !matchesAny(filters.includeIn === "title" ? item.title : text, filters.include)) {
    return false;
  }
  if (matchesAny(text, filters.exclude)) return false;
  if (filters.topics?.length && !filters.topics.some((t) => itemTopics.includes(t))) return false;
  if (filters.locations?.length && !matchesAny(text, filters.locations)) return false;
  return true;
}

/**
 * Applies a niche's rules to stored updates. An update belongs to the niche when at least
 * one of the sources it came from is assigned to the niche and that assignment's filters pass.
 */
export function buildFeed(
  updates: (StoredUpdate & { sourceIds: string[] })[],
  assignments: AssignmentForMatch[],
  topics: Topic[],
): FeedItem[] {
  const bySource = new Map(assignments.map((a) => [a.sourceId, a]));
  const items: FeedItem[] = [];

  for (const update of updates) {
    const matched = update.sourceIds.map((id) => bySource.get(id)).filter((a): a is AssignmentForMatch => !!a);
    const always = [...new Set(matched.flatMap((a) => a.alwaysTopics))];
    const itemTopics = topicsFor(update, topics, always);
    const passing = matched.filter((a) => passesFilters(update, a.filters, itemTopics));
    if (!passing.length) continue;

    items.push({
      id: update.id,
      title: update.title,
      summary: update.summary,
      url: update.url,
      publishedAt: update.publishedAt,
      sourceName: update.publisher,
      sourceTier: passing.some((a) => a.tier === "official") ? "official" : "news",
      tags: itemTopics,
      sources: passing.map((a) => ({ id: a.sourceId, name: a.sourceName })),
    });
  }
  return dedupeStories(items);
}

// Duplicates ----------------------------------------------------------------

const DUP_WINDOW_MS = 3 * 24 * 60 * 60 * 1000;

function rank(item: UpdateItem): number {
  // Official beats news; a direct link beats a Google News redirect.
  return (item.sourceTier === "official" ? 2 : 0) + (item.url.includes("news.google.com") ? 0 : 1);
}

const byNewest = (a: UpdateItem, b: UpdateItem) =>
  new Date(b.publishedAt).getTime() - new Date(a.publishedAt).getTime();

/** The same story often arrives from several URLs. Keeps the best copy within a few days. */
export function dedupeStories<T extends UpdateItem>(items: T[]): T[] {
  const kept: T[] = [];
  const byTitle = new Map<string, number[]>();
  for (const item of [...items].sort(byNewest)) {
    const key = titleKey(item.title);
    const t = new Date(item.publishedAt).getTime();
    const matches = byTitle.get(key) ?? [];
    const dupIdx = matches.find((i) => Math.abs(new Date(kept[i].publishedAt).getTime() - t) <= DUP_WINDOW_MS);
    if (dupIdx === undefined) {
      byTitle.set(key, [...matches, kept.length]);
      kept.push(item);
    } else if (rank(item) > rank(kept[dupIdx])) {
      kept[dupIdx] = item;
    }
  }
  return kept.sort(byNewest);
}
