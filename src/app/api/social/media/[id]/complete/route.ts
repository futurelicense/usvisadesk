import { NextResponse } from "next/server";
import { isSameOrigin } from "@/lib/request";
import { completeMedia, SocialError } from "@/server/social/store";
import { apiWorkspace } from "@/server/workspace";

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  if (!isSameOrigin(request)) return NextResponse.json({ error: "Not allowed." }, { status: 403 });
  const ctx = await apiWorkspace();
  if (!ctx) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  try {
    await completeMedia(ctx, (await params).id);
    return NextResponse.json({ ok: true });
  } catch (err) {
    if (err instanceof SocialError) return NextResponse.json({ error: err.message }, { status: 400 });
    throw err;
  }
}
