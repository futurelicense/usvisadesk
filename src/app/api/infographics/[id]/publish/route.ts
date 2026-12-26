import { NextResponse } from "next/server";
import { isSameOrigin } from "@/lib/request";
import { markPublished } from "@/server/infographics";
import { apiWorkspace } from "@/server/workspace";

/** Called when the infographic is downloaded or shared, so the Library can show it as published. */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  if (!isSameOrigin(request)) return NextResponse.json({ error: "Not allowed." }, { status: 403 });
  const ctx = await apiWorkspace();
  if (!ctx) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  return (await markPublished(ctx, "infographic", (await params).id))
    ? NextResponse.json({ ok: true })
    : NextResponse.json({ error: "Not found." }, { status: 404 });
}
