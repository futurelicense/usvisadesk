import { NextResponse } from "next/server";
import { ingestAll } from "@/lib/ingest";
import { readStore } from "@/lib/store";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** Minimum gap between ingests for non-cron callers, so the endpoint can't hammer the feeds. */
const COOLDOWN_MS = 60_000;

function hasCronSecret(request: Request): boolean {
  const secret = process.env.CRON_SECRET;
  return Boolean(secret) && request.headers.get("authorization") === `Bearer ${secret}`;
}

/** Blocks cross-site browser requests (the Refresh button sends a same-origin POST). */
function isSameOrigin(request: Request): boolean {
  const origin = request.headers.get("origin");
  if (!origin) return false;
  try {
    return new URL(origin).host === request.headers.get("host");
  } catch {
    return false;
  }
}

async function runRefresh(force: boolean) {
  if (!force) {
    const { lastRefreshedAt, items } = await readStore();
    const age = lastRefreshedAt ? Date.now() - new Date(lastRefreshedAt).getTime() : Infinity;
    if (age < COOLDOWN_MS) {
      return NextResponse.json({
        ok: true,
        skipped: true,
        fetched: 0,
        total: items.length,
        lastRefreshedAt,
        errors: [],
      });
    }
  }

  try {
    const result = await ingestAll();
    return NextResponse.json({
      ok: true,
      fetched: result.fetched,
      total: result.store.items.length,
      lastRefreshedAt: result.store.lastRefreshedAt,
      sources: result.sources,
      errors: result.errors,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ ok: false, error: message }, { status: 500 });
  }
}

export async function POST(request: Request) {
  const authed = hasCronSecret(request);
  // With no CRON_SECRET configured (local use), curl can POST without a header.
  if (process.env.CRON_SECRET && !authed && !isSameOrigin(request)) {
    return NextResponse.json({ ok: false, error: "Unauthorized" }, { status: 401 });
  }
  return runRefresh(authed);
}

/** Cron only (Vercel Cron sends GET with a bearer token). Crawlers and prefetchers get a 401. */
export async function GET(request: Request) {
  if (!hasCronSecret(request)) {
    return NextResponse.json({ ok: false, error: "Unauthorized" }, { status: 401 });
  }
  return runRefresh(true);
}
