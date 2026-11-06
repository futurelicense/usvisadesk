import { NextResponse } from "next/server";
import { isSameOrigin } from "@/lib/request";
import { readStore } from "@/lib/store";
import { AiDraftError, generateAiDraft, isAiConfigured } from "@/lib/studio/ai-draft";
import { draftKey, getSavedDraft, saveDraft } from "@/lib/studio/ai-draft-store";
import { limitSource, loadSource, MAX_SOURCE_CHARS, MIN_SOURCE_CHARS, type SourceText } from "@/lib/studio/source";
import type { AiDraft, AiDraftErrorCode } from "@/lib/studio/types";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const HOUR_MS = 60 * 60 * 1000;

// Each new draft costs money and the studio has no accounts yet, so this cap is the hard limit.
// Held on globalThis so it survives Next loading this module more than once.
const shared = globalThis as typeof globalThis & {
  __usvisaDraftCalls?: number[];
  __usvisaDraftsInFlight?: Map<string, Promise<AiDraft>>;
};
const calls = (shared.__usvisaDraftCalls ??= []);
const inFlight = (shared.__usvisaDraftsInFlight ??= new Map());

function hourlyLimit(): number {
  const limit = Number(process.env.AI_DRAFT_HOURLY_LIMIT);
  return Number.isFinite(limit) && limit >= 0 ? limit : 30;
}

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

export async function POST(request: Request) {
  if (!isSameOrigin(request)) return fail("forbidden", "Not allowed.", STATUS.forbidden);

  let body: { itemId?: unknown; pastedText?: unknown };
  try {
    body = await request.json();
  } catch {
    return fail("bad_request", "Invalid request.", STATUS.bad_request);
  }
  const { itemId, pastedText } = body;
  if (typeof itemId !== "string" || (pastedText !== undefined && typeof pastedText !== "string")) {
    return fail("bad_request", "Invalid request.", STATUS.bad_request);
  }

  // Look up the item here rather than accepting a URL, so this can't fetch arbitrary addresses.
  const item = (await readStore()).items.find((i) => i.id === itemId);
  if (!item) return fail("not_found", "That update is no longer in the feed.", STATUS.not_found);

  let source: SourceText | null;
  const pasted = pastedText?.trim();
  if (pasted) {
    if (pasted.length < MIN_SOURCE_CHARS) {
      return fail("bad_request", "Please paste the full article text.", STATUS.bad_request);
    }
    if (pasted.length > MAX_SOURCE_CHARS) {
      return fail("bad_request", "That text is too long. Please paste only the article.", STATUS.bad_request);
    }
    source = limitSource(pasted);
  } else {
    try {
      source = await loadSource(item);
    } catch (error) {
      console.error("Couldn't read source:", error);
      source = null;
    }
  }
  if (!source) {
    return fail(
      "needs_text",
      "We can't read this article automatically. Open it and paste the text here.",
      STATUS.needs_text,
    );
  }

  const key = draftKey(item.id, source.text);
  const saved = await getSavedDraft(key);
  if (saved) return NextResponse.json({ ok: true, cached: true, draft: saved });

  if (!isAiConfigured()) {
    return fail("not_configured", "AI drafting needs an ANTHROPIC_API_KEY on the server.", STATUS.not_configured);
  }

  // A double click shouldn't pay twice.
  let pending = inFlight.get(key);
  if (!pending) {
    const now = Date.now();
    while (calls.length && now - calls[0] > HOUR_MS) calls.shift();
    if (calls.length >= hourlyLimit()) {
      return fail("over_limit", "The hourly AI draft limit was reached. Try again later.", STATUS.over_limit);
    }
    calls.push(now);

    pending = generateAiDraft(item, source)
      .then(async (draft) => {
        await saveDraft(key, draft);
        return draft;
      })
      .finally(() => inFlight.delete(key));
    inFlight.set(key, pending);
  }

  try {
    return NextResponse.json({ ok: true, cached: false, draft: await pending });
  } catch (error) {
    if (error instanceof AiDraftError) return fail(error.code, error.message, STATUS[error.code]);
    console.error("AI draft route failed:", error);
    return fail("failed", "The AI draft failed. Try again.", STATUS.failed);
  }
}
