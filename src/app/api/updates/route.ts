import { NextResponse } from "next/server";
import { readStore } from "@/lib/store";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const tier = searchParams.get("tier");
  const store = await readStore();

  const items =
    tier === "official" || tier === "news"
      ? store.items.filter((i) => i.sourceTier === tier)
      : store.items;

  return NextResponse.json({
    lastRefreshedAt: store.lastRefreshedAt,
    count: items.length,
    items,
  });
}
