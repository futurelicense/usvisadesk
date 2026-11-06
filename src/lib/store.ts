import { createHash, randomBytes } from "crypto";
import { promises as fs } from "fs";
import path from "path";
import { titleKey } from "./filter";
import type { UpdateItem, UpdatesStore } from "./types";

const DATA_DIR = process.env.USVISA_DATA_DIR || path.join(process.cwd(), "data");
export const dataPath = (name: string) => path.join(DATA_DIR, name);
const DATA_FILE = path.join(DATA_DIR, "updates.json");

export async function readStore(): Promise<UpdatesStore> {
  try {
    const raw = await fs.readFile(DATA_FILE, "utf8");
    const parsed = JSON.parse(raw) as UpdatesStore;
    return {
      lastRefreshedAt: parsed.lastRefreshedAt ?? null,
      items: Array.isArray(parsed.items) ? parsed.items : [],
    };
  } catch {
    return { lastRefreshedAt: null, items: [] };
  }
}

/** Write to a temp file then rename, so readers never see a half-written file. */
export async function writeJsonAtomic(file: string, value: unknown): Promise<void> {
  await fs.mkdir(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.${randomBytes(4).toString("hex")}.tmp`;
  await fs.writeFile(tmp, `${JSON.stringify(value, null, 2)}\n`, "utf8");
  await fs.rename(tmp, file);
}

export function writeStore(store: UpdatesStore): Promise<void> {
  return writeJsonAtomic(DATA_FILE, store);
}

export function makeId(url: string, title: string): string {
  return createHash("sha1").update(`${url}|${title}`).digest("hex").slice(0, 16);
}

const DUP_WINDOW_MS = 3 * 24 * 60 * 60 * 1000;

function rank(item: UpdateItem): number {
  // Official beats news; a direct link beats a Google News redirect.
  return (item.sourceTier === "official" ? 2 : 0) + (item.url.includes("news.google.com") ? 0 : 1);
}

const byNewest = (a: UpdateItem, b: UpdateItem) =>
  new Date(b.publishedAt).getTime() - new Date(a.publishedAt).getTime();

/**
 * Merge and de-duplicate. Same id → incoming wins. Same normalized title within
 * a few days (Google News often gives one story several URLs) → keep the better copy.
 */
export function mergeItems(existing: UpdateItem[], incoming: UpdateItem[]): UpdateItem[] {
  const byId = new Map<string, UpdateItem>();
  for (const item of existing) byId.set(item.id, item);
  for (const item of incoming) byId.set(item.id, item);

  const kept: UpdateItem[] = [];
  const byTitle = new Map<string, number[]>(); // titleKey -> indexes into kept
  for (const item of [...byId.values()].sort(byNewest)) {
    const key = titleKey(item.title);
    const t = new Date(item.publishedAt).getTime();
    const matches = byTitle.get(key) ?? [];
    const dupIdx = matches.find(
      (i) => Math.abs(new Date(kept[i].publishedAt).getTime() - t) <= DUP_WINDOW_MS,
    );
    if (dupIdx === undefined) {
      byTitle.set(key, [...matches, kept.length]);
      kept.push(item);
    } else if (rank(item) > rank(kept[dupIdx])) {
      kept[dupIdx] = item;
    }
  }

  return kept.sort(byNewest);
}
