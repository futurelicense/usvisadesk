import { NextResponse } from "next/server";
import { duePlans } from "@/server/schedule";
import { apiWorkspace } from "@/server/workspace";

export const dynamic = "force-dynamic";

/** Plans whose time has come, for the reminder shown while the app is open. */
export async function GET() {
  const ctx = await apiWorkspace();
  if (!ctx) return NextResponse.json({ plans: [] }, { status: 401 });
  return NextResponse.json({ plans: await duePlans(ctx.workspace.id) }, { headers: { "Cache-Control": "private, no-store" } });
}
