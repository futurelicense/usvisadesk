import { NextResponse } from "next/server";
import { PLATFORMS } from "@/lib/social";
import { hasSecretKey } from "@/server/secret-box";
import { PROVIDERS } from "@/server/social";
import { listAccounts } from "@/server/social/store";
import { apiWorkspace } from "@/server/workspace";

export const dynamic = "force-dynamic";

/** Connected accounts, and which platforms this server can post to. */
export async function GET() {
  const ctx = await apiWorkspace();
  if (!ctx) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  const ready = hasSecretKey();
  return NextResponse.json({
    accounts: await listAccounts(ctx.workspace.id),
    platforms: Object.fromEntries(PLATFORMS.map((p) => [p, ready && PROVIDERS[p].configured()])),
  });
}
