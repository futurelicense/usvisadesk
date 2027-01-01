import { NextResponse } from "next/server";
import { isSameOrigin } from "@/lib/request";
import { paywalled } from "@/server/billing";
import { createPlan, listPlans, PlanError, plansFor } from "@/server/schedule";
import { apiWorkspace } from "@/server/workspace";

export const dynamic = "force-dynamic";

/** The workspace's plans, or one item's open plans with ?kind=draft|infographic&item=<id>. */
export async function GET(request: Request) {
  const ctx = await apiWorkspace();
  if (!ctx) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  const url = new URL(request.url);
  const kind = url.searchParams.get("kind");
  const item = url.searchParams.get("item");
  const plans =
    (kind === "draft" || kind === "infographic") && item ? await plansFor(ctx.workspace.id, kind, item) : await listPlans(ctx.workspace.id);
  return NextResponse.json({ plans });
}

export async function POST(request: Request) {
  if (!isSameOrigin(request)) return NextResponse.json({ error: "Not allowed." }, { status: 403 });
  const ctx = await apiWorkspace();
  if (!ctx) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  const blocked = await paywalled(ctx);
  if (blocked) return blocked;
  let body: Record<string, unknown>;
  try {
    const text = await request.text();
    if (text.length > 4000) throw new Error();
    body = JSON.parse(text);
  } catch {
    return NextResponse.json({ error: "Invalid request." }, { status: 400 });
  }
  try {
    const plan = await createPlan(ctx, body);
    return NextResponse.json({ plan }, { status: 201 });
  } catch (err) {
    if (err instanceof PlanError) return NextResponse.json({ error: err.message }, { status: 400 });
    throw err;
  }
}
