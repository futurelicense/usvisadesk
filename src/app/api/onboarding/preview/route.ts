import { NextResponse } from "next/server";
import { getCurrentUser } from "@/server/auth";
import { getNiche, nicheFeed, nicheSources } from "@/server/feed";

export const dynamic = "force-dynamic";

/**
 * Recent headlines from an industry's sources, for the setup preview. Signed-in users only.
 * Each item lists its sources, so the page can filter by the boxes the user ticks.
 */
export async function GET(request: Request) {
  if (!(await getCurrentUser())) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  const id = new URL(request.url).searchParams.get("niche") ?? "";
  const niche = /^[0-9a-f-]{36}$/i.test(id) ? await getNiche(id) : null;
  if (!niche || niche.status !== "active") return NextResponse.json({ error: "Industry not found." }, { status: 404 });

  const sourceIds = (await nicheSources(niche.id)).filter((s) => s.connector !== "reference").map((s) => s.id);
  const items = await nicheFeed(niche, { sourceIds, days: 30, limit: 40 });
  return NextResponse.json({
    items: items.map((i) => ({
      id: i.id,
      title: i.title,
      summary: i.summary,
      url: i.url,
      publishedAt: i.publishedAt,
      sourceName: i.sourceName,
      sourceTier: i.sourceTier,
      tags: i.tags,
      sourceIds: i.sources.map((s) => s.id),
    })),
  });
}
