import { NextResponse } from "next/server";
import { channelLabel, postUrl } from "@/lib/schedule";
import { recentRemindersFor } from "@/server/schedule";
import { apiWorkspace } from "@/server/workspace";

export const dynamic = "force-dynamic";

/**
 * Read by the service worker when a push arrives: the reminders to show, fetched with the
 * person's own session. With none due (a test push), the worker shows a short note.
 */
export async function GET() {
  const ctx = await apiWorkspace();
  if (!ctx) return NextResponse.json({ reminders: [] }, { status: 401 });
  const plans = (await recentRemindersFor(ctx.user.id)).filter((p) => p.workspaceId === ctx.workspace.id);
  return NextResponse.json(
    {
      reminders: plans.map((p) => ({
        id: p.id,
        title: `Time to post${channelLabel(p.channel) ? ` on ${channelLabel(p.channel)}` : ""}`,
        body: p.note ? `${p.title}\n${p.note}` : p.title,
        url: postUrl(p),
      })),
    },
    { headers: { "Cache-Control": "private, no-store" } },
  );
}
