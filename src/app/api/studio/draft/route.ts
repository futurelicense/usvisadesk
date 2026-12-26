import { NextResponse } from "next/server";
import { isSameOrigin } from "@/lib/request";
import { AiDraftError, generateAiDraft, isAiConfigured, TONES, type DraftSubject, type Tone } from "@/lib/studio/ai-draft";
import { draftKey, getSavedDraft, saveDraft } from "@/lib/studio/ai-draft-store";
import { limitSource, loadSource, MAX_SOURCE_CHARS, MIN_SOURCE_CHARS, type SourceText } from "@/lib/studio/source";
import type { AiDraft, AiDraftErrorCode, AiSource } from "@/lib/studio/types";
import { reserveAiDraft, releaseAiDraft } from "@/server/ai-usage";
import { paywalled } from "@/server/billing";
import { getStoredUpdate } from "@/server/feed";
import { assertPublicUrl } from "@/server/net";
import { apiWorkspace, laneFor } from "@/server/workspace";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const shared = globalThis as typeof globalThis & {
  __usvisaDraftsInFlight?: Map<string, Promise<AiDraft>>;
};
const inFlight = (shared.__usvisaDraftsInFlight ??= new Map());

function fail(code: AiDraftErrorCode, error: string, status: number) {
  return NextResponse.json({ ok: false, code, error }, { status });
}

const STATUS: Record<AiDraftErrorCode, number> = {
  bad_request: 400,
  forbidden: 403,
  not_found: 404,
  needs_text: 422,
  refused: 422,
  over_limit: 429,
  rate_limited: 429,
  failed: 502,
  unavailable: 503,
  invalid_key: 503,
  not_configured: 503,
};

function readText(value: unknown): string | undefined | null {
  if (value === undefined || value === null) return undefined;
  if (typeof value !== "string") return null;
  return value.trim() || undefined;
}

export async function POST(request: Request) {
  if (!isSameOrigin(request)) return fail("forbidden", "Not allowed.", STATUS.forbidden);
  // Paid action: signed-in workspace members only.
  const ctx = await apiWorkspace();
  if (!ctx) return fail("forbidden", "Sign in to use AI drafting.", 401);
  const blocked = await paywalled(ctx);
  if (blocked) return blocked;

  let body: Record<string, unknown>;
  try {
    body = await request.json();
  } catch {
    return fail("bad_request", "Invalid request.", STATUS.bad_request);
  }
  // Updates from another lane are drafted for that industry's audience and rules.
  const industry = laneFor(ctx, typeof body.niche === "string" ? body.niche : null);
  const tone: Tone = TONES.includes(body.tone as Tone) ? (body.tone as Tone) : "plain";
  const pasted = readText(body.pastedText);
  const notes = readText(body.notes);
  const referenceUrl = readText(body.referenceUrl);
  if (pasted === null || notes === null || referenceUrl === null) return fail("bad_request", "Invalid request.", STATUS.bad_request);
  for (const text of [pasted, notes]) {
    if (text && text.length > MAX_SOURCE_CHARS) {
      return fail("bad_request", "That text is too long. Please paste only the article.", STATUS.bad_request);
    }
  }

  let subject: DraftSubject;
  let source: SourceText | null = null;
  let sourceInfo: Omit<AiSource, "text" | "truncated">;

  if (body.mode === "original") {
    // An original post: the editor's notes, plus a pasted reference or a readable reference link.
    if (!notes && !pasted) return fail("bad_request", "Add some notes or reference text first.", STATUS.bad_request);
    let referenceText = pasted;
    if (!referenceText && referenceUrl) {
      try {
        await assertPublicUrl(referenceUrl);
        referenceText = (await loadSource(referenceUrl))?.text;
      } catch {
        referenceText = undefined;
      }
    }
    const combined = [notes && `Notes:\n${notes}`, referenceText && `Reference:\n${referenceText}`].filter(Boolean).join("\n\n");
    source = limitSource(combined);
    sourceInfo = pasted ? { kind: "pasted" } : referenceText ? { kind: "retrieved", url: referenceUrl } : { kind: "notes" };
    subject = {
      title: notes?.split("\n")[0].slice(0, 140) ?? "Announcement",
      publisher: ctx.workspace.brand.name || ctx.workspace.name,
      publishedAt: new Date().toISOString(),
      summary: "",
      kind: "original",
    };
  } else {
    if (typeof body.itemId !== "string") return fail("bad_request", "Invalid request.", STATUS.bad_request);
    // Looked up here rather than taking a URL from the browser, so this can't fetch arbitrary addresses.
    const item = await getStoredUpdate(body.itemId, industry);
    if (!item) return fail("not_found", "That update is no longer available.", STATUS.not_found);
    if (pasted) {
      if (pasted.length < MIN_SOURCE_CHARS) return fail("bad_request", "Please paste the full article text.", STATUS.bad_request);
      source = limitSource(pasted);
      sourceInfo = { kind: "pasted" };
    } else {
      try {
        source = await loadSource(item.url);
      } catch (error) {
        console.error("Couldn't read source:", error);
      }
      sourceInfo = { kind: "retrieved", url: item.url };
    }
    if (!source) {
      return fail("needs_text", "We can't read this article automatically. Open it and paste the text here.", STATUS.needs_text);
    }
    subject = {
      title: item.title,
      publisher: item.sourceName,
      publishedAt: item.publishedAt,
      summary: item.summary,
      kind: "update",
    };
  }

  const withSource = (draft: AiDraft): AiDraft => ({
    ...draft,
    source: { ...sourceInfo, text: source!.text, truncated: source!.truncated },
  });

  // The industry changes the prompt, so it's part of the saved-draft key.
  const subjectKey = [industry.id, { ...subject, publishedAt: subject.kind === "original" ? undefined : subject.publishedAt }];
  const key = draftKey(JSON.stringify(tone === "plain" ? subjectKey : [...subjectKey, tone]), source.text, industry.settings);
  const saved = await getSavedDraft(key);
  if (saved) return NextResponse.json({ ok: true, cached: true, draft: withSource(saved) });

  if (!isAiConfigured()) return fail("not_configured", "AI drafting isn't set up on this server.", STATUS.not_configured);

  let pending = inFlight.get(key);
  if (!pending) {
    // Install the promise synchronously, before any database await.
    pending = (async () => {
      const reservation = await reserveAiDraft(ctx, key);
      if ("cached" in reservation) return reservation.cached;
      try {
        const draft = await generateAiDraft(subject, source, undefined, industry.settings, tone);
        await saveDraft(key, draft);
        return draft;
      } finally {
        await releaseAiDraft(key, reservation.token);
      }
    })().finally(() => inFlight.delete(key));
    inFlight.set(key, pending);
  }

  try {
    return NextResponse.json({ ok: true, cached: false, draft: withSource(await pending) });
  } catch (error) {
    if (error instanceof AiDraftError) return fail(error.code, error.message, STATUS[error.code]);
    console.error("AI draft route failed:", error);
    return fail("failed", "The AI draft failed. Try again.", STATUS.failed);
  }
}
