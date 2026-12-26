import { NextResponse } from "next/server";
import { isSameOrigin } from "@/lib/request";
import { paywalled } from "@/server/billing";
import { deleteInfographic, getInfographic, saveInfographic } from "@/server/infographics";
import { apiWorkspace } from "@/server/workspace";

export const dynamic = "force-dynamic";
const MAX_BODY = 100_000;
const notFound = () => NextResponse.json({ error: "Infographic not found." }, { status: 404 });

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const ctx = await apiWorkspace();
  if (!ctx) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  const infographic = await getInfographic(ctx.workspace.id, (await params).id);
  return infographic ? NextResponse.json({ infographic }) : notFound();
}

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  if (!isSameOrigin(request)) return NextResponse.json({ error: "Not allowed." }, { status: 403 });
  const ctx = await apiWorkspace();
  if (!ctx) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  const blocked = await paywalled(ctx);
  if (blocked) return blocked;
  const text = await request.text();
  if (text.length > MAX_BODY) return NextResponse.json({ error: "That infographic is too large." }, { status: 413 });
  let body: { spec?: unknown };
  try {
    body = JSON.parse(text);
  } catch {
    return NextResponse.json({ error: "Invalid request." }, { status: 400 });
  }
  const infographic = await saveInfographic(ctx, (await params).id, body.spec);
  return infographic ? NextResponse.json({ infographic }) : notFound();
}

export async function DELETE(request: Request, { params }: { params: Promise<{ id: string }> }) {
  if (!isSameOrigin(request)) return NextResponse.json({ error: "Not allowed." }, { status: 403 });
  const ctx = await apiWorkspace();
  if (!ctx) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  return (await deleteInfographic(ctx, (await params).id)) ? NextResponse.json({ ok: true }) : notFound();
}
