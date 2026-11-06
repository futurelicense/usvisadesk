import { createHash } from "crypto";
import { promises as fs } from "fs";
import { dataPath, writeJsonAtomic } from "../store";
import { PROMPT_VERSION } from "./ai-draft";
import type { AiDraft } from "./types";

// Saved so that opening the same item again doesn't pay for the same draft twice.
const FILE = dataPath("ai-drafts.json");

type DraftFile = Record<string, AiDraft>;

async function readAll(): Promise<DraftFile> {
  try {
    return JSON.parse(await fs.readFile(FILE, "utf8")) as DraftFile;
  } catch {
    return {};
  }
}

/** Includes the text, so an edited source page or different pasted text gets a new draft. */
export function draftKey(itemId: string, sourceText: string): string {
  return createHash("sha1").update(`${PROMPT_VERSION}|${itemId}|${sourceText}`).digest("hex");
}

export async function getSavedDraft(key: string): Promise<AiDraft | null> {
  return (await readAll())[key] ?? null;
}

export async function saveDraft(key: string, draft: AiDraft): Promise<void> {
  await writeJsonAtomic(FILE, { ...(await readAll()), [key]: draft });
}
