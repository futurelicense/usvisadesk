import { after, NextResponse } from "next/server";
import { isSameOrigin } from "@/lib/request";
import { paywalled } from "@/server/billing";
import { createPosts, listPosts, runSocialJobs, SocialError } from "@/server/social/store";
import { apiWorkspace } from "@/server/workspace";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

/** Queues posts to the chosen accounts and starts them. */
export async function POST(request: Request) {
  if (!isSameOrigin(request)) return NextResponse.json({ error: "Not allowed." }, { status: 403 });
  const ctx = await apiWorkspace();
  if (!ctx) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  const blocked = await paywalled(ctx);
  if (blocked) return blocked;
  let body: Record<string, unknown>;
  try {
    const text = await request.text();
    if (text.length > 60_000) throw new Error();
    body = JSON.parse(text);
  } catch {
    return NextResponse.json({ error: "Invalid request." }, { status: 400 });
  }
  try {
    const ids = await createPosts(ctx, body);
    after(() => runSocialJobs({ ids, limit: ids.length }).catch((e) => console.error("[social] run failed:", e)));
    return NextResponse.json({ posts: await listPosts(ctx.workspace.id, ids) }, { status: 201 });
  } catch (err) {
    if (err instanceof SocialError) return NextResponse.json({ error: err.message }, { status: 400 });
    throw err;
  }
}

/** Status of posts (?ids=a,b), moving them along a step while the page waits. */
export async function GET(request: Request) {
  const ctx = await apiWorkspace();
  if (!ctx) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  const raw = new URL(request.url).searchParams.get("ids");
  const ids = raw ? raw.split(",").slice(0, 20) : undefined;
  const posts = await listPosts(ctx.workspace.id, ids);
  const waiting = posts.filter((p) => p.status === "queued" || p.status === "processing").map((p) => p.id);
  if (waiting.length) after(() => runSocialJobs({ ids: waiting, limit: waiting.length }).catch((e) => console.error("[social] run failed:", e)));
  return NextResponse.json({ posts }, { headers: { "Cache-Control": "private, no-store" } });
}
