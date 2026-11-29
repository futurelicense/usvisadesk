import { promises as fs } from "node:fs";
import path from "node:path";
import { jsonb, sql } from "./db";
import { legacySourceSlug, SEED_NICHES, SEED_SOURCES } from "./seed-data";

/**
 * Seeding only adds what's missing, so it never overwrites changes admins made later.
 */
interface LegacyItem {
  id: string;
  title: string;
  summary?: string;
  url: string;
  publishedAt: string;
  sourceName: string;
  sourceTier: string;
}

export async function seedCatalog() {
  for (const n of SEED_NICHES) {
    await sql`
      insert into niches (slug, name, description, topics, settings)
      values (${n.slug}, ${n.name}, ${n.description}, ${jsonb(n.topics)}, ${jsonb(n.settings)})
      on conflict (slug) do nothing`;
  }
  const niches = new Map(
    (await sql<{ id: string; slug: string }[]>`select id, slug from niches`).map((n) => [n.slug, n.id]),
  );

  let position = 0;
  for (const s of SEED_SOURCES) {
    const [row] = await sql<{ id: string }[]>`
      insert into sources (slug, name, connector, url, tier, refresh_minutes, config, status)
      values (${s.slug}, ${s.name}, ${s.connector}, ${s.url}, ${s.tier}, ${s.refreshMinutes},
              ${jsonb(s.config)}, 'active')
      on conflict (slug) do update set slug = excluded.slug
      returning id`;
    for (const [nicheSlug, filters] of Object.entries(s.niches)) {
      const nicheId = niches.get(nicheSlug);
      if (!nicheId) throw new Error(`Unknown niche ${nicheSlug} for ${s.slug}`);
      await sql`
        insert into source_niches (source_id, niche_id, filters, position)
        values (${row.id}, ${nicheId}, ${jsonb(filters)}, ${position++})
        on conflict do nothing`;
    }
  }
  console.log(`catalog: ${SEED_NICHES.length} niches, ${SEED_SOURCES.length} sources`);
}

/** Brings the cached items from data/updates.json across, keeping their ids. */
export async function importLegacyFeed() {
  const file = path.join(process.cwd(), "data", "updates.json");
  let items: LegacyItem[];
  try {
    items = (JSON.parse(await fs.readFile(file, "utf8")) as { items?: LegacyItem[] }).items ?? [];
  } catch {
    console.log("legacy feed: none found, skipped");
    return;
  }
  const sources = new Map(
    (await sql<{ id: string; slug: string }[]>`select id, slug from sources`).map((s) => [s.slug, s.id]),
  );
  const rows = items
    .map((item) => ({ item, sourceId: sources.get(legacySourceSlug(item.sourceName, item.sourceTier)) }))
    .filter((r): r is { item: LegacyItem; sourceId: string } => Boolean(r.sourceId));
  // One statement per table rather than one per item: much faster over a remote connection.
  const inserted = await sql`
    insert into updates (id, url, title, summary, publisher, published_at)
    select * from unnest(
      ${rows.map((r) => r.item.id)}::text[], ${rows.map((r) => r.item.url)}::text[],
      ${rows.map((r) => r.item.title)}::text[], ${rows.map((r) => r.item.summary ?? "")}::text[],
      ${rows.map((r) => r.item.sourceName)}::text[], ${rows.map((r) => r.item.publishedAt)}::timestamptz[])
    on conflict (id) do nothing
    returning id`;
  await sql`
    insert into update_sources (update_id, source_id)
    select * from unnest(${rows.map((r) => r.item.id)}::text[], ${rows.map((r) => r.sourceId)}::uuid[])
    on conflict do nothing`;
  const imported = inserted.length;
  console.log(`legacy feed: ${imported} new of ${items.length} cached items`);
}

