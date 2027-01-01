import { NextResponse } from "next/server";
import { PROVIDERS } from "@/server/social";
import { SocialApiError } from "@/server/social/http";
import { accountToken } from "@/server/social/store";
import { apiWorkspace } from "@/server/workspace";

export const dynamic = "force-dynamic";

/** TikTok's creator info: the account's name, the privacy choices it allows, and its interaction settings. */
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const ctx = await apiWorkspace();
  if (!ctx) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  try {
    const found = await accountToken(ctx, (await params).id);
    if (!found || found.platform !== "tiktok") return NextResponse.json({ error: "Not found." }, { status: 404 });
    return NextResponse.json({ creator: await PROVIDERS.tiktok.creatorInfo!(found.token) }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (err) {
    return NextResponse.json({ error: err instanceof SocialApiError ? err.message : "TikTok didn't answer. Try again." }, { status: 502 });
  }
}
