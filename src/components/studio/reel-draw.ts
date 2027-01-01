"use client";

import { readableOn } from "@/lib/studio/draft";
import { captionWindow } from "@/lib/studio/narration";
import type { ReelTiming } from "./reel-audio";
import {
  clamp01,
  detailLines,
  easeOutBack,
  enterProgress,
  exitProgress,
  formatCount,
  parseFigure,
  planScenes,
  REEL_HEIGHT,
  REEL_WIDTH,
  sceneAt,
  STYLE_TIMING,
  type Motion,
  type Scene,
} from "@/lib/studio/reel";
import type { Brand, Design } from "@/lib/studio/types";

const W = REEL_WIDTH;
const H = REEL_HEIGHT;
const M = 96;

export interface ReelAssets {
  background: HTMLImageElement | null;
  logo: HTMLImageElement | null;
  images: Map<string, HTMLImageElement>;
  fonts: { display: string; text: string };
}

export interface ReelContent {
  design: Design;
  brand: Brand;
  /** "Source: USCIS · Dec 30, 2026", or the post's reference. */
  source: string;
  motion: Motion;
  /** Set for narrated reels: scenes, captions and sound follow the voice. */
  timing?: ReelTiming | null;
}

/** How long the reel runs: the voiceover's length when there is one. */
export const reelLength = (c: ReelContent) => (c.timing ? c.timing.length : c.motion.length);

