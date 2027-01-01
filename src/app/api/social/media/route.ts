import { NextResponse } from "next/server";
import { isSameOrigin } from "@/lib/request";
import { paywalled } from "@/server/billing";
import { SocialError, startMedia } from "@/server/social/store";
import { apiWorkspace } from "@/server/workspace";

/** Starts a file upload for direct posting. The file then arrives in parts. */
export async function POST(request: Request) {
  if (!isSameOrigin(request)) return NextResponse.json({ error: "Not allowed." }, { status: 403 });
  const ctx = await apiWorkspace();
  if (!ctx) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  const blocked = await paywalled(ctx);
  if (blocked) return blocked;
  try {
    return NextResponse.json(await startMedia(ctx, await request.json()), { status: 201 });
  } catch (err) {
    if (err instanceof SocialError) return NextResponse.json({ error: err.message }, { status: 400 });
    if (err instanceof SyntaxError) return NextResponse.json({ error: "Invalid request." }, { status: 400 });
    throw err;
  }
}
