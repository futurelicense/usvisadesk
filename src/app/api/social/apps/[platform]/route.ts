import { NextResponse } from "next/server";
import { isSameOrigin } from "@/lib/request";
import { isPlatform } from "@/lib/social";
import { AppKeysError, platformStatus, removeOwnApp, saveOwnApp } from "@/server/social/apps";
import { apiWorkspace } from "@/server/workspace";

export const dynamic = "force-dynamic";

/** The workspace's own app keys for one platform. The secret is write-only. */
async function handle(request: Request, platform: string, run: (ctx: NonNullable<Awaited<ReturnType<typeof apiWorkspace>>>) => Promise<unknown>) {
  if (!isSameOrigin(request)) return NextResponse.json({ error: "Not allowed." }, { status: 403 });
  const ctx = await apiWorkspace();
  if (!ctx) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  if (!isPlatform(platform)) return NextResponse.json({ error: "Unknown platform." }, { status: 404 });
  try {
    await run(ctx);
  } catch (err) {
    if (err instanceof AppKeysError) return NextResponse.json({ error: err.message }, { status: 400 });
    throw err;
  }
  return NextResponse.json({ status: (await platformStatus(ctx.workspace.id))[platform] });
}

export async function PUT(request: Request, { params }: { params: Promise<{ platform: string }> }) {
  const { platform } = await params;
  const body = (await request.json().catch(() => ({}))) as { clientId?: unknown; clientSecret?: unknown };
  return handle(request, platform, (ctx) => saveOwnApp(ctx, platform as never, body));
}

export async function DELETE(request: Request, { params }: { params: Promise<{ platform: string }> }) {
  const { platform } = await params;
  return handle(request, platform, (ctx) => removeOwnApp(ctx, platform as never));
}
