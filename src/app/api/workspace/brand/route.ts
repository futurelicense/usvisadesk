import { NextResponse } from "next/server";
import { normalizeBrand } from "@/lib/studio/design";
import { isSameOrigin } from "@/lib/request";
import { apiWorkspace, updateWorkspace } from "@/server/workspace";

export const dynamic = "force-dynamic";

/** Saves the workspace brand from the Studio. */
export async function PATCH(request: Request) {
  if (!isSameOrigin(request)) return NextResponse.json({ error: "Not allowed." }, { status: 403 });
  const ctx = await apiWorkspace();
  if (!ctx) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  const text = await request.text();
  if (text.length > 1_000_000) return NextResponse.json({ error: "That logo is too large." }, { status: 413 });
  let body: { brand?: unknown };
  try {
    body = JSON.parse(text);
  } catch {
    return NextResponse.json({ error: "Invalid request." }, { status: 400 });
  }
  const brand = normalizeBrand(body.brand);
  await updateWorkspace(ctx, { brand });
  return NextResponse.json({ brand });
}
