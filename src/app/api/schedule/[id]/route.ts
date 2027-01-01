import { NextResponse } from "next/server";
import { isSameOrigin } from "@/lib/request";
import { deletePlan, PlanError, updatePlan } from "@/server/schedule";
import { apiWorkspace } from "@/server/workspace";

export const dynamic = "force-dynamic";

/** Reschedule ({dueAt, channel, note}) or mark done ({done: true|false}). */
export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  if (!isSameOrigin(request)) return NextResponse.json({ error: "Not allowed." }, { status: 403 });
  const ctx = await apiWorkspace();
  if (!ctx) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  let body: Record<string, unknown>;
  try {
    const text = await request.text();
    if (text.length > 4000) throw new Error();
    body = JSON.parse(text);
  } catch {
    return NextResponse.json({ error: "Invalid request." }, { status: 400 });
  }
  try {
    const plan = await updatePlan(ctx, (await params).id, body);
    if (!plan) return NextResponse.json({ error: "Not found." }, { status: 404 });
    return NextResponse.json({ plan });
  } catch (err) {
    if (err instanceof PlanError) return NextResponse.json({ error: err.message }, { status: 400 });
    throw err;
  }
}

export async function DELETE(request: Request, { params }: { params: Promise<{ id: string }> }) {
  if (!isSameOrigin(request)) return NextResponse.json({ error: "Not allowed." }, { status: 403 });
  const ctx = await apiWorkspace();
  if (!ctx) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  if (!(await deletePlan(ctx, (await params).id))) return NextResponse.json({ error: "Not found." }, { status: 404 });
  return NextResponse.json({ ok: true });
}
