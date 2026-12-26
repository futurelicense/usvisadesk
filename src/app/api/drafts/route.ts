import { NextResponse } from "next/server";
import { isSameOrigin } from "@/lib/request";
import { paywalled } from "@/server/billing";
import { apiWorkspace, createDraft, DraftError } from "@/server/workspace";

export const dynamic = "force-dynamic";
const MAX_BODY = 2_000_000;

/** Creates a draft in the signed-in member's workspace. */
export async function POST(request: Request) {
  if (!isSameOrigin(request)) return NextResponse.json({ error: "Not allowed." }, { status: 403 });
  const ctx = await apiWorkspace();
  if (!ctx) return NextResponse.json({ error: "Sign in to save drafts." }, { status: 401 });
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
  try {
    const draft = await createDraft(ctx, body.design);
    return NextResponse.json({ draft }, { status: 201 });
  } catch (err) {
    if (err instanceof DraftError) return NextResponse.json({ error: err.message }, { status: 404 });
    throw err;
  }
}
