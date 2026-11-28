import { NextResponse } from "next/server";
import { runDueSources } from "@/server/ingest/scheduler";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const maxDuration = 300;

/**
 * Kept for existing cron jobs. Refreshing is now scheduled per source, and admins refresh
 * individual sources from the dashboard, so this endpoint requires the cron secret.
 */
async function handle(request: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || request.headers.get("authorization") !== `Bearer ${secret}`) {
    return NextResponse.json({ ok: false, error: "Unauthorized" }, { status: 401 });
  }
  const results = await runDueSources("schedule");
  return NextResponse.json({
    ok: true,
    ran: results.filter((r) => r.status !== "skipped").length,
    errors: results.filter((r) => r.status === "failed").map((r) => `${r.slug}: ${r.error}`),
  });
}

export const GET = handle;
export const POST = handle;
