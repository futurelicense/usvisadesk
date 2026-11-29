"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { aiCutout, CUTOUT_LABELS, modelFor, type CutoutKind, type CutoutProgress } from "@/lib/studio/ai-cutout";
import { ImageError, loadImageFile, loadImageUrl, solidCutout, uploadImage } from "@/lib/studio/image-client";

/** Share of pixels that stay visible, sampled for speed. */
function opaqueShare(canvas: HTMLCanvasElement): number {
  const data = canvas.getContext("2d", { willReadFrequently: true })!.getImageData(0, 0, canvas.width, canvas.height).data;
  let kept = 0;
  let total = 0;
  for (let i = 3; i < data.length; i += 4 * 7) {
    total++;
    if (data[i] > 32) kept++;
  }
  return total ? kept / total : 0;
}

export type PrepSource = { file: File } | { url: string };

interface Props {
  source: PrepSource;
  /** Background photos skip the cutout tools: a transparent background photo makes no sense. */
  purpose: "background" | "layer";
  onDone: (result: { assetId: string; width: number; height: number }) => void;
  onCancel: () => void;
}

type Tool = "original" | "solid" | "ai";

/** Prepares an image before it goes on a post: optional background removal, then upload. */
export function ImagePrepDialog({ source, purpose, onDone, onCancel }: Props) {
  const [original, setOriginal] = useState<HTMLCanvasElement | null>(null);
  const [result, setResult] = useState<HTMLCanvasElement | null>(null);
  const [tool, setTool] = useState<Tool>("original");
  const [tolerance, setTolerance] = useState(40);
  const [kind, setKind] = useState<CutoutKind>("person");
  const [progress, setProgress] = useState<CutoutProgress | null>(null);
  const [busy, setBusy] = useState<"loading" | "processing" | "uploading" | null>("loading");
  const [error, setError] = useState<string | null>(null);
  const preview = useRef<HTMLCanvasElement>(null);
  const dialog = useRef<HTMLDivElement>(null);
  const aiRun = useRef(0);
  const [modelSize, setModelSize] = useState<string | null>(null);

  // Show the download size for the model this device will use.
  useEffect(() => {
    let active = true;
    modelFor(kind).then((m) => active && setModelSize(m.size));
    return () => {
      active = false;
    };
  }, [kind]);

  // Read the image once.
  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const canvas = "file" in source ? await loadImageFile(source.file) : await loadImageUrl(source.url);
        if (!active) return;
        setOriginal(canvas);
        setResult(canvas);
      } catch (err) {
        if (active) setError(err instanceof ImageError ? err.message : "That image couldn't be read.");
      } finally {
        if (active) setBusy(null);
      }
    })();
    return () => {
      active = false;
    };
  }, [source]);

  // Draw the current result into the preview.
  useEffect(() => {
    const view = preview.current;
    if (!view || !result) return;
    const scale = Math.min(1, 520 / result.width, 420 / result.height);
    view.width = Math.round(result.width * scale);
    view.height = Math.round(result.height * scale);
    const ctx = view.getContext("2d")!;
    ctx.clearRect(0, 0, view.width, view.height);
    ctx.drawImage(result, 0, 0, view.width, view.height);
  }, [result]);

  // Focus starts inside the dialog and returns to where it was on close.
  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    dialog.current?.focus();
    return () => before?.focus?.();
  }, []);

  const cancel = () => {
    if (busy !== "uploading") onCancel();
  };
  const cancelRef = useRef(cancel);
  useEffect(() => {
    cancelRef.current = cancel;
  });

  // Escape works even when focus has left the dialog (a disabled button drops focus to the page).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.preventDefault();
      cancelRef.current();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);

  function onDialogKey(e: React.KeyboardEvent<HTMLDivElement>) {
    if (e.key !== "Tab") return;
    // Keep Tab inside the dialog.
    const focusable = [...e.currentTarget.querySelectorAll<HTMLElement>("button:not(:disabled), input:not(:disabled)")];
    if (!focusable.length) return;
    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    if (e.shiftKey && (document.activeElement === first || document.activeElement === e.currentTarget)) {
      e.preventDefault();
      last.focus();
    } else if (!e.shiftKey && document.activeElement === last) {
      e.preventDefault();
      first.focus();
    }
  }

  function applySolid(value: number) {
    if (!original) return;
    setTolerance(value);
    const { canvas, cleared } = solidCutout(original, value);
    setResult(canvas);
    setError(cleared ? null : "No solid background was found around the edge. Try the AI cutout instead.");
  }

  async function applyAi(nextKind: CutoutKind) {
    if (!original) return;
    const run = ++aiRun.current;
    setKind(nextKind);
    setBusy("processing");
    setError(null);
    setProgress({ stage: "loading" });
    try {
      const canvas = await aiCutout(original, nextKind, (p) => run === aiRun.current && setProgress(p));
      if (run !== aiRun.current) return;
      const kept = opaqueShare(canvas);
      if (kept < 0.01) {
        // The model found no subject: keep the image rather than hand back an empty picture.
        setResult(original);
        setError(
          nextKind === "person"
            ? "No person was found in this image. Try “Products and objects”, or the solid background tool."
            : "No clear subject was found in this image. Try the solid background tool instead.",
        );
      } else {
        setResult(canvas);
      }
    } catch (err) {
      console.error("AI cutout failed:", err);
      if (run === aiRun.current) setError("The AI cutout couldn't run in this browser. Try the solid background tool, or a different browser.");
    } finally {
      if (run === aiRun.current) {
        setBusy(null);
        setProgress(null);
        requestAnimationFrame(() => {
          if (!dialog.current?.contains(document.activeElement)) dialog.current?.focus();
        });
      }
    }
  }

  function choose(next: Tool) {
    setTool(next);
    setError(null);
    if (!original) return;
    if (next === "original") setResult(original);
    if (next === "solid") applySolid(tolerance);
    if (next === "ai") void applyAi(kind);
  }

  async function confirm() {
    if (!result) return;
    setBusy("uploading");
    setError(null);
    try {
      onDone(await uploadImage(result));
    } catch (err) {
      setError(err instanceof ImageError ? err.message : "The upload failed. Try again.");
      setBusy(null);
    }
  }

  const working = busy === "processing";
  const progressLabel =
    progress?.stage === "loading"
      ? `Downloading the ${kind === "person" ? "people" : "product"} model${progress.percent !== undefined ? ` · ${progress.percent}%` : "…"}`
      : progress?.stage === "working"
        ? "Removing the background…"
        : null;

  return createPortal(
    <div className="prep-layer">
      <div className="prep-scrim" onClick={cancel} aria-hidden />
      <div ref={dialog} className="prep" role="dialog" aria-modal="true" aria-labelledby="prep-title" tabIndex={-1} onKeyDown={onDialogKey}>
        <h2 id="prep-title">{purpose === "background" ? "Background photo" : "Prepare image"}</h2>

        <div className="prep-preview" aria-live="polite">
          {busy === "loading" ? <p className="muted">Reading the image…</p> : <canvas ref={preview} aria-label="Preview" />}
          {working ? <div className="prep-working">{progressLabel ?? "Working…"}</div> : null}
        </div>
        {working && progress?.stage === "loading" && progress.percent !== undefined ? (
          <progress className="prep-progress" max={100} value={progress.percent} aria-label="Model download" />
        ) : null}

        {purpose === "layer" && original ? (
          <div className="prep-tools" role="group" aria-label="Background">
            <button type="button" aria-pressed={tool === "original"} className={tool === "original" ? "active" : undefined} onClick={() => choose("original")} disabled={working}>
              Keep background
            </button>
            <button type="button" aria-pressed={tool === "solid"} className={tool === "solid" ? "active" : undefined} onClick={() => choose("solid")} disabled={working}>
              Remove solid background
            </button>
            <button type="button" aria-pressed={tool === "ai"} className={tool === "ai" ? "active" : undefined} onClick={() => choose("ai")} disabled={working}>
              AI cutout
            </button>
          </div>
        ) : null}

        {tool === "solid" && original ? (
          <label className="field">
            <span>How much to remove: {tolerance}</span>
            <input type="range" min={5} max={120} value={tolerance} onChange={(e) => applySolid(Number(e.target.value))} />
            <small className="muted">Best for logos and products on a plain white or colored background. Instant.</small>
          </label>
        ) : null}

        {tool === "ai" && original ? (
          <div className="prep-ai">
            <div className="chip-row" role="group" aria-label="What's in the photo">
              {(Object.keys(CUTOUT_LABELS) as CutoutKind[]).map((k) => (
                <button key={k} type="button" aria-pressed={kind === k} className={kind === k ? "active" : undefined} onClick={() => void applyAi(k)} disabled={working}>
                  {CUTOUT_LABELS[k]}
                </button>
              ))}
            </div>
            <small className="muted">
              Runs in your browser; the image isn&apos;t sent anywhere. The first use downloads the model
              {modelSize ? ` (${modelSize})` : ""} once.
            </small>
          </div>
        ) : null}

        <p className="prep-rights muted small">Use images you own or have permission to use.</p>
        {error ? (
          <p className="ai-flag" role="alert">
            {error}
          </p>
        ) : null}

        <div className="prep-actions">
          <button type="button" className="ghost" onClick={cancel} disabled={busy === "uploading"}>
            Cancel
          </button>
          <button type="button" className="primary prep-confirm" onClick={() => void confirm()} disabled={!result || busy !== null}>
            {busy === "uploading" ? "Adding…" : purpose === "background" ? "Use as background" : "Add to post"}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
