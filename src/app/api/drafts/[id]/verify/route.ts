import { NextResponse } from "next/server";
import { contentFingerprint } from "@/lib/studio/design";
import { isSameOrigin } from "@/lib/request";
import { apiWorkspace, getDraft, markVerified } from "@/server/workspace";

export const dynamic = "force-dynamic";

/**
 * Records the editor's source check. The fingerprint is computed here from the saved draft,
 * not taken from the browser, so the confirmation always matches what is actually stored.
 * The browser sends the fingerprint it saw only so a stale page can't confirm newer content.
 */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  if (!isSameOrigin(request)) return NextResponse.json({ error: "Not allowed." }, { status: 403 });
  const ctx = await apiWorkspace();
  if (!ctx) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  const draft = await getDraft(ctx.workspace.id, (await params).id);
  if (!draft) return NextResponse.json({ error: "Draft not found." }, { status: 404 });

  let body: { verified?: boolean; fingerprint?: string };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid request." }, { status: 400 });
  }
  if (!body.verified) {
    await markVerified(ctx, draft.id, null);
    return NextResponse.json({ verifiedHash: null });
  }
  const fingerprint = contentFingerprint(draft.design);
  if (body.fingerprint !== fingerprint) {
    return NextResponse.json({ error: "The draft changed. Save it and check it again." }, { status: 409 });
  }
  await markVerified(ctx, draft.id, fingerprint);
  return NextResponse.json({ verifiedHash: fingerprint });
}
