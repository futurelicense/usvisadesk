import type { Connector, SourceConfig } from "@/lib/catalog";
import { describeError, fetchSourceItems, type FetchedItem } from "../connectors";
import { sql } from "../db";

export type RunTrigger = "schedule" | "manual" | "cli";

interface SourceRow {
  id: string;
  slug: string;
  name: string;
  connector: Connector;
  url: string;
  tier: "official" | "news";
  config: SourceConfig;
  refresh_minutes: number;
}

export interface RunResult {
  sourceId: string;
  slug: string;
  status: "success" | "failed" | "skipped";
  fetched: number;
  newItems: number;
  error?: string;
}

/** How long a claim lasts. A crashed run frees the source after this. */
const LEASE_MINUTES = 10;
/** After a failure, try again sooner than the normal interval, but not in a tight loop. */
const RETRY_MINUTES = 15;

/**
 * Claims a source for one refresh. The single UPDATE is atomic, so when two workers race
 * only one gets the row back; the other skips it. That is what prevents overlapping fetches.
 */
async function claim(sourceId: string, dueOnly: boolean): Promise<SourceRow | null> {
  const [row] = await sql<SourceRow[]>`
    update sources
       set locked_until = now() + make_interval(mins => ${LEASE_MINUTES}),
           last_attempt_at = now()
     where id = ${sourceId}
       and status = 'active'
       and (not ${dueOnly} or next_run_at is null or next_run_at <= now())
       and connector <> 'reference'
       and (locked_until is null or locked_until < now())
    returning id, slug, name, connector, url, tier, config, refresh_minutes`;
  return row ?? null;
}

/**
 * Stores fetched items. Upserts keyed by update id make a retried run safe: it rewrites the
 * same rows instead of adding copies. Returns how many items were new for this source.
 */
async function store(sourceId: string, items: FetchedItem[]): Promise<{ newItems: number; latest: string | null }> {
  if (!items.length) return { newItems: 0, latest: null };
  return sql.begin(async (tx) => {
    for (const item of items) {
      await tx`
        insert into updates (id, url, title, summary, publisher, published_at)
        values (${item.id}, ${item.url}, ${item.title}, ${item.summary}, ${item.publisher}, ${item.publishedAt})
        on conflict (id) do update
          set summary = case when excluded.summary <> '' then excluded.summary else updates.summary end,
              updated_at = now()`;
    }
    const linked = await tx<{ update_id: string }[]>`
      insert into update_sources (update_id, source_id)
      select id, ${sourceId}::uuid from unnest(${items.map((i) => i.id)}::text[]) as id
      on conflict do nothing
      returning update_id`;
    const latest = items.reduce((max, i) => (i.publishedAt > max ? i.publishedAt : max), items[0].publishedAt);
    return { newItems: linked.length, latest };
  });
}

/** Refreshes one source if no other run holds it. */
export async function refreshSource(sourceId: string, trigger: RunTrigger, options: { dueOnly?: boolean } = {}): Promise<RunResult> {
  const source = await claim(sourceId, options.dueOnly ?? trigger === "schedule");
  if (!source) return { sourceId, slug: "", status: "skipped", fetched: 0, newItems: 0 };

  const [run] = await sql<{ id: number }[]>`
    insert into refresh_runs (source_id, trigger, status) values (${source.id}, ${trigger}, 'running') returning id`;

  try {
    const items = await fetchSourceItems(source);
    const { newItems, latest } = await store(source.id, items);
    await sql`
      update sources
         set last_success_at = now(),
             latest_item_at = greatest(latest_item_at, ${latest}::timestamptz),
             last_new_items = ${newItems},
             last_error = null,
             next_run_at = now() + make_interval(mins => refresh_minutes),
             locked_until = null
       where id = ${source.id}`;
    await sql`
      update refresh_runs
         set status = 'success', finished_at = now(), fetched = ${items.length}, new_items = ${newItems}
       where id = ${run.id}`;
    return { sourceId: source.id, slug: source.slug, status: "success", fetched: items.length, newItems };
  } catch (err) {
    // Stored items are left alone, so the feed keeps working from what it already has.
    const error = describeError(err);
    await sql`
      update sources
         set last_error = ${error},
             next_run_at = now() + make_interval(mins => least(refresh_minutes, ${RETRY_MINUTES})),
             locked_until = null
       where id = ${source.id}`;
    await sql`
      update refresh_runs set status = 'failed', finished_at = now(), error = ${error} where id = ${run.id}`;
    return { sourceId: source.id, slug: source.slug, status: "failed", fetched: 0, newItems: 0, error };
  }
}

/**
 * Refreshes every active source whose interval has passed, one at a time: opening many
 * connections at once fails on slow networks and is harder on the publishers.
 */
export async function runDueSources(trigger: RunTrigger = "schedule", options: { all?: boolean } = {}): Promise<RunResult[]> {
  const due = await sql<{ id: string }[]>`
    select id from sources
     where status = 'active' and connector <> 'reference'
       and (${options.all ?? false} or next_run_at is null or next_run_at <= now())
     order by next_run_at nulls first, name`;
  const results: RunResult[] = [];
  for (const { id } of due) results.push(await refreshSource(id, trigger, { dueOnly: !options.all }));
  return results;
}
