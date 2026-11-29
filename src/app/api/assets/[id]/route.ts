import { getAsset } from "@/server/assets";
import { apiWorkspace } from "@/server/workspace";

export const dynamic = "force-dynamic";

/** Serves an image to members of the workspace that owns it; anyone else gets a 404. */
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const ctx = await apiWorkspace();
  if (!ctx) return new Response("Not found", { status: 404 });
  const asset = await getAsset(ctx.workspace.id, (await params).id);
  if (!asset) return new Response("Not found", { status: 404 });
  return new Response(new Uint8Array(asset.bytes), {
    headers: {
      "Content-Type": asset.mime,
      // Assets never change once stored, but they are private to the workspace.
      "Cache-Control": "private, max-age=31536000, immutable",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
