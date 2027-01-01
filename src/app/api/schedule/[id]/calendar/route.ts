import { NextResponse } from "next/server";
import { buildIcs, postUrl } from "@/lib/schedule";
import { appOrigin } from "@/server/origin";
import { getPlan } from "@/server/schedule";
import { apiWorkspace } from "@/server/workspace";

export const dynamic = "force-dynamic";

/** A calendar file with an alarm, for phones that can't get push reminders. */
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const ctx = await apiWorkspace();
  if (!ctx) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  const plan = await getPlan(ctx.workspace.id, (await params).id);
  if (!plan) return NextResponse.json({ error: "Not found." }, { status: 404 });
  return new Response(buildIcs(plan, `${appOrigin(request)}${postUrl(plan)}`), {
    headers: {
      "Content-Type": "text/calendar; charset=utf-8",
      "Content-Disposition": `attachment; filename="syntra-post-${plan.id.slice(0, 8)}.ics"`,
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
