import { NextResponse } from "next/server";
import { isSameOrigin } from "@/lib/request";
import { getActivity } from "@/server/activity";
import { markPublished } from "@/server/infographics";
import { completePlanOnShare } from "@/server/schedule";
import { apiWorkspace } from "@/server/workspace";

/** Called when the infographic is downloaded or shared, so the Library can show it as published. */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  if (!isSameOrigin(request)) return NextResponse.json({ error: "Not allowed." }, { status: 403 });
  const ctx = await apiWorkspace();
  if (!ctx) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  const id = (await params).id;
  const result = await markPublished(ctx, "infographic", id);
  if (!result) return NextResponse.json({ error: "Not found." }, { status: 404 });
  // Sharing finishes the plan it was reminded for (named in ?plan=, else the one due now).
  const plan = await completePlanOnShare(ctx, "infographic", id, new URL(request.url).searchParams.get("plan"));
  // The weekly count lets the app celebrate the first share of each piece.
  return NextResponse.json({ ok: true, first: result.first, plan, activity: await getActivity(ctx.workspace.id) });
}
