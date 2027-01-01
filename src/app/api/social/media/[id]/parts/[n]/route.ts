import { NextResponse } from "next/server";
import { MEDIA_PART_BYTES } from "@/lib/social";
import { isSameOrigin } from "@/lib/request";
import { putMediaPart, SocialError } from "@/server/social/store";
import { apiWorkspace } from "@/server/workspace";

export async function PUT(request: Request, { params }: { params: Promise<{ id: string; n: string }> }) {
  if (!isSameOrigin(request)) return NextResponse.json({ error: "Not allowed." }, { status: 403 });
  const ctx = await apiWorkspace();
  if (!ctx) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  const { id, n } = await params;
  const length = Number(request.headers.get("content-length"));
  if (length > MEDIA_PART_BYTES) return NextResponse.json({ error: "Part too large." }, { status: 413 });
  const data = Buffer.from(await request.arrayBuffer());
  if (data.length > MEDIA_PART_BYTES) return NextResponse.json({ error: "Part too large." }, { status: 413 });
  try {
    await putMediaPart(ctx, id, Number(n), data);
    return NextResponse.json({ ok: true });
  } catch (err) {
    if (err instanceof SocialError) return NextResponse.json({ error: err.message }, { status: 400 });
    throw err;
  }
}
