"use client";

import { fitWithin, hasTransparency, removeSolidBackground } from "./image-tools";

/** Longest side kept for uploads: plenty for a 1080 px post, and quick to store and load. */
export const MAX_IMAGE_SIDE = 2000;
const MAX_UPLOAD_BYTES = 3_800_000;
export const ACCEPTED_TYPES = ["image/png", "image/jpeg", "image/webp"];
const MAX_INPUT_BYTES = 25_000_000;

export class ImageError extends Error {}

function newCanvas(width: number, height: number): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  return canvas;
}

/** Reads a chosen file into a canvas, scaled down to a sensible size. */
export async function loadImageFile(file: File, maxSide = MAX_IMAGE_SIDE): Promise<HTMLCanvasElement> {
  if (!ACCEPTED_TYPES.includes(file.type)) throw new ImageError("Use a PNG, JPEG, or WebP image.");
  if (file.size > MAX_INPUT_BYTES) throw new ImageError("That file is over 25 MB. Please use a smaller image.");
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file);
  } catch {
    throw new ImageError("That image couldn't be read. Try a different file.");
  }
  const size = fitWithin(bitmap.width, bitmap.height, maxSide);
  const canvas = newCanvas(size.width, size.height);
  canvas.getContext("2d")!.drawImage(bitmap, 0, 0, size.width, size.height);
  bitmap.close();
  return canvas;
}

export function copyCanvas(source: HTMLCanvasElement): HTMLCanvasElement {
  const canvas = newCanvas(source.width, source.height);
  canvas.getContext("2d")!.drawImage(source, 0, 0);
  return canvas;
}

/** Instant removal of a white or other solid background. Returns a new canvas. */
export function solidCutout(source: HTMLCanvasElement, tolerance: number): { canvas: HTMLCanvasElement; cleared: number } {
  const canvas = copyCanvas(source);
  const ctx = canvas.getContext("2d", { willReadFrequently: true })!;
  const image = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const cleared = removeSolidBackground({ data: image.data, width: image.width, height: image.height }, tolerance);
  ctx.putImageData(image, 0, 0);
  return { canvas, cleared };
}

const toBlob = (canvas: HTMLCanvasElement, type: string, quality?: number) =>
  new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, type, quality));

/**
 * Encodes for upload. WebP keeps transparency and stays small; browsers that can't encode WebP
 * fall back to PNG (transparent) or JPEG (opaque). Large results are scaled down until they fit.
 */
export async function encodeForUpload(source: HTMLCanvasElement): Promise<{ blob: Blob; width: number; height: number }> {
  let canvas = source;
  const ctx = canvas.getContext("2d", { willReadFrequently: true })!;
  const transparent = hasTransparency(ctx.getImageData(0, 0, canvas.width, canvas.height));
  for (let attempt = 0; attempt < 4; attempt++) {
    let blob = await toBlob(canvas, "image/webp", 0.88);
    if (!blob || blob.type !== "image/webp") blob = await toBlob(canvas, transparent ? "image/png" : "image/jpeg", 0.88);
    if (blob && blob.size <= MAX_UPLOAD_BYTES) return { blob, width: canvas.width, height: canvas.height };
    const size = fitWithin(canvas.width, canvas.height, Math.round(Math.max(canvas.width, canvas.height) * 0.75));
    const smaller = newCanvas(size.width, size.height);
    smaller.getContext("2d")!.drawImage(canvas, 0, 0, size.width, size.height);
    canvas = smaller;
  }
  throw new ImageError("That image is too large to upload, even after resizing.");
}

/** Uploads to the workspace's image store. */
export async function uploadImage(canvas: HTMLCanvasElement): Promise<{ assetId: string; width: number; height: number }> {
  const { blob, width, height } = await encodeForUpload(canvas);
  const res = await fetch("/api/assets", {
    method: "POST",
    headers: { "Content-Type": blob.type, "X-Image-Width": String(width), "X-Image-Height": String(height) },
    body: blob,
  });
  const data = (await res.json().catch(() => null)) as { id?: string; error?: string } | null;
  if (!res.ok || !data?.id) throw new ImageError(data?.error ?? `The upload failed (HTTP ${res.status}).`);
  return { assetId: data.id, width, height };
}

/** Loads an already-uploaded image into a canvas, for editing it again. */
export async function loadImageUrl(url: string): Promise<HTMLCanvasElement> {
  const res = await fetch(url);
  if (!res.ok) throw new ImageError("That image couldn't be loaded.");
  const bitmap = await createImageBitmap(await res.blob());
  const canvas = newCanvas(bitmap.width, bitmap.height);
  canvas.getContext("2d")!.drawImage(bitmap, 0, 0);
  bitmap.close();
  return canvas;
}
