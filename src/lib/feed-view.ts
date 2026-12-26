import { normalizeForMatch, type FeedItem } from "./catalog";

/** How the Updates page is filtered, read from the URL so every view can be linked and shared. */
export interface FeedView {
  /** The lane (industry slug). Empty means the workspace's primary industry. */
  lane?: string;
  tier?: "official" | "news";
  topic?: string;
  source?: string;
  q?: string;
  range: "today" | "7d" | "30d" | "90d";
  limit: number;
}

export const RANGES: { id: FeedView["range"]; label: string; days: number }[] = [
  { id: "today", label: "Today", days: 1 },
  { id: "7d", label: "7 days", days: 7 },
  { id: "30d", label: "30 days", days: 30 },
  { id: "90d", label: "90 days", days: 90 },
];

export const PAGE_SIZE = 40;
const MAX_LIMIT = 400;
const TIME_ZONE = "America/New_York";

type Params = Record<string, string | string[] | undefined>;
const one = (v: string | string[] | undefined) => (typeof v === "string" ? v : undefined);

export function readFeedView(params: Params, valid: { topics: string[]; sources: string[]; lane?: string }): FeedView {
  const tier = one(params.tier);
  const range = one(params.range);
  const limit = Number(one(params.limit));
  const topic = one(params.topic);
  const source = one(params.source);
  return {
    lane: valid.lane,
    tier: tier === "official" || tier === "news" ? tier : undefined,
    topic: topic && (valid.topics.includes(topic) || topic === "general") ? topic : undefined,
    source: source && valid.sources.includes(source) ? source : undefined,
    q: one(params.q)?.trim().slice(0, 100) || undefined,
    range: RANGES.some((r) => r.id === range) ? (range as FeedView["range"]) : "90d",
    limit: Number.isInteger(limit) && limit >= PAGE_SIZE ? Math.min(limit, MAX_LIMIT) : PAGE_SIZE,
  };
}

/** A link to the same view with some settings changed. Changing a filter starts the list over. */
export function viewHref(view: FeedView, changes: Partial<Record<keyof FeedView, string | number | undefined>>): string {
  const next: Record<string, string | number | undefined> = { ...view, ...changes };
  if (!("limit" in changes)) next.limit = undefined;
  const q = new URLSearchParams();
  // A new lane has its own topics and sources, so those filters don't carry over.
  if ("lane" in changes && changes.lane !== view.lane) {
    next.topic = undefined;
    next.source = undefined;
  }
  for (const key of ["lane", "tier", "topic", "source", "q", "range", "limit"] as const) {
    const value = next[key];
    if (value === undefined || value === "") continue;
    if (key === "range" && value === "90d") continue;
    if (key === "limit" && value === PAGE_SIZE) continue;
    q.set(key, String(value));
  }
  const query = q.toString();
  return query ? `/updates?${query}` : "/updates";
}

function inRange(item: FeedItem, range: FeedView["range"], now: Date): boolean {
  if (range === "today") return dayKey(item.publishedAt) === dayKey(now.toISOString());
  const days = RANGES.find((r) => r.id === range)!.days;
  return new Date(item.publishedAt).getTime() >= now.getTime() - days * 86_400_000;
}

function matchesQuery(item: FeedItem, q: string): boolean {
  const text = normalizeForMatch(`${item.title} ${item.summary} ${item.sourceName}`);
  return normalizeForMatch(q)
    .split(/\s+/)
    .filter(Boolean)
    .every((word) => text.includes(word));
}

type Dimension = "tier" | "topic" | "source";

/** Applies the view's filters, optionally leaving one out (to count the options for that filter). */
export function applyView(items: FeedItem[], view: FeedView, now = new Date(), except?: Dimension): FeedItem[] {
  return items.filter(
    (i) =>
      inRange(i, view.range, now) &&
      (!view.q || matchesQuery(i, view.q)) &&
      (except === "tier" || !view.tier || i.sourceTier === view.tier) &&
      (except === "topic" || !view.topic || i.tags.includes(view.topic)) &&
      (except === "source" || !view.source || i.sources.some((s) => s.id === view.source)),
  );
}

export function countBy(items: FeedItem[], key: (item: FeedItem) => string[]): Map<string, number> {
  const counts = new Map<string, number>();
  for (const item of items) for (const k of key(item)) counts.set(k, (counts.get(k) ?? 0) + 1);
  return counts;
}

export function dayKey(iso: string): string {
  return new Date(iso).toLocaleDateString("en-CA", { timeZone: TIME_ZONE });
}

/** Groups items by day, labeled Today, Yesterday, or the date. */
export function groupByDay(items: FeedItem[], now = new Date()): { key: string; label: string; items: FeedItem[] }[] {
  const today = dayKey(now.toISOString());
  const yesterday = dayKey(new Date(now.getTime() - 86_400_000).toISOString());
  const groups: { key: string; label: string; items: FeedItem[] }[] = [];
  for (const item of items) {
    const key = dayKey(item.publishedAt);
    let group = groups.at(-1);
    if (!group || group.key !== key) {
      const label =
        key === today
          ? "Today"
          : key === yesterday
            ? "Yesterday"
            : new Date(item.publishedAt).toLocaleDateString("en-US", { weekday: "long", month: "short", day: "numeric", timeZone: TIME_ZONE });
      group = { key, label, items: [] };
      groups.push(group);
    }
    group.items.push(item);
  }
  return groups;
}

export function timeAgo(iso: string, now = new Date()): string {
  const minutes = Math.round((now.getTime() - new Date(iso).getTime()) / 60_000);
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.round(hours / 24);
  return days === 1 ? "yesterday" : `${days} days ago`;
}

/** Two letters for a source's avatar, e.g. "USCIS Alerts" -> "UA", "Variety" -> "VA". */
export function initials(name: string): string {
  const words = name.replace(/^Federal Register\s*·\s*/i, "Federal Register ").split(/[\s·]+/).filter((w) => /[A-Za-z0-9]/.test(w));
  // Publisher names in other scripts have no Latin words; use their first character.
  if (!words.length) return Array.from(name.trim())[0] ?? "?";
  if (words.length === 1) return words[0].slice(0, 2).toUpperCase();
  return (words[0][0] + words[1][0]).toUpperCase();
}
