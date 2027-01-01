import { NextResponse } from "next/server";
import { isSameOrigin } from "@/lib/request";
import { isVoice, MAX_NARRATION_CHARS } from "@/lib/studio/narration";
import { paywalled } from "@/server/billing";
import { isVoiceConfigured, VoiceError, voiceClips } from "@/server/voice";
import { apiWorkspace } from "@/server/workspace";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const STATUS = { not_configured: 503, over_limit: 429, unavailable: 503, failed: 502 } as const;
const MAX_LINES = 24;

/** Whether voiceovers are available, so the Studio can show or hide them. */
export async function GET() {
  const ctx = await apiWorkspace();
  if (!ctx) return NextResponse.json({ ok: false }, { status: 401 });
  return NextResponse.json({ ok: true, enabled: isVoiceConfigured() });
}

/** Speech for each line of a reel's narration, as MP3 clips. */
export async function POST(request: Request) {
  if (!isSameOrigin(request)) return NextResponse.json({ ok: false, error: "Forbidden." }, { status: 403 });
  const ctx = await apiWorkspace();
  if (!ctx) return NextResponse.json({ ok: false, error: "Sign in again." }, { status: 401 });
  const wall = await paywalled(ctx);
  if (wall) return wall;

  const body = (await request.json().catch(() => null)) as { lines?: unknown; voice?: unknown; rate?: unknown } | null;
  const voice = body?.voice;
  const rate = typeof body?.rate === "number" && Number.isFinite(body.rate) ? Math.max(-20, Math.min(20, Math.round(body.rate))) : 0;
  const lines = Array.isArray(body?.lines) ? body.lines.filter((l): l is string => typeof l === "string").map((l) => l.replace(/\s+/g, " ").trim()) : [];
  if (!isVoice(voice) || !lines.length || lines.length > MAX_LINES || lines.some((l) => !l || l.length > 600)) {
    return NextResponse.json({ ok: false, error: "That narration can't be read." }, { status: 400 });
  }
  if (lines.reduce((sum, l) => sum + l.length, 0) > MAX_NARRATION_CHARS) {
    return NextResponse.json({ ok: false, error: `Keep the narration under ${MAX_NARRATION_CHARS} characters.` }, { status: 400 });
  }
  try {
    const clips = await voiceClips(ctx, lines, voice, rate);
    return NextResponse.json({ ok: true, clips: clips.map((c) => c.toString("base64")) });
  } catch (e) {
    if (e instanceof VoiceError) return NextResponse.json({ ok: false, code: e.code, error: e.message }, { status: STATUS[e.code] });
    console.error("voice failed", e instanceof Error ? e.message : e);
    return NextResponse.json({ ok: false, code: "failed", error: "The voice couldn't be made. Try again." }, { status: 502 });
  }
}
