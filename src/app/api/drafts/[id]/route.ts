import { NextResponse } from "next/server";
import { isSameOrigin } from "@/lib/request";
import { paywalled } from "@/server/billing";
import { apiWorkspace, deleteDraft, getDraft, saveDraft } from "@/server/workspace";

export const dynamic = "force-dynamic";
const MAX_BODY = 2_000_000;

const notFound = () => NextResponse.json({ error: "Draft not found." }, { status: 404 });

// Each handler looks the draft up inside the caller's workspace, so another workspace's draft
// id returns "not found" rather than its contents.

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const ctx = await apiWorkspace();
  if (!ctx) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  const draft = await getDraft(ctx.workspace.id, (await params).id);
  return draft ? NextResponse.json({ draft }) : notFound();
}

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  if (!isSameOrigin(request)) return NextResponse.json({ error: "Not allowed." }, { status: 403 });
  const ctx = await apiWorkspace();
  if (!ctx) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  const blocked = await paywalled(ctx);
  if (blocked) return blocked;
  const text = await request.text();
  if (text.length > MAX_BODY) return NextResponse.json({ error: "That draft is too large." }, { status: 413 });
  let body: { design?: unknown };
  try {
    body = JSON.parse(text);
  } catch {
    return NextResponse.json({ error: "Invalid request." }, { status: 400 });
  }
  const draft = await saveDraft(ctx, (await params).id, body.design);
  return draft ? NextResponse.json({ draft }) : notFound();
}

export async function DELETE(request: Request, { params }: { params: Promise<{ id: string }> }) {
  if (!isSameOrigin(request)) return NextResponse.json({ error: "Not allowed." }, { status: 403 });
  const ctx = await apiWorkspace();
  if (!ctx) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  return (await deleteDraft(ctx, (await params).id)) ? NextResponse.json({ ok: true }) : notFound();
}
