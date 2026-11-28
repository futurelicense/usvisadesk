import { createHash } from "crypto";

/** The update id. Unchanged from the file-based feed, so existing links and drafts still resolve. */
export function makeId(url: string, title: string): string {
  return createHash("sha1").update(`${url}|${title}`).digest("hex").slice(0, 16);
}
