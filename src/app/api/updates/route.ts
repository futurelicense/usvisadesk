import { NextResponse } from "next/server";
import { sql } from "@/server/db";
import { getNicheBySlug, nicheFeed, nicheSources } from "@/server/feed";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** Kept for existing integrations: the public immigration feed as JSON (?tier=official|news). */
export async function GET(request: Request) {
  const tier = new URL(request.url).searchParams.get("tier");
  const niche = await getNicheBySlug("immigration");
  if (!niche) return NextResponse.json({ lastRefreshedAt: null, count: 0, items: [] });
  const defaults = (await nicheSources(niche.id)).filter((s) => s.isDefault).map((s) => s.id);
  const feed = await nicheFeed(niche, { sourceIds: defaults, limit: 300 });
  const items = (tier === "official" || tier === "news" ? feed.filter((i) => i.sourceTier === tier) : feed).map((i) => ({
    id: i.id,
    title: i.title,
    summary: i.summary,
    url: i.url,
    publishedAt: i.publishedAt,
    sourceName: i.sourceName,
    sourceTier: i.sourceTier,
    tags: i.tags,
  }));
  const [{ last }] = await sql<{ last: Date | null }[]>`
    select max(last_success_at) as last from sources where status = 'active' and connector <> 'reference'`;
  return NextResponse.json({ lastRefreshedAt: last?.toISOString() ?? null, count: items.length, items });
}
