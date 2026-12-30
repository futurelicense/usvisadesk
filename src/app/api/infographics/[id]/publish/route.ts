import { NextResponse } from "next/server";
import { isSameOrigin } from "@/lib/request";
import { getActivity } from "@/server/activity";
import { markPublished } from "@/server/infographics";
import { apiWorkspace } from "@/server/workspace";

/** Called when the infographic is downloaded or shared, so the Library can show it as published. */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  if (!isSameOrigin(request)) return NextResponse.json({ error: "Not allowed." }, { status: 403 });
  const ctx = await apiWorkspace();
  if (!ctx) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  const result = await markPublished(ctx, "infographic", (await params).id);
  if (!result) return NextResponse.json({ error: "Not found." }, { status: 404 });
  // The weekly count lets the app celebrate the first share of each piece.
  return NextResponse.json({ ok: true, first: result.first, activity: await getActivity(ctx.workspace.id) });
}
