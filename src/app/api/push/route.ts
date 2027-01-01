import { NextResponse } from "next/server";
import { isSameOrigin } from "@/lib/request";
import { hasSubscription, isPushConfigured, isPushEndpoint, pushPublicKey, removeSubscription, saveSubscription } from "@/server/push";
import { apiWorkspace } from "@/server/workspace";

export const dynamic = "force-dynamic";

async function readEndpoint(request: Request): Promise<string | null> {
  try {
    const text = await request.text();
    if (text.length > 4000) return null;
    const body = JSON.parse(text) as { endpoint?: unknown };
    return isPushEndpoint(body.endpoint) ? body.endpoint : null;
  } catch {
    return null;
  }
}

/** Whether push reminders are on, the key browsers subscribe with, and (with ?endpoint=) whether this device is subscribed. */
export async function GET(request: Request) {
  const ctx = await apiWorkspace();
  if (!ctx) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  const endpoint = new URL(request.url).searchParams.get("endpoint");
  return NextResponse.json({
    enabled: isPushConfigured(),
    publicKey: pushPublicKey(),
    subscribed: endpoint && isPushEndpoint(endpoint) ? await hasSubscription(ctx.user.id, endpoint) : false,
  });
}

export async function POST(request: Request) {
  if (!isSameOrigin(request)) return NextResponse.json({ error: "Not allowed." }, { status: 403 });
  const ctx = await apiWorkspace();
  if (!ctx) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  if (!isPushConfigured()) return NextResponse.json({ error: "Phone reminders aren't set up on this server yet." }, { status: 503 });
  const endpoint = await readEndpoint(request);
  if (!endpoint) return NextResponse.json({ error: "This browser's push service isn't supported." }, { status: 400 });
  await saveSubscription(ctx.user.id, endpoint);
  return NextResponse.json({ ok: true }, { status: 201 });
}

export async function DELETE(request: Request) {
  if (!isSameOrigin(request)) return NextResponse.json({ error: "Not allowed." }, { status: 403 });
  const ctx = await apiWorkspace();
  if (!ctx) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  const endpoint = await readEndpoint(request);
  if (endpoint) await removeSubscription(ctx.user.id, endpoint);
  return NextResponse.json({ ok: true });
}
