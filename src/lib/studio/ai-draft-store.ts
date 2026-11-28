import { createHash } from "crypto";
import { jsonb, sql } from "@/server/db";
import { PROMPT_VERSION } from "./ai-draft";
import type { AiDraft } from "./types";

// Saved so that drafting the same text again doesn't pay for the same draft twice.

/** Includes the text and the kind of post, so new text or a different kind gets a new draft. */
export function draftKey(subjectKey: string, sourceText: string): string {
  return createHash("sha1").update(`${PROMPT_VERSION}|${subjectKey}|${sourceText}`).digest("hex");
}

export async function getSavedDraft(key: string): Promise<AiDraft | null> {
  const [row] = await sql<{ draft: AiDraft }[]>`select draft from ai_drafts where key = ${key}`;
  return row?.draft ?? null;
}

export async function saveDraft(key: string, draft: AiDraft): Promise<void> {
  await sql`insert into ai_drafts (key, draft) values (${key}, ${jsonb(draft)}) on conflict (key) do nothing`;
}
