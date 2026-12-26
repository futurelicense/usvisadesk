import { NextResponse } from "next/server";
import { isSameOrigin } from "@/lib/request";
import { paywalled } from "@/server/billing";
import { createInfographic } from "@/server/infographics";
import { apiWorkspace } from "@/server/workspace";

export const dynamic = "force-dynamic";
const MAX_BODY = 100_000;

export async function POST(request: Request) {
  if (!isSameOrigin(request)) return NextResponse.json({ error: "Not allowed." }, { status: 403 });
  const ctx = await apiWorkspace();
  if (!ctx) return NextResponse.json({ error: "Sign in to save infographics." }, { status: 401 });
  const blocked = await paywalled(ctx);
  if (blocked) return blocked;
  const text = await request.text();
  if (text.length > MAX_BODY) return NextResponse.json({ error: "That infographic is too large." }, { status: 413 });
  let body: { spec?: unknown; updateId?: unknown };
  try {
    body = JSON.parse(text);
  } catch {
    return NextResponse.json({ error: "Invalid request." }, { status: 400 });
  }
  const infographic = await createInfographic(ctx, {
    spec: body.spec,
    updateId: typeof body.updateId === "string" ? body.updateId : null,
  });
  return NextResponse.json({ infographic }, { status: 201 });
}
