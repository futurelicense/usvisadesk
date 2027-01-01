import { NextResponse } from "next/server";
import { runDueSources } from "@/server/ingest/scheduler";
import { runDueReminders } from "@/server/schedule";
import { runSocialJobs } from "@/server/social/store";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
// One refresh pass can take a while on slow upstream feeds.
export const maxDuration = 300;

function authorized(request: Request): boolean {
  const secret = process.env.CRON_SECRET;
  return Boolean(secret) && request.headers.get("authorization") === `Bearer ${secret}`;
}

/**
 * For hosts that run scheduled HTTP calls (Vercel Cron, Render cron, a crontab with curl).
 * Refreshes every source whose interval has passed. Safe to call often and to overlap:
 * each source is claimed before it's fetched.
 */
async function handle(request: Request) {
  if (!authorized(request)) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  // Reminders go first: they're quick, and a slow feed shouldn't delay them.
  const reminders = await runDueReminders().catch(() => null);
  const posting = await runSocialJobs({ limit: 10 }).catch(() => null);
  const results = await runDueSources("schedule");
  return NextResponse.json({
    reminders,
    posting,
    ran: results.filter((r) => r.status !== "skipped").length,
    failed: results.filter((r) => r.status === "failed").map((r) => ({ source: r.slug, error: r.error })),
    newItems: results.reduce((n, r) => n + r.newItems, 0),
  });
}

export const GET = handle;
export const POST = handle;
