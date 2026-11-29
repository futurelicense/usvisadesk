"use client";

/**
 * AI background removal that runs entirely in the browser: images never leave the device.
 * The library and models load only when someone first uses them, then stay cached by the browser.
 * Every model here allows commercial use (MODNet and ormbg: Apache 2.0; BiRefNet: MIT).
 */

export type CutoutKind = "person" | "object";

interface ModelChoice {
  id: string;
  dtype: "q8" | "uint8" | "fp16" | "fp32";
  device: "wasm" | "webgpu";
  size: string;
}

/**
 * People use MODNet, which is small and fast everywhere. Products use BiRefNet, which needs a
 * graphics card (WebGPU) to fit in memory; without one, they fall back to ormbg on the CPU.
 */
const MODELS: Record<CutoutKind, ModelChoice[]> = {
  person: [{ id: "Xenova/modnet", dtype: "q8", device: "wasm", size: "about 7 MB" }],
  object: [
    { id: "onnx-community/BiRefNet_lite-ONNX", dtype: "fp16", device: "webgpu", size: "about 115 MB" },
    { id: "onnx-community/ormbg-ONNX", dtype: "uint8", device: "wasm", size: "about 44 MB" },
  ],
};

export const CUTOUT_LABELS: Record<CutoutKind, string> = {
  person: "People and headshots",
  object: "Products and objects",
};

export interface CutoutProgress {
  stage: "loading" | "working";
  /** 0 to 100 while downloading the model; undefined when not known. */
  percent?: number;
}

type Segmenter = (input: HTMLCanvasElement) => Promise<{ toCanvas(): HTMLCanvasElement }>;
const loaded = new Map<string, Promise<Segmenter>>();
/** Models that failed on this device, so later runs go straight to the fallback. */
const failed = new Set<string>();

let gpu: Promise<boolean> | null = null;
function hasWebGpu(): Promise<boolean> {
  gpu ??= (async () => {
    const nav = navigator as Navigator & { gpu?: { requestAdapter(): Promise<unknown> } };
    if (!nav.gpu) return false;
    try {
      return Boolean(await nav.gpu.requestAdapter());
    } catch {
      return false;
    }
  })();
  return gpu;
}

/** The model this device will download for a kind, for the size shown before the first run. */
export async function modelFor(kind: CutoutKind): Promise<ModelChoice> {
  const webgpu = await hasWebGpu();
  return MODELS[kind].find((m) => !failed.has(m.id) && (m.device === "wasm" || webgpu)) ?? MODELS[kind][MODELS[kind].length - 1];
}

async function loadSegmenter(model: ModelChoice, onProgress: (p: CutoutProgress) => void): Promise<Segmenter> {
  const { pipeline } = await import("@huggingface/transformers");
  const files = new Map<string, { loaded: number; total: number }>();
  const segmenter = await pipeline("background-removal", model.id, {
    dtype: model.dtype,
    device: model.device,
    progress_callback: (info: { status?: string; file?: string; loaded?: number; total?: number }) => {
      if (info.status !== "progress" || !info.file || !info.total) return;
      files.set(info.file, { loaded: info.loaded ?? 0, total: info.total });
      const sum = [...files.values()].reduce((a, f) => ({ loaded: a.loaded + f.loaded, total: a.total + f.total }), { loaded: 0, total: 0 });
      onProgress({ stage: "loading", percent: Math.round((100 * sum.loaded) / sum.total) });
    },
  });
  return segmenter as unknown as Segmenter;
}

async function run(model: ModelChoice, source: HTMLCanvasElement, onProgress: (p: CutoutProgress) => void) {
  const key = `${model.id}:${model.device}`;
  if (!loaded.has(key)) {
    const promise = loadSegmenter(model, onProgress);
    loaded.set(key, promise);
    // A failed download can be retried.
    promise.catch(() => loaded.delete(key));
  }
  const segmenter = await loaded.get(key)!;
  onProgress({ stage: "working" });
  return (await segmenter(source)).toCanvas();
}

export async function aiCutout(
  source: HTMLCanvasElement,
  kind: CutoutKind,
  onProgress: (p: CutoutProgress) => void = () => {},
): Promise<HTMLCanvasElement> {
  let lastError: unknown;
  for (let attempt = 0; attempt < MODELS[kind].length; attempt++) {
    const model = await modelFor(kind);
    try {
      return await run(model, source, onProgress);
    } catch (error) {
      lastError = error;
      // Out of memory or no graphics support: try the next model for this kind, if there is one.
      if (model === MODELS[kind][MODELS[kind].length - 1]) break;
      console.warn(`Background removal with ${model.id} failed; trying a lighter model.`, error);
      failed.add(model.id);
      onProgress({ stage: "loading" });
    }
  }
  throw lastError;
}
