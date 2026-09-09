import { createHash } from "crypto";
import { promises as fs } from "fs";
import path from "path";
import type { UpdateItem, UpdatesStore } from "./types";

const DATA_DIR = path.join(process.cwd(), "data");
const DATA_FILE = path.join(DATA_DIR, "updates.json");

const EMPTY: UpdatesStore = {
  lastRefreshedAt: null,
  items: [],
};

export async function readStore(): Promise<UpdatesStore> {
  try {
    const raw = await fs.readFile(DATA_FILE, "utf8");
    const parsed = JSON.parse(raw) as UpdatesStore;
    return {
      lastRefreshedAt: parsed.lastRefreshedAt ?? null,
      items: Array.isArray(parsed.items) ? parsed.items : [],
    };
  } catch {
    return { ...EMPTY, items: [] };
  }
}

export async function writeStore(store: UpdatesStore): Promise<void> {
  await fs.mkdir(DATA_DIR, { recursive: true });
  await fs.writeFile(DATA_FILE, JSON.stringify(store, null, 2), "utf8");
}

export function makeId(url: string, title: string): string {
  return createHash("sha1").update(`${url}|${title}`).digest("hex").slice(0, 16);
}

export function mergeItems(existing: UpdateItem[], incoming: UpdateItem[]): UpdateItem[] {
  const byId = new Map<string, UpdateItem>();
  const byTitleDay = new Map<string, string>();

  const add = (item: UpdateItem) => {
    const day = item.publishedAt.slice(0, 10);
    const key = `${item.title.toLowerCase().slice(0, 80)}|${day}`;
    const priorId = byTitleDay.get(key);
    if (priorId && priorId !== item.id) {
      // Prefer official over news when titles collide same day.
      const prior = byId.get(priorId);
      if (prior && prior.sourceTier === "official" && item.sourceTier === "news") {
        return;
      }
      if (prior) byId.delete(priorId);
    }
    byTitleDay.set(key, item.id);
    byId.set(item.id, item);
  };

  for (const item of existing) add(item);
  for (const item of incoming) add(item);

  return [...byId.values()].sort(
    (a, b) => new Date(b.publishedAt).getTime() - new Date(a.publishedAt).getTime(),
  );
}
