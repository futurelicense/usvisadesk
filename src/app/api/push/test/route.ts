import { NextResponse } from "next/server";
import { isSameOrigin } from "@/lib/request";
import { isPushConfigured, pushToUsers } from "@/server/push";
import { apiWorkspace } from "@/server/workspace";

export const dynamic = "force-dynamic";

const lastTest = new Map<string, number>();

/** Sends a test reminder to this person's devices. At most one a minute. */
export async function POST(request: Request) {
  if (!isSameOrigin(request)) return NextResponse.json({ error: "Not allowed." }, { status: 403 });
  const ctx = await apiWorkspace();
  if (!ctx) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  if (!isPushConfigured()) return NextResponse.json({ error: "Phone reminders aren't set up on this server yet." }, { status: 503 });
  const last = lastTest.get(ctx.user.id) ?? 0;
  if (Date.now() - last < 60_000) return NextResponse.json({ error: "Wait a minute before sending another test." }, { status: 429 });
  lastTest.set(ctx.user.id, Date.now());
  const result = await pushToUsers([ctx.user.id]);
  return NextResponse.json(result);
}
