import { NextResponse } from "next/server";
import { runDueReminders } from "@/server/schedule";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

function authorized(request: Request): boolean {
  const secret = process.env.CRON_SECRET;
  return Boolean(secret) && request.headers.get("authorization") === `Bearer ${secret}`;
}

/** For hosts with scheduled HTTP calls: sends reminders for plans whose time has come. Call it every minute. */
async function handle(request: Request) {
  if (!authorized(request)) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  return NextResponse.json(await runDueReminders());
}

export const GET = handle;
export const POST = handle;
