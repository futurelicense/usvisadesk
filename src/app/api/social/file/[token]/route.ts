import { publicMedia } from "@/server/social/store";

export const dynamic = "force-dynamic";

/**
 * The public link Instagram downloads a reel or photo from. It works only with the
 * unguessable token, only until the post is published or fails, and at most a day.
 */
export async function GET(request: Request, { params }: { params: Promise<{ token: string }> }) {
  const media = await publicMedia((await params).token);
  if (!media) return new Response("Not found", { status: 404 });
  const size = media.data.length;
  const headers: Record<string, string> = {
    "Content-Type": media.mime,
    "Accept-Ranges": "bytes",
    "Cache-Control": "private, no-store",
    "X-Content-Type-Options": "nosniff",
    "X-Robots-Tag": "noindex",
  };
  const range = /^bytes=(\d*)-(\d*)$/.exec(request.headers.get("range") ?? "");
  if (range && (range[1] || range[2])) {
    const start = range[1] ? Number(range[1]) : Math.max(0, size - Number(range[2]));
    const end = range[1] && range[2] ? Math.min(Number(range[2]), size - 1) : size - 1;
    if (start >= size || start > end) return new Response(null, { status: 416, headers: { "Content-Range": `bytes */${size}` } });
    return new Response(new Uint8Array(media.data.subarray(start, end + 1)), {
      status: 206,
      headers: { ...headers, "Content-Range": `bytes ${start}-${end}/${size}`, "Content-Length": String(end - start + 1) },
    });
  }
  return new Response(new Uint8Array(media.data), { headers: { ...headers, "Content-Length": String(size) } });
}
