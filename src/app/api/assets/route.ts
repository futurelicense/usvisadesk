import { NextResponse } from "next/server";
import { isSameOrigin } from "@/lib/request";
import { AssetLimitError, cleanupUnusedAssets, MAX_ASSET_BYTES, saveAsset, sniffImageType } from "@/server/assets";
import { paywalled } from "@/server/billing";
import { apiWorkspace } from "@/server/workspace";

export const dynamic = "force-dynamic";

/**
 * Stores an image for the signed-in member's workspace. The Studio resizes and encodes images
 * in the browser first, so this receives the final file with its dimensions in headers.
 */
export async function POST(request: Request) {
  if (!isSameOrigin(request)) return NextResponse.json({ error: "Not allowed." }, { status: 403 });
  const ctx = await apiWorkspace();
  if (!ctx) return NextResponse.json({ error: "Sign in to upload images." }, { status: 401 });
  const blocked = await paywalled(ctx);
  if (blocked) return blocked;

  const length = Number(request.headers.get("content-length") ?? 0);
  if (length > MAX_ASSET_BYTES) return NextResponse.json({ error: "That image is too large." }, { status: 413 });
  const bytes = new Uint8Array(await request.arrayBuffer());
  if (!bytes.length || bytes.length > MAX_ASSET_BYTES) return NextResponse.json({ error: "That image is too large." }, { status: 413 });

  const mime = sniffImageType(bytes);
  if (!mime) return NextResponse.json({ error: "Use a PNG, JPEG, or WebP image." }, { status: 415 });
  const width = Number(request.headers.get("x-image-width"));
  const height = Number(request.headers.get("x-image-height"));
  if (![width, height].every((n) => Number.isInteger(n) && n >= 1 && n <= 4096)) {
    return NextResponse.json({ error: "Missing image size." }, { status: 400 });
  }

  await cleanupUnusedAssets(ctx.workspace.id);
  try {
    const id = await saveAsset(ctx, { bytes, mime, width, height });
    return NextResponse.json({ id, url: `/api/assets/${id}`, width, height }, { status: 201 });
  } catch (error) {
    if (error instanceof AssetLimitError) return NextResponse.json({ error: error.message }, { status: 429 });
    throw error;
  }
}
