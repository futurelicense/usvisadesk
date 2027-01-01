"use client";

import { useEffect, useRef, useState } from "react";
import { Icon } from "@/components/shell/icons";
import { REEL_HEIGHT, REEL_WIDTH, type SceneKind } from "@/lib/studio/reel";
import { drawReel, loadReelAssets, reelScenes, type ReelAssets, type ReelContent } from "./reel-draw";

const SCENE_LABEL: Record<SceneKind, string> = { hook: "Hook", stat: "Figure", details: "Details", outro: "Outro" };

/** A looping preview of the reel, drawn with the same code that makes the video. */
export function ReelPlayer({ content, width, onAssets }: { content: ReelContent; width: number; onAssets?: (a: ReelAssets) => void }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [assets, setAssets] = useState<ReelAssets | null>(null);
  const [playing, setPlaying] = useState(() => typeof window === "undefined" || !window.matchMedia("(prefers-reduced-motion: reduce)").matches);
  const [time, setTime] = useState(0);
  const timeRef = useRef(0);
  const contentRef = useRef(content);
  const length = content.motion.length;
  const scenes = reelScenes(content.design, content.motion);

  useEffect(() => {
    contentRef.current = content;
  }, [content]);

  // Reload pictures and fonts only when the images themselves change.
  const imageKey = [content.design.background?.assetId, content.brand.logo?.length, content.design.font, ...content.design.images.map((i) => i.assetId)].join("|");
  useEffect(() => {
    let live = true;
    void loadReelAssets(contentRef.current.design, contentRef.current.brand).then((a) => {
      if (!live) return;
      setAssets(a);
      onAssets?.(a);
    });
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- reload on image changes only
  }, [imageKey]);

  // Draw the current frame whenever the content changes, playing or not.
  useEffect(() => {
    const ctx = canvas.current?.getContext("2d");
    if (ctx && assets) drawReel(ctx, timeRef.current, content, assets);
  }, [content, assets]);

  useEffect(() => {
    if (!playing || !assets) return;
    let frame = 0;
    let last = performance.now();
    let shown = 0;
    const tick = (now: number) => {
      const dt = (now - last) / 1000;
      last = now;
      timeRef.current = (timeRef.current + dt) % contentRef.current.motion.length;
      const ctx = canvas.current?.getContext("2d");
      if (ctx) drawReel(ctx, timeRef.current, contentRef.current, assets);
      // The scrubber only needs a few updates a second.
      if (now - shown > 120) {
        shown = now;
        setTime(timeRef.current);
      }
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [playing, assets]);

  function seek(t: number) {
    timeRef.current = Math.max(0, Math.min(length - 0.001, t));
    setTime(timeRef.current);
    const ctx = canvas.current?.getContext("2d");
    if (ctx && assets) drawReel(ctx, timeRef.current, contentRef.current, assets);
  }

  const height = (width * REEL_HEIGHT) / REEL_WIDTH;

  return (
    <div className="reel-player" style={{ width }}>
      <div className="reel-screen" style={{ width, height }}>
        <canvas ref={canvas} width={REEL_WIDTH} height={REEL_HEIGHT} style={{ width, height }} aria-label="Reel preview" role="img" />
        {!assets ? <span className="reel-loading s-mono">Loading…</span> : null}
        <button type="button" className="reel-big-play" onClick={() => setPlaying((p) => !p)} aria-label={playing ? "Pause" : "Play"}>
          {playing ? null : <span aria-hidden>▶</span>}
        </button>
      </div>
      <div className="reel-controls">
        <button type="button" className="reel-play" onClick={() => setPlaying((p) => !p)} aria-label={playing ? "Pause preview" : "Play preview"}>
          {playing ? <Icon name="pause" size={16} /> : <span aria-hidden>▶</span>}
        </button>
        <div className="reel-track">
          <input
            type="range"
            min={0}
            max={length}
            step={0.01}
            value={time}
            aria-label="Preview position"
            onChange={(e) => {
              setPlaying(false);
              seek(Number(e.target.value));
            }}
          />
          <div className="reel-scenes" aria-hidden>
            {scenes.map((s) => (
              <button
                key={s.kind}
                type="button"
                tabIndex={-1}
                style={{ left: `${(s.start / length) * 100}%`, width: `${((s.end - s.start) / length) * 100}%` }}
                onClick={() => {
                  setPlaying(false);
                  seek(s.start + 0.9);
                }}
              >
                {SCENE_LABEL[s.kind]}
              </button>
            ))}
          </div>
        </div>
        <span className="reel-time s-mono">
          {time.toFixed(1)}s / {length}s
        </span>
      </div>
    </div>
  );
}
