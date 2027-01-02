"use client";

import { useEffect, useRef } from "react";
import { REEL_HEIGHT, REEL_LOOKS, REEL_WIDTH, type ReelLook } from "@/lib/studio/reel";
import { drawReel, reelScenes, type ReelAssets, type ReelContent } from "./reel-draw";

const THUMB_W = 216;
const THUMB_H = (THUMB_W * REEL_HEIGHT) / REEL_WIDTH;

/** A moment in the hook when the headline is fully in, so each thumbnail shows the look. */
function thumbTime(content: ReelContent): number {
  const scenes = content.timing?.scenes ?? reelScenes(content.design, content.motion);
  const hook = scenes[0];
  return Math.max(hook.start, Math.min(hook.end - 0.4, hook.start + 2.2));
}

/** Reel looks as thumbnails of the user's own post, drawn with the same code as the video. */
export function ReelLookPicker({ content, assets, onChange }: { content: ReelContent; assets: ReelAssets | null; onChange: (look: ReelLook) => void }) {
  const canvases = useRef<Map<ReelLook, HTMLCanvasElement>>(new Map());
  const current = content.motion.look;

  useEffect(() => {
    if (!assets) return;
    const frame = requestAnimationFrame(() => {
      const t = thumbTime(content);
      for (const { id } of REEL_LOOKS) {
        const ctx = canvases.current.get(id)?.getContext("2d");
        if (!ctx) continue;
        ctx.setTransform(THUMB_W / REEL_WIDTH, 0, 0, THUMB_W / REEL_WIDTH, 0, 0);
        // Thumbnails leave the captions out: they'd be a fragment of a sentence.
        drawReel(ctx, t, { ...content, motion: { ...content.motion, look: id, captions: false } }, assets);
      }
    });
    return () => cancelAnimationFrame(frame);
  }, [content, assets]);

  return (
    <div className="reel-looks" role="radiogroup" aria-label="Reel look">
      {REEL_LOOKS.map((l) => (
        <button key={l.id} type="button" role="radio" aria-checked={current === l.id} className={current === l.id ? "active" : undefined} onClick={() => onChange(l.id)}>
          <canvas
            ref={(el) => {
              if (el) canvases.current.set(l.id, el);
              else canvases.current.delete(l.id);
            }}
            width={THUMB_W}
            height={THUMB_H}
            aria-hidden
          />
          <strong>{l.label}</strong>
          <small>{l.hint}</small>
        </button>
      ))}
    </div>
  );
}
