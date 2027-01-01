import { NextResponse } from "next/server";
import { PLATFORMS } from "@/lib/social";
import { platformStatus } from "@/server/social/apps";
import { listAccounts } from "@/server/social/store";
import { apiWorkspace } from "@/server/workspace";

export const dynamic = "force-dynamic";

/** Connected accounts, and which platforms this server can post to. */
export async function GET() {
  const ctx = await apiWorkspace();
  if (!ctx) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  const [accounts, status] = await Promise.all([listAccounts(ctx.workspace.id), platformStatus(ctx.workspace.id)]);
  return NextResponse.json({ accounts, platforms: Object.fromEntries(PLATFORMS.map((p) => [p, status[p].ready])) });
}
