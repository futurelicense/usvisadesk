import { NextResponse } from "next/server";
import { isSameOrigin } from "@/lib/request";
import { removeAccount } from "@/server/social/store";
import { apiWorkspace } from "@/server/workspace";

export async function DELETE(request: Request, { params }: { params: Promise<{ id: string }> }) {
  if (!isSameOrigin(request)) return NextResponse.json({ error: "Not allowed." }, { status: 403 });
  const ctx = await apiWorkspace();
  if (!ctx) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  if (!(await removeAccount(ctx, (await params).id))) return NextResponse.json({ error: "Not found." }, { status: 404 });
  return NextResponse.json({ ok: true });
}
