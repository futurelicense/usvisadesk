import { NextResponse } from "next/server";
import { runDueReminders } from "@/server/schedule";
import { runSocialJobs } from "@/server/social/store";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const maxDuration = 300;

function authorized(request: Request): boolean {
  const secret = process.env.CRON_SECRET;
  return Boolean(secret) && request.headers.get("authorization") === `Bearer ${secret}`;
}

/** For hosts with scheduled HTTP calls: sends reminders for plans whose time has come. Call it every minute. */
async function handle(request: Request) {
  if (!authorized(request)) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const reminders = await runDueReminders();
  // Direct posts waiting on YouTube, TikTok or Instagram move along here too.
  const posting = await runSocialJobs({ limit: 10 }).catch(() => null);
  return NextResponse.json({ ...reminders, posting });
}

export const GET = handle;
export const POST = handle;