function loadImage(src: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.decoding = "async";
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

function cssFont(variable: string, fallback: string): string {
  const v = getComputedStyle(document.documentElement).getPropertyValue(variable).trim();
  return v ? `${v}, ${fallback}` : fallback;
}

/** Loads the pictures and fonts a reel needs, once, before drawing. */
export async function loadReelAssets(design: Design, brand: Brand): Promise<ReelAssets> {
  const serif = cssFont("--font-post-serif", "Georgia, serif");
  const sans = cssFont("--font-post-sans", "Arial, sans-serif");
  const fonts = design.font === "editorial" ? { display: serif, text: sans } : design.font === "classic" ? { display: "Georgia, serif", text: "Georgia, serif" } : { display: sans, text: sans };
  const [background, logo, ...pictures] = await Promise.all([
    design.background ? loadImage(`/api/assets/${design.background.assetId}`) : Promise.resolve(null),
    brand.logo ? loadImage(brand.logo) : Promise.resolve(null),
    ...design.images.map((i) => loadImage(`/api/assets/${i.assetId}`)),
    document.fonts?.load(`700 96px ${fonts.display}`).catch(() => null),
    document.fonts?.load(`500 40px ${fonts.text}`).catch(() => null),
  ]);
  const images = new Map<string, HTMLImageElement>();
  design.images.forEach((img, n) => {
    const el = pictures[n] as HTMLImageElement | null;
    if (el) images.set(img.id, el);
  });
  return { background: background as HTMLImageElement | null, logo: logo as HTMLImageElement | null, images, fonts };
}

export function reelScenes(design: Design, motion: Motion): Scene[] {
  return planScenes({ stat: design.stat, body: design.body }, motion.length);
}

function wrap(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string[] {
  const lines: string[] = [];
  for (const para of text.split(/\n+/)) {
    let line = "";
    for (const word of para.split(/\s+/).filter(Boolean)) {
      const next = line ? `${line} ${word}` : word;
      if (ctx.measureText(next).width > maxWidth && line) {
        lines.push(line);
        line = word;
      } else line = next;
    }
    if (line) lines.push(line);
  }
  return lines;
}

/** The largest size, from `start` down, at which the text fits in `maxLines` lines. */
function fitText(ctx: CanvasRenderingContext2D, text: string, font: (size: number) => string, start: number, min: number, maxWidth: number, maxLines: number) {
  let size = start;
  for (; size > min; size -= 4) {
    ctx.font = font(size);
    if (wrap(ctx, text, maxWidth).length <= maxLines) break;
  }
  ctx.font = font(size);
  return { size, lines: wrap(ctx, text, maxWidth) };
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
}

function withAlpha(hex: string, alpha: number): string {
  const v = parseInt(hex.replace("#", "").padEnd(6, "0").slice(0, 6), 16);
  return `rgba(${(v >> 16) & 255}, ${(v >> 8) & 255}, ${v & 255}, ${clamp01(alpha)})`;
}

/** Draws the reel at `t` seconds. Pure drawing: the same `t` always gives the same frame. */
export function drawReel(ctx: CanvasRenderingContext2D, t: number, content: ReelContent, assets: ReelAssets) {
  const { design, brand, motion } = content;
  const { background: bg, ink, accent } = design.palette;
  const timing = STYLE_TIMING[motion.style];
  const scenes = content.timing?.scenes ?? reelScenes(design, motion);
  const { scene, index, local } = sceneAt(scenes, t);
  const last = index === scenes.length - 1;
  const out = exitProgress(scene, t, last);
  const progress = t / reelLength(content);
  const captions = motion.captions && content.timing?.cues.length ? content.timing.cues : null;
  const display = (size: number, weight = 600) => `${weight} ${size}px ${assets.fonts.display}`;
  const text = (size: number, weight = 500) => `${weight} ${size}px ${assets.fonts.text}`;

  ctx.save();
  ctx.clearRect(0, 0, W, H);
  ctx.textBaseline = "alphabetic";

  // Background: color, then the photo with a slow push-in, then the darkening layer.
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);
  if (assets.background && design.background) {
    const img = assets.background;
    const zoom = 1.04 + 0.08 * progress;
    const scale = Math.max(W / img.width, H / img.height) * zoom;
    const dw = img.width * scale;
    const dh = img.height * scale;
    const dx = (W - dw) / 2;
    const dy = (H - dh) * (design.background.focusY / 100);
    ctx.drawImage(img, dx, dy, dw, dh);
    ctx.fillStyle = withAlpha(bg, design.background.dim);
    ctx.fillRect(0, 0, W, H);
  }

  // Slow drifting shapes in the accent color give the frame some life.
  ctx.save();
  ctx.globalAlpha = 0.12;
  ctx.strokeStyle = accent;
  ctx.lineWidth = 46;
  ctx.beginPath();
  ctx.arc(W * 0.92 - 60 * progress, H * 0.16 + 90 * progress, 300, 0, Math.PI * 2);
  ctx.stroke();
  ctx.globalAlpha = 0.08;
  ctx.fillStyle = accent;
  ctx.beginPath();
  ctx.arc(W * 0.05 + 80 * progress, H * 0.9 - 60 * progress, 260, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  // Story-style progress segments, one per scene.
  const gap = 10;
  const segW = (W - M * 2 - gap * (scenes.length - 1)) / scenes.length;
  scenes.forEach((s, i) => {
    const x = M + i * (segW + gap);
    ctx.fillStyle = withAlpha(ink, 0.22);
    roundRect(ctx, x, 64, segW, 8, 4);
    ctx.fill();
    const fill = i < index ? 1 : i > index ? 0 : clamp01((t - s.start) / (s.end - s.start));
    if (fill > 0) {
      ctx.fillStyle = ink;
      roundRect(ctx, x, 64, segW * fill, 8, 4);
      ctx.fill();
    }
  });

  // Brand row: logo and handle, always on screen.
  const brandLine = brand.handle || brand.name;
  let bx = M;
  if (assets.logo) {
    const h = 72;
    const w = Math.min(220, (assets.logo.width / assets.logo.height) * h);
    ctx.drawImage(assets.logo, bx, 110, w, h);
    bx += w + 22;
  }
  if (brandLine) {
    ctx.fillStyle = ink;
    ctx.font = text(36, 700);
    ctx.fillText(brandLine, bx, 158);
  }

  // Pictures placed behind the text.
  drawPictures(ctx, design, assets, false, t);

  ctx.globalAlpha = out;
  const enter = (delay: number) => timing.ease(enterProgress(local, delay, timing));
  const slide = (p: number) => (1 - p) * timing.travel;

  if (scene.kind === "hook") {
    const headlineText = design.headline.trim() || "Your headline";
    const measured = fitText(ctx, headlineText, (s) => display(s, 700), 112, 60, W - M * 2, 7);
    const blockH = (design.badge.trim() ? 90 : 0) + measured.lines.length * measured.size * 1.12 + 62;
    let y = Math.max(260, (H - blockH) / 2 - 60);
    if (design.badge.trim()) {
      const p = enter(0.1);
      ctx.font = text(34, 800);
      const label = design.badge.toUpperCase();
      const w = ctx.measureText(label).width + 56;
      ctx.save();
      ctx.globalAlpha = out * clamp01(p * 1.4);
      ctx.translate(M - (1 - p) * 80, y - 58);
      ctx.fillStyle = accent;
      roundRect(ctx, 0, 0, w, 76, 38);
      ctx.fill();
      ctx.fillStyle = readableOn(accent);
      ctx.fillText(label, 28, 51);
      ctx.restore();
      y += 90;
    }
    const { size, lines } = measured;
    const lh = size * 1.12;
    let word = 0;
    lines.forEach((line, li) => {
      let x = M;
      for (const w of line.split(" ")) {
        const p = enter(0.3 + word * timing.stagger);
        word++;
        ctx.save();
        ctx.globalAlpha = out * clamp01(p * 1.2);
        const wy = y + li * lh + size + slide(p);
        const s = timing.fromScale + (1 - timing.fromScale) * p;
        ctx.translate(x, wy);
        ctx.scale(s, s);
        ctx.fillStyle = ink;
        ctx.font = display(size, 700);
        ctx.fillText(w, 0, 0);
        ctx.restore();
        ctx.font = display(size, 700);
        x += ctx.measureText(`${w} `).width;
      }
    });
    // An accent underline grows once the headline is in.
    const lineP = enter(0.4 + word * timing.stagger);
    ctx.fillStyle = accent;
    roundRect(ctx, M, y + lines.length * lh + 50, (W - M * 2) * 0.35 * lineP, 12, 6);
    ctx.fill();
  }

  if (scene.kind === "stat") {
    const figure = parseFigure(design.stat);
    const count = enter(0.15);
    const label = design.badge.trim() || "Key figure";
    const statFit = fitText(ctx, design.stat, (s) => display(s, 800), 300, 110, W - M * 2, 2);
    const headFit = design.headline.trim() ? fitText(ctx, design.headline.trim(), (sz) => display(sz, 600), 56, 38, W - M * 2, 4) : null;
    const blockH = 60 + statFit.size * statFit.lines.length + (headFit ? 110 + headFit.lines.length * headFit.size * 1.2 : 0);
    const top = Math.max(260, (H - blockH) / 2 - 60);
    ctx.fillStyle = withAlpha(ink, 0.75 * enter(0));
    ctx.font = text(40, 700);
    ctx.fillText(label.toUpperCase(), M, top);
    const shown = figure ? formatCount(figure, clamp01((local - 0.15) / Math.min(1.4, (scene.end - scene.start) * 0.55))) : design.stat;
    const { size, lines } = statFit;
    ctx.save();
    ctx.globalAlpha = out * clamp01(count * 1.3);
    const s = timing.fromScale + (1 - timing.fromScale) * count;
    ctx.translate(M, top + 40 + size + slide(count));
    ctx.scale(s, s);
    ctx.fillStyle = accent;
    ctx.font = display(size, 800);
    if (lines.length > 1 || !figure) lines.forEach((l, i) => ctx.fillText(l, 0, i * size * 1.05));
    else ctx.fillText(shown, 0, 0);
    ctx.restore();
    if (headFit) {
      const p = enter(0.6);
      ctx.save();
      ctx.globalAlpha = out * p;
      ctx.font = display(headFit.size, 600);
      headFit.lines.forEach((l, i) => {
        ctx.fillStyle = ink;
        ctx.fillText(l, M, top + 40 + size * lines.length + 110 + i * headFit.size * 1.2 + slide(p));
      });
      ctx.restore();
    }
  }

  if (scene.kind === "details") {
    const fits = detailLines(design.body).map((item) => fitText(ctx, item, (s) => text(s, 600), 54, 38, W - M * 2 - 56, 5));
    const blockH = fits.reduce((sum, f) => sum + f.lines.length * f.size * 1.3 + 70, -70);
    let y = Math.max(260, (H - blockH) / 2 - 60);
    fits.forEach((fit, i) => {
      const p = enter(0.15 + i * (timing.stagger * 4 + 0.25));
      const lh = fit.size * 1.3;
      const h = fit.lines.length * lh;
      ctx.save();
      ctx.globalAlpha = out * p;
      ctx.translate(slide(p) * 1.5, 0);
      ctx.fillStyle = accent;
      roundRect(ctx, M, y + 8, 12, h - 8, 6);
      ctx.fill();
      ctx.fillStyle = ink;
      ctx.font = text(fit.size, 600);
      fit.lines.forEach((l, li) => ctx.fillText(l, M + 46, y + fit.size + li * lh));
      ctx.restore();
      y += h + 70;
    });
  }

  if (scene.kind === "outro") {
    const p1 = enter(0.1);
    const p2 = enter(0.35);
    const p3 = enter(0.6);
    const cy = H / 2 - 40;
    ctx.textAlign = "center";
    if (assets.logo) {
      ctx.save();
      ctx.globalAlpha = p1;
      const h = 180 * (timing.fromScale + (1 - timing.fromScale) * p1);
      const w = Math.min(560, (assets.logo.width / assets.logo.height) * h);
      ctx.drawImage(assets.logo, W / 2 - w / 2, cy - h - 40 + slide(p1), w, h);
      ctx.restore();
    }
    ctx.globalAlpha = p1;
    ctx.fillStyle = ink;
    ctx.font = display(84, 700);
    ctx.fillText(brandLine || "Stay informed", W / 2, cy + 60 + slide(p1));
    ctx.globalAlpha = p2;
    ctx.font = text(44, 600);
    ctx.fillStyle = accent;
    ctx.fillText("Follow for more updates", W / 2, cy + 150 + slide(p2));
    if (content.source) {
      ctx.globalAlpha = p3;
      ctx.fillStyle = withAlpha(ink, 0.85);
      const fit = fitText(ctx, content.source, (s) => text(s, 500), 34, 26, W - M * 2, 3);
      fit.lines.forEach((l, i) => ctx.fillText(l, W / 2, cy + 280 + i * fit.size * 1.3 + slide(p3)));
    }
    ctx.textAlign = "start";
  }

  ctx.globalAlpha = 1;

  // Pictures in front of the text.
  drawPictures(ctx, design, assets, true, t, Boolean(captions));

  // Captions follow the voice, a few words at a time, with the spoken word lit up.
  if (captions) {
    const win = captionWindow(captions, t);
    if (win) {
      const size = 58;
      ctx.font = text(size, 800);
      // Room for the highlight around the spoken word, so it doesn't touch its neighbours.
      const space = ctx.measureText(" ").width + 30;
      const widths = win.words.map((w) => ctx.measureText(w.word).width);
      const total = widths.reduce((a, b) => a + b, 0) + space * (widths.length - 1);
      const scale = Math.min(1, (W - M * 2) / total);
      const y = 1560;
      ctx.save();
      ctx.translate(W / 2, y);
      ctx.scale(scale, scale);
      let x = -total / 2;
      win.words.forEach((w, i) => {
        const active = i === win.active;
        if (active) {
          ctx.fillStyle = accent;
          roundRect(ctx, x - 14, -size + 4, widths[i] + 28, size + 24, 14);
          ctx.fill();
        }
        ctx.lineWidth = 10;
        ctx.lineJoin = "round";
        ctx.strokeStyle = withAlpha(bg, active ? 0 : 0.85);
        if (!active) ctx.strokeText(w.word, x, 0);
        ctx.fillStyle = active ? readableOn(accent) : ink;
        ctx.fillText(w.word, x, 0);
        x += widths[i] + space;
      });
      ctx.restore();
    }
  }

  // The disclaimer stays readable at the bottom of every frame.
  if (design.disclaimer.trim()) {
    ctx.fillStyle = withAlpha(ink, 0.72);
    const fit = fitText(ctx, design.disclaimer, (s) => text(s, 500), 28, 22, W - M * 2, 3);
    const lh = fit.size * 1.35;
    fit.lines.forEach((l, i) => ctx.fillText(l, M, H - 110 - (fit.lines.length - 1 - i) * lh));
  }
  ctx.restore();
}

/**
 * Pictures set behind the text keep their place as a backdrop. Pictures in front get their own
 * area in the lower part of the frame, because the reel's text moves and would be covered.
 */
function drawPictures(ctx: CanvasRenderingContext2D, design: Design, assets: ReelAssets, front: boolean, t: number, captions = false) {
  const list = design.images.filter((i) => i.front === front && assets.images.has(i.id));
  if (!list.length) return;
  if (!front) {
    list.forEach((img, n) => {
      const el = assets.images.get(img.id)!;
      const float = Math.sin(t * 1.1 + n) * 10;
      ctx.save();
      ctx.globalAlpha = img.opacity * clamp01(t / 0.6);
      ctx.drawImage(el, img.x, img.y + float, img.width, img.width * img.aspect);
      ctx.restore();
    });
    return;
  }
  // With captions at the bottom, pictures sit in a smaller area just above them.
  const slotTop = captions ? 1250 : 1330;
  const slotBottom = captions ? 1460 : 1740;
  const gap = 40;
  const maxH = slotBottom - slotTop;
  const maxW = (W - M * 2 - gap * (list.length - 1)) / list.length;
  const sizes = list.map((img) => {
    const w = Math.min(maxW, maxH / img.aspect, 560);
    return { img, w, h: w * img.aspect };
  });
  const total = sizes.reduce((sum, s) => sum + s.w, 0) + gap * (sizes.length - 1);
  let x = (W - total) / 2;
  sizes.forEach(({ img, w, h }, n) => {
    const el = assets.images.get(img.id)!;
    const pop = easeOutBack(clamp01((t - 0.3 - n * 0.15) / 0.5));
    const float = Math.sin(t * 1.3 + n) * 8;
    const cx = x + w / 2;
    const cy = slotBottom - h / 2 + float;
    ctx.save();
    ctx.globalAlpha = img.opacity * clamp01(pop * 1.5);
    ctx.translate(cx, cy);
    ctx.scale(0.6 + 0.4 * pop, 0.6 + 0.4 * pop);
    ctx.drawImage(el, -w / 2, -h / 2, w, h);
    ctx.restore();
    x += w + gap;
  });
}

export type ReelEncodeResult = { blob: Blob; extension: "mp4" | "webm"; audio: "aac" | "opus" | null };

/**
 * Renders every frame and encodes an MP4 in the browser. Falls back to WebM where the
 * browser can't encode H.264. `onProgress` gets 0 to 1.
 */
export async function encodeReel(content: ReelContent, assets: ReelAssets, fps: number, onProgress: (p: number) => void): Promise<ReelEncodeResult> {
  const { Output, Mp4OutputFormat, WebMOutputFormat, BufferTarget, CanvasSource, AudioBufferSource, QUALITY_HIGH, canEncodeVideo, canEncodeAudio } =
    await import("mediabunny");
  const canvas = document.createElement("canvas");
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("no canvas");
  const mp4 = await canEncodeVideo("avc", { width: W, height: H });
  const webm = !mp4 && (await canEncodeVideo("vp9", { width: W, height: H }));
  if (!mp4 && !webm) throw new Error("unsupported");
  const output = new Output({ format: mp4 ? new Mp4OutputFormat({ fastStart: "in-memory" }) : new WebMOutputFormat(), target: new BufferTarget() });
  const source = new CanvasSource(canvas, { codec: mp4 ? "avc" : "vp9", quality: QUALITY_HIGH });
  output.addVideoTrack(source, { frameRate: fps });
  // Sound: AAC in MP4 (what Instagram and TikTok expect), Opus in WebM.
  const audio = content.timing?.audio ?? null;
  let audioSource: InstanceType<typeof AudioBufferSource> | null = null;
  let audioCodec: "aac" | "opus" | null = null;
  if (audio) {
    const opts = { numberOfChannels: audio.numberOfChannels, sampleRate: audio.sampleRate };
    // Some browsers (open-source Chromium on Linux) can't make AAC; Opus in MP4 still plays
    // almost everywhere, though a few apps only accept AAC.
    if (mp4 && (await canEncodeAudio("aac", opts))) audioCodec = "aac";
    else if (await canEncodeAudio("opus", opts)) audioCodec = "opus";
    else throw new Error("no-audio");
    audioSource = new AudioBufferSource({ codec: audioCodec, quality: QUALITY_HIGH });
    output.addAudioTrack(audioSource);
  }
  await output.start();
  if (audioSource && audio) await audioSource.add(audio);
  const frames = Math.round(reelLength(content) * fps);
  for (let i = 0; i < frames; i++) {
    drawReel(ctx, i / fps, content, assets);
    await source.add(i / fps, 1 / fps);
    if (i % 6 === 0) onProgress(i / frames);
  }
  await output.finalize();
  onProgress(1);
  const buffer = output.target.buffer;
  if (!buffer) throw new Error("empty");
  return { blob: new Blob([buffer], { type: mp4 ? "video/mp4" : "video/webm" }), extension: mp4 ? "mp4" : "webm", audio: audioCodec };
}
