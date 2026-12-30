import { buildFeed, type AssignmentFilters, type FeedItem, type SourceConfig, type Topic } from "@/lib/catalog";
import { normalizeIndustrySettings, type IndustrySettings } from "@/lib/industry";
import { sql } from "./db";

export interface Niche {
  id: string;
  slug: string;
  name: string;
  description: string;
  topics: Topic[];
  status: "active" | "archived";
  settings: IndustrySettings;
}

const toNiche = (row: Omit<Niche, "settings"> & { settings: unknown }): Niche => ({
  ...row,
  settings: normalizeIndustrySettings(row.settings),
});

export interface NicheSource {
  id: string;
  slug: string;
  name: string;
  connector: string;
  url: string;
  tier: "official" | "news";
  status: string;
  isDefault: boolean;
  filters: AssignmentFilters;
  config: SourceConfig;
  lastSuccessAt: string | null;
  lastError: string | null;
  refreshMinutes: number;
}

export async function listNiches(includeArchived = false): Promise<Niche[]> {
  const rows = await sql<(Omit<Niche, "settings"> & { settings: unknown })[]>`
    select id, slug, name, description, topics, status, settings from niches
     where ${includeArchived} or status = 'active'
     order by name`;
  return rows.map(toNiche);
}

export async function getNiche(id: string): Promise<Niche | null> {
  const [row] = await sql<(Omit<Niche, "settings"> & { settings: unknown })[]>`
    select id, slug, name, description, topics, status, settings from niches where id = ${id}`;
  return row ? toNiche(row) : null;
}

export async function getNicheBySlug(slug: string): Promise<Niche | null> {
  const [row] = await sql<(Omit<Niche, "settings"> & { settings: unknown })[]>`
    select id, slug, name, description, topics, status, settings from niches where slug = ${slug}`;
  return row ? toNiche(row) : null;
}

/** The sources approved for a niche. Draft sources aren't offered to workspaces yet. */
export async function nicheSources(nicheId: string): Promise<NicheSource[]> {
  return sql<NicheSource[]>`
    select s.id, s.slug, s.name, s.connector, s.url, s.tier, s.status, s.config,
           s.refresh_minutes as "refreshMinutes",
           s.last_success_at as "lastSuccessAt", s.last_error as "lastError",
           sn.is_default as "isDefault", sn.filters
      from source_niches sn join sources s on s.id = sn.source_id
     where sn.niche_id = ${nicheId} and s.status <> 'draft'
     order by s.connector = 'reference', s.tier, sn.position, s.name`;
}

export interface FeedOptions {
  /** Limit to these sources, e.g. the ones a workspace follows. */
  sourceIds?: string[];
  sourceId?: string;
  topic?: string;
  from?: string;
  to?: string;
  /** How far back to look when no start date is given. */
  days?: number;
  limit?: number;
}

/** A niche's feed: stored updates from its sources, with its rules applied. */
export async function nicheFeed(niche: Niche, options: FeedOptions = {}): Promise<FeedItem[]> {
  let sources = (await nicheSources(niche.id)).filter((s) => s.connector !== "reference");
  if (options.sourceIds) sources = sources.filter((s) => options.sourceIds!.includes(s.id));
  if (options.sourceId) sources = sources.filter((s) => s.id === options.sourceId);
  if (!sources.length) return [];

  const from = options.from ? new Date(options.from) : new Date(Date.now() - (options.days ?? 90) * 86_400_000);
  // An end date means the whole day.
  const to = options.to ? new Date(new Date(options.to).getTime() + 86_400_000) : new Date(Date.now() + 86_400_000);

  const rows = await sql<
    { id: string; title: string; summary: string; url: string; publisher: string; publishedAt: Date; sourceIds: string[] }[]
  >`
    select u.id, u.title, u.summary, u.url, u.publisher, u.published_at as "publishedAt",
           array_agg(us.source_id::text) as "sourceIds"
      from updates u join update_sources us on us.update_id = u.id
     where us.source_id = any(${sources.map((s) => s.id)}::uuid[])
       and u.published_at >= ${from} and u.published_at < ${to}
     group by u.id
     order by u.published_at desc
     limit 2000`;

  const feed = buildFeed(
    rows.map((r) => ({ ...r, publishedAt: r.publishedAt.toISOString() })),
    sources.map((s) => ({
      sourceId: s.id,
      sourceName: s.name,
      tier: s.tier,
      filters: s.filters ?? {},
      alwaysTopics: s.config?.alwaysTopics ?? [],
    })),
    niche.topics,
  );
  const filtered = options.topic ? feed.filter((i) => i.tags.includes(options.topic!)) : feed;
  return filtered.slice(0, options.limit ?? 500);
}

/** One stored update, for opening a bookmark or draft that has dropped out of the feed window. */
export async function getStoredUpdate(id: string, niche?: Niche): Promise<FeedItem | null> {
  const [row] = await sql<
    { id: string; title: string; summary: string; url: string; publisher: string; publishedAt: Date; tier: string; sources: { id: string; name: string }[] }[]
  >`
    select u.id, u.title, u.summary, u.url, u.publisher, u.published_at as "publishedAt",
           case when bool_or(s.tier = 'official') then 'official' else 'news' end as tier,
           json_agg(json_build_object('id', s.id, 'name', s.name)) as sources
      from updates u join update_sources us on us.update_id = u.id join sources s on s.id = us.source_id
     where u.id = ${id}
     group by u.id`;
  if (!row) return null;
  const tags = niche
    ? (await import("@/lib/catalog")).topicsFor(row, niche.topics)
    : ["general"];
  return {
    id: row.id,
    title: row.title,
    summary: row.summary,
    url: row.url,
    publishedAt: row.publishedAt.toISOString(),
    sourceName: row.publisher,
    sourceTier: row.tier === "official" ? "official" : "news",
    tags,
    sources: row.sources,
  };
}

/**
 * Sources whose coverage is behind: the last refresh failed, or no success for three
 * intervals. The feed shows these so readers know what may be missing.
 */
export async function staleSources(sourceIds: string[]): Promise<{ name: string; lastSuccessAt: string | null; lastError: string | null }[]> {
  if (!sourceIds.length) return [];
  return sql`
    select name, last_success_at as "lastSuccessAt", last_error as "lastError" from sources
     where id = any(${sourceIds}::uuid[]) and connector <> 'reference' and status = 'active'
       and (last_error is not null
            or last_success_at is null
            or last_success_at < now() - make_interval(mins => refresh_minutes * 3))
     order by name`;
}

/** Public numbers for the landing page: what the platform is watching right now. */
export async function platformStats(): Promise<{ week: number; sources: number; official: number }> {
  const [row] = await sql<{ week: number; sources: number; official: number }[]>`
    select
      (select count(*)::int from updates where published_at > now() - interval '7 days') as week,
      (select count(*)::int from sources where status = 'active') as sources,
      (select count(*)::int from sources where status = 'active' and tier = 'official') as official
  `;
  return row ?? { week: 0, sources: 0, official: 0 };
}
