"use client";

import { useEffect, useRef, useState } from "react";
import { Icon } from "@/components/shell/icons";
import { REEL_HEIGHT, REEL_WIDTH, type SceneKind } from "@/lib/studio/reel";
import { drawReel, loadReelAssets, reelLength, reelScenes, type ReelAssets, type ReelContent } from "./reel-draw";

const SCENE_LABEL: Record<SceneKind, string> = { hook: "Hook", stat: "Figure", details: "Details", outro: "Outro" };

/** A looping preview of the reel, with its sound, drawn with the same code that makes the video. */
export function ReelPlayer({ content, width, onAssets }: { content: ReelContent; width: number; onAssets?: (a: ReelAssets) => void }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [assets, setAssets] = useState<ReelAssets | null>(null);
  const [playing, setPlaying] = useState(() => typeof window === "undefined" || !window.matchMedia("(prefers-reduced-motion: reduce)").matches);
  const [muted, setMuted] = useState(false);
  const [time, setTime] = useState(0);
  const timeRef = useRef(0);
  const contentRef = useRef(content);
  const audioCtx = useRef<AudioContext | null>(null);
  const audioSrc = useRef<AudioBufferSourceNode | null>(null);
  const gain = useRef<GainNode | null>(null);
  const length = reelLength(content);
  const scenes = content.timing?.scenes ?? reelScenes(content.design, content.motion);
  const audio = content.timing?.audio ?? null;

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
    if (timeRef.current >= length) timeRef.current = 0;
    if (ctx && assets) drawReel(ctx, timeRef.current, content, assets);
  }, [content, assets, length]);

  useEffect(() => {
    if (gain.current) gain.current.gain.value = muted ? 0 : 1;
  }, [muted]);

  useEffect(() => {
    if (!playing || !assets) return;
    let frame = 0;
    let shown = 0;
    let last = performance.now();
    // With sound, the audio clock leads, so picture and voice never drift apart.
    let startedAt = 0;
    const startAudio = (offset: number) => {
      audioSrc.current?.stop();
      audioSrc.current = null;
      if (!audio) return;
      const ctx = (audioCtx.current ??= new AudioContext());
      void ctx.resume();
      if (!gain.current) {
        gain.current = ctx.createGain();
        gain.current.connect(ctx.destination);
      }
      gain.current.gain.value = muted ? 0 : 1;
      const src = ctx.createBufferSource();
      src.buffer = audio;
      src.connect(gain.current);
      src.start(0, Math.min(offset, audio.duration - 0.01));
      audioSrc.current = src;
      startedAt = ctx.currentTime - offset;
    };
    startAudio(timeRef.current);
    const tick = (now: number) => {
      const len = reelLength(contentRef.current);
      if (audio && audioCtx.current) {
        timeRef.current = audioCtx.current.currentTime - startedAt;
        if (timeRef.current >= len) {
          timeRef.current = 0;
          startAudio(0);
        }
      } else {
        timeRef.current = (timeRef.current + (now - last) / 1000) % len;
      }
      last = now;
      const ctx = canvas.current?.getContext("2d");
      if (ctx) drawReel(ctx, timeRef.current, contentRef.current, assets);
      if (now - shown > 120) {
        shown = now;
        setTime(timeRef.current);
      }
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(frame);
      audioSrc.current?.stop();
      audioSrc.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- muting is handled by the gain node
  }, [playing, assets, audio]);

  useEffect(
    () => () => {
      void audioCtx.current?.close();
    },
    [],
  );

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
            value={Math.min(time, length)}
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
                  seek(s.start + Math.min(0.9, (s.end - s.start) / 2));
                }}
              >
                {SCENE_LABEL[s.kind]}
              </button>
            ))}
          </div>
        </div>
        {audio ? (
          <button type="button" className="reel-mute" onClick={() => setMuted((m) => !m)} aria-pressed={muted} aria-label={muted ? "Unmute" : "Mute"}>
            {muted ? "🔇" : "🔊"}
          </button>
        ) : null}
        <span className="reel-time s-mono">
          {Math.min(time, length).toFixed(1)}s / {length.toFixed(length % 1 ? 1 : 0)}s
        </span>
      </div>
    </div>
  );
}
