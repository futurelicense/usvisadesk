import { MEDIA_PART_BYTES } from "@/lib/social";

async function json<T>(res: Response): Promise<T> {
  const data = (await res.json().catch(() => null)) as (T & { error?: string }) | null;
  if (!res.ok) throw new Error(data?.error ?? `Upload failed (HTTP ${res.status}).`);
  return data as T;
}

/** Sends a file to the server in parts (hosts cap request sizes) and returns its id. */
export async function uploadMedia(blob: Blob, kind: "video" | "image", onProgress: (p: number) => void): Promise<string> {
  const mime = kind === "video" ? "video/mp4" : "image/jpeg";
  const start = await json<{ id: string; partSize: number; parts: number }>(
    await fetch("/api/social/media", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ kind, mime, size: blob.size }) }),
  );
  const size = start.partSize || MEDIA_PART_BYTES;
  for (let n = 0; n < start.parts; n++) {
    const part = blob.slice(n * size, Math.min(blob.size, (n + 1) * size));
    let ok = false;
    for (let attempt = 0; attempt < 3 && !ok; attempt++) {
      const res = await fetch(`/api/social/media/${start.id}/parts/${n}`, { method: "PUT", headers: { "Content-Type": "application/octet-stream" }, body: part }).catch(() => null);
      if (res?.ok) ok = true;
      else if (res && res.status < 500) await json(res);
      else await new Promise((r) => setTimeout(r, 800 * (attempt + 1)));
    }
    if (!ok) throw new Error("The upload kept failing. Check your connection and try again.");
    onProgress((n + 1) / start.parts);
  }
  await json(await fetch(`/api/social/media/${start.id}/complete`, { method: "POST" }));
  return start.id;
}

/** Instagram takes JPEG photos only. */
export async function toJpeg(blob: Blob): Promise<Blob> {
  if (blob.type === "image/jpeg") return blob;
  const bitmap = await createImageBitmap(blob);
  const canvas = document.createElement("canvas");
  canvas.width = bitmap.width;
  canvas.height = bitmap.height;
  const g = canvas.getContext("2d")!;
  g.fillStyle = "#ffffff";
  g.fillRect(0, 0, canvas.width, canvas.height);
  g.drawImage(bitmap, 0, 0);
  bitmap.close();
  return new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("Couldn't make a JPEG."))), "image/jpeg", 0.92));
}
