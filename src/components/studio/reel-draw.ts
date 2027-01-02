"use client";

import { contrastRatio, readableOn } from "@/lib/studio/draft";
import { captionWindow } from "@/lib/studio/narration";
import type { ReelTiming } from "./reel-audio";
import {
  clamp01,
  detailLines,
  easeInOut,
  easeOutBack,
  easeOutCubic,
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
  type ReelLook,
  type Scene,
  type StyleTiming,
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

/** One line of text, shrunk until it fits `maxWidth` (a single long word included). */
function fitLine(ctx: CanvasRenderingContext2D, text: string, font: (size: number) => string, start: number, maxWidth: number) {
  let size = start;
  ctx.font = font(size);
  while (size > 24 && ctx.measureText(text).width > maxWidth) {
    size -= 4;
    ctx.font = font(size);
  }
  return { size, lines: [text] };
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
}

function withAlpha(hex: string, alpha: number): string {
  const v = parseInt(hex.replace("#", "").padEnd(6, "0").slice(0, 6), 16);
  return `rgba(${(v >> 16) & 255}, ${(v >> 8) & 255}, ${v & 255}, ${clamp01(alpha)})`;
}

/** Where a look puts the scene's words, and in what colors. */
interface Layout {
  /** Left edge and width of the text column. */
  x: number;
  w: number;
  /** Text blocks are centered between these, in canvas pixels. */
  top: number;
  bottom: number;
  align: "left" | "center";
  ink: string;
  accent: string;
  /** Text drawn on the accent color. */
  onAccent: string;
  upper: boolean;
  headWeight: number;
  headMax: number;
  /** How each details line is marked. */
  marker: "bar" | "number" | "rule" | "square";
  /** Words grow in with a bounce, whatever the motion style. */
  pop: boolean;
  /** The hook leaves the label out (the look shows it elsewhere). */
  noBadge: boolean;
  /** Text sits on a panel of this color. */
  panel: string | null;
  /** Solid with an accent edge, frosted glass, or a sticker with a hard shadow. */
  panelStyle: "solid" | "glass" | "sticker";
  /** Text glows in this color. */
  glow: string | null;
}

interface Env {
  ctx: CanvasRenderingContext2D;
  L: Layout;
  design: Design;
  timing: StyleTiming;
  local: number;
  scene: Scene;
  out: number;
  display: (size: number, weight?: number) => string;
  text: (size: number, weight?: number) => string;
}

const lerp = (a: number, b: number, p: number) => a + (b - a) * p;

/** The eased 0 → 1 entrance for something that starts `delay` seconds into the scene. */
function enterOf(e: Env, delay: number) {
  const raw = enterProgress(e.local, delay, e.timing);
  return e.L.pop ? easeOutBack(raw) : e.timing.ease(raw);
}
const slideOf = (e: Env, p: number) => (1 - Math.min(1, p)) * e.timing.travel;
const growOf = (e: Env, p: number) => (e.L.pop ? 0.45 + 0.55 * p : e.timing.fromScale + (1 - e.timing.fromScale) * p);
const placeBlock = (L: Layout, h: number) => Math.max(L.top, L.top + (L.bottom - L.top - h) / 2);
const lineX = (ctx: CanvasRenderingContext2D, L: Layout, line: string) => (L.align === "center" ? L.x + (L.w - ctx.measureText(line).width) / 2 : L.x);

/**
 * A solid panel behind a block of text. It slides in by `dx` (a short way from the left by
 * default); details panels pass their text's own slide so the two move together.
 */
function drawPanel(e: Env, x: number, y: number, w: number, h: number, p: number, dx = -(1 - clamp01(p)) * 160) {
  if (!e.L.panel) return;
  const { ctx } = e;
  ctx.save();
  ctx.globalAlpha = e.out * clamp01(p * 1.5);
  ctx.translate(dx, 0);
  ctx.shadowBlur = 0;
  ctx.shadowColor = "transparent";
  if (e.L.panelStyle === "glass") {
    ctx.fillStyle = withAlpha(e.L.panel, 0.55);
    roundRect(ctx, x, y, w, h, 40);
    ctx.fill();
    ctx.strokeStyle = withAlpha(e.L.ink, 0.28);
    ctx.lineWidth = 3;
    ctx.stroke();
  } else if (e.L.panelStyle === "sticker") {
    ctx.fillStyle = e.L.accent;
    roundRect(ctx, x + 18, y + 18, w, h, 28);
    ctx.fill();
    ctx.fillStyle = e.L.panel;
    roundRect(ctx, x, y, w, h, 28);
    ctx.fill();
    ctx.strokeStyle = e.L.ink;
    ctx.lineWidth = 8;
    ctx.stroke();
  } else {
    ctx.fillStyle = e.L.panel;
    roundRect(ctx, x, y, w, h, 18);
    ctx.fill();
    ctx.fillStyle = e.L.accent;
    roundRect(ctx, x, y, 14, h, 7);
    ctx.fill();
  }
  ctx.restore();
}

function drawHook(e: Env) {
  const { ctx, L, design } = e;
  const raw = design.headline.trim() || "Your headline";
  const headlineText = L.upper ? raw.toUpperCase() : raw;
  const badge = L.noBadge ? "" : design.badge.trim();
  const measured = fitText(ctx, headlineText, (s) => e.display(s, L.headWeight), L.headMax, 56, L.w, 7);
  const lh = measured.size * (L.upper ? 1.02 : 1.12);
  const blockH = (badge ? 90 : 0) + measured.lines.length * lh + 62;
  let y = placeBlock(L, blockH);
  const pad = 48;
  drawPanel(e, L.x - pad, y - pad - (badge ? 20 : 0), L.w + pad * 2, blockH + pad * 2 - 20, enterOf(e, 0));
  if (badge) {
    const p = enterOf(e, 0.1);
    ctx.font = e.text(34, 800);
    const label = badge.toUpperCase();
    const w = ctx.measureText(label).width + 56;
    const x = L.align === "center" ? L.x + (L.w - w) / 2 : L.x;
    ctx.save();
    ctx.globalAlpha = e.out * clamp01(p * 1.4);
    if (L.align === "center") {
      ctx.translate(x + w / 2, y - 20);
      ctx.scale(growOf(e, p), growOf(e, p));
      ctx.translate(-w / 2, -38);
    } else ctx.translate(x - (1 - p) * 80, y - 58);
    ctx.fillStyle = L.accent;
    roundRect(ctx, 0, 0, w, 76, 38);
    ctx.fill();
    ctx.fillStyle = L.onAccent;
    ctx.fillText(label, 28, 51);
    ctx.restore();
    y += 90;
  }
  const { size, lines } = measured;
  let word = 0;
  ctx.font = e.display(size, L.headWeight);
  lines.forEach((line, li) => {
    ctx.font = e.display(size, L.headWeight);
    let x = lineX(ctx, L, line);
    for (const w of line.split(" ")) {
      const p = enterOf(e, 0.3 + word * e.timing.stagger);
      word++;
      ctx.font = e.display(size, L.headWeight);
      const ww = ctx.measureText(w).width;
      ctx.save();
      ctx.globalAlpha = e.out * clamp01(p * 1.2);
      const wy = y + li * lh + size + slideOf(e, p);
      const s = growOf(e, p);
      // Pop from each word's middle; slide from its left edge.
      if (L.pop) {
        ctx.translate(x + ww / 2, wy - size * 0.35);
        ctx.scale(s, s);
        ctx.translate(-ww / 2, size * 0.35);
      } else {
        ctx.translate(x, wy);
        ctx.scale(s, s);
      }
      ctx.fillStyle = L.ink;
      ctx.fillText(w, 0, 0);
      ctx.restore();
      x += ctx.measureText(`${w} `).width;
    }
  });
  // An accent underline grows once the headline is in.
  const lineP = clamp01(enterOf(e, 0.4 + word * e.timing.stagger));
  const full = L.w * (L.align === "center" ? 0.25 : 0.35);
  const uw = full * lineP;
  ctx.globalAlpha = e.out;
  ctx.fillStyle = L.accent;
  roundRect(ctx, L.align === "center" ? L.x + (L.w - uw) / 2 : L.x, y + lines.length * lh + 50, uw, 12, 6);
  ctx.fill();
}

function drawStat(e: Env) {
  const { ctx, L, design } = e;
  const figure = parseFigure(design.stat);
  const count = enterOf(e, 0.15);
  const label = design.badge.trim() || "Key figure";
  const statFit = fitText(ctx, design.stat, (s) => e.display(s, 800), 300, 110, L.w, 2);
  const headFit = design.headline.trim() ? fitText(ctx, design.headline.trim(), (sz) => e.display(sz, 600), 56, 38, L.w, 4) : null;
  const blockH = 60 + statFit.size * statFit.lines.length + (headFit ? 110 + headFit.lines.length * headFit.size * 1.2 : 0);
  const top = placeBlock(L, blockH);
  drawPanel(e, L.x - 48, top - 100, L.w + 96, blockH + 160, enterOf(e, 0));
  ctx.globalAlpha = e.out;
  ctx.fillStyle = withAlpha(L.ink, 0.75 * clamp01(enterOf(e, 0)));
  ctx.font = e.text(40, 700);
  ctx.fillText(label.toUpperCase(), lineX(ctx, L, label.toUpperCase()), top);
  const progress = clamp01((e.local - 0.15) / Math.min(1.4, (e.scene.end - e.scene.start) * 0.55));
  const shown = figure ? formatCount(figure, progress) : design.stat;
  const { size, lines } = statFit;
  ctx.save();
  ctx.globalAlpha = e.out * clamp01(count * 1.3);
  ctx.font = e.display(size, 800);
  const drawn = lines.length > 1 || !figure ? lines : [shown];
  // Center on the finished figure so a counting number doesn't wobble.
  const finalW = Math.max(...(lines.length > 1 || !figure ? lines : [design.stat]).map((l) => ctx.measureText(l).width));
  const x0 = L.align === "center" ? L.x + (L.w - finalW) / 2 : L.x;
  const s = growOf(e, count);
  ctx.translate(x0 + (L.align === "center" ? finalW / 2 : 0), top + 40 + size + slideOf(e, count));
  ctx.scale(s, s);
  ctx.fillStyle = L.accent;
  drawn.forEach((l, i) => ctx.fillText(l, L.align === "center" ? -finalW / 2 : 0, i * size * 1.05));
  ctx.restore();
  if (headFit) {
    const p = enterOf(e, 0.6);
    ctx.save();
    ctx.globalAlpha = e.out * clamp01(p);
    ctx.font = e.display(headFit.size, 600);
    ctx.fillStyle = L.ink;
    headFit.lines.forEach((l, i) => ctx.fillText(l, lineX(ctx, L, l), top + 40 + size * lines.length + 110 + i * headFit.size * 1.2 + slideOf(e, p)));
    ctx.restore();
  }
}

function drawDetails(e: Env) {
  const { ctx, L, design } = e;
  const indent = L.align === "left" ? (L.marker === "number" ? 110 : 56) : 0;
  const above = L.align === "center" && L.marker !== "rule" ? 90 : 0;
  const fits = detailLines(design.body).map((item) => fitText(ctx, item, (s) => e.text(s, 600), 54, 38, L.w - indent, 5));
  const gap = L.panelStyle === "sticker" ? 90 : L.panelStyle === "glass" ? 72 : L.panel ? 56 : 70;
  const blockH = fits.reduce((sum, f) => sum + above + f.lines.length * f.size * 1.3 + gap, -gap);
  let y = placeBlock(L, blockH);
  fits.forEach((fit, i) => {
    const p = enterOf(e, 0.15 + i * (e.timing.stagger * 4 + 0.25));
    const lh = fit.size * 1.3;
    const h = fit.lines.length * lh;
    if (L.panel) drawPanel(e, L.x - 40, y - 28 + above, L.w + 80, h + 48, p, L.align === "left" ? slideOf(e, p) * 1.5 : 0);
    ctx.save();
    ctx.globalAlpha = e.out * clamp01(p);
    if (L.align === "left") ctx.translate(slideOf(e, p) * 1.5, 0);
    else ctx.translate(0, slideOf(e, p));
    ctx.fillStyle = L.accent;
    if (L.marker === "bar") {
      roundRect(ctx, L.x, y + 8, 12, h - 8, 6);
      ctx.fill();
    } else if (L.marker === "square") {
      roundRect(ctx, L.x + (L.panel ? 8 : 0), y + fit.size * 0.35, 24, 24, 4);
      ctx.fill();
    } else if (L.marker === "number") {
      const n = String(i + 1).padStart(2, "0");
      ctx.font = e.display(L.align === "center" ? 64 : 56, 800);
      ctx.fillText(n, L.align === "center" ? L.x + (L.w - ctx.measureText(n).width) / 2 : L.x, L.align === "center" ? y + 56 : y + fit.size);
    } else if (L.marker === "rule" && i > 0) {
      roundRect(ctx, L.x + (L.w - 80) / 2, y - gap / 2 - 3, 80, 6, 3);
      ctx.fill();
    }
    ctx.fillStyle = L.ink;
    ctx.font = e.text(fit.size, L.marker === "rule" ? 500 : 600);
    fit.lines.forEach((l, li) => {
      const x = L.align === "center" ? L.x + (L.w - ctx.measureText(l).width) / 2 : L.x + indent;
      ctx.fillText(l, x, y + above + fit.size + li * lh);
    });
    ctx.restore();
    y += above + h + gap;
  });
}

function drawOutro(e: Env, assets: ReelAssets, brandLine: string, source: string) {
  const { ctx, L } = e;
  const p1 = enterOf(e, 0.1);
  const p2 = enterOf(e, 0.35);
  const p3 = enterOf(e, 0.6);
  const cx = L.x + L.w / 2;
  const cy = (L.top + L.bottom) / 2 + 40;
  ctx.save();
  ctx.textAlign = "center";
  if (assets.logo) {
    ctx.globalAlpha = clamp01(p1);
    const h = 180 * growOf(e, p1);
    const w = Math.min(560, (assets.logo.width / assets.logo.height) * h);
    ctx.drawImage(assets.logo, cx - w / 2, cy - h - 40 + slideOf(e, p1), w, h);
  }
  ctx.globalAlpha = clamp01(p1);
  ctx.fillStyle = L.ink;
  const name = brandLine || "Stay informed";
  const nameFit = fitText(ctx, L.upper ? name.toUpperCase() : name, (s) => e.display(s, 700), 84, 48, L.w, 1);
  ctx.fillText(nameFit.lines[0] ?? "", cx, cy + 60 + slideOf(e, p1));
  ctx.globalAlpha = clamp01(p2);
  ctx.font = e.text(44, 600);
  ctx.fillStyle = L.accent;
  ctx.fillText("Follow for more updates", cx, cy + 150 + slideOf(e, p2));
  if (source) {
    ctx.globalAlpha = clamp01(p3);
    ctx.fillStyle = withAlpha(L.ink, 0.85);
    const fit = fitText(ctx, source, (s) => e.text(s, 500), 34, 26, L.w, 3);
    fit.lines.forEach((l, i) => ctx.fillText(l, cx, cy + 280 + i * fit.size * 1.3 + slideOf(e, p3)));
  }
  ctx.restore();
}

/** Mixes two hex colors: 0 is all `a`, 1 is all `b`. */
function mix(a: string, b: string, p: number): string {
  const pa = parseInt(a.replace("#", "").padEnd(6, "0").slice(0, 6), 16);
  const pb = parseInt(b.replace("#", "").padEnd(6, "0").slice(0, 6), 16);
  const ch = (shift: number) => Math.round(lerp((pa >> shift) & 255, (pb >> shift) & 255, p));
  return `#${[16, 8, 0].map((s) => ch(s).toString(16).padStart(2, "0")).join("")}`;
}

/** The accent as text on `surface`: moved toward `deep` until it reads (3:1 by default, for large text). */
function accentOn(accent: string, surface: string, deep: string, min = 3): string {
  for (let p = 0; p <= 0.9; p += 0.1) {
    const c = mix(accent, deep, p);
    if (contrastRatio(c, surface) >= min) return c;
  }
  return deep;
}

/** The accent with its hue turned by `deg` degrees, for a second glow color. */
function hueShift(hex: string, deg: number): string {
  const v = parseInt(hex.replace("#", "").padEnd(6, "0").slice(0, 6), 16);
  const r = ((v >> 16) & 255) / 255;
  const g = ((v >> 8) & 255) / 255;
  const b = (v & 255) / 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  const d = max - min;
  if (d === 0) return hex;
  const sat = d / (1 - Math.abs(2 * l - 1));
  let h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  h = (((h * 60 + deg) % 360) + 360) % 360;
  const c = (1 - Math.abs(2 * l - 1)) * sat;
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
  const m = l - c / 2;
  const [r1, g1, b1] = h < 60 ? [c, x, 0] : h < 120 ? [x, c, 0] : h < 180 ? [0, c, x] : h < 240 ? [0, x, c] : h < 300 ? [x, 0, c] : [c, 0, x];
  return `#${[r1, g1, b1].map((n) => Math.round(clamp01(n + m) * 255).toString(16).padStart(2, "0")).join("")}`;
}

/** The colors a look draws with. Aurora and Neon go dark; Editorial goes to light paper. */
function lookPalette(look: ReelLook, palette: Design["palette"]) {
  const { background, ink, accent } = palette;
  const lum = (c: string) => contrastRatio(c, "#000000");
  const light = lum(background) >= lum(ink) ? background : ink;
  const dark = light === background ? ink : background;
  if (look === "aurora") {
    const bg = mix(dark, "#000000", 0.35);
    return { bg, ink: mix(light, "#ffffff", 0.25), accent: accentOn(accent, bg, "#ffffff", 4.5) };
  }
  if (look === "neon") {
    const bg = mix(dark, "#000000", 0.7);
    return { bg, ink: mix(light, "#ffffff", 0.5), accent: accentOn(accent, bg, "#ffffff", 6) };
  }
  if (look === "editorial") return { bg: light, ink: dark, accent: accentOn(accent, light, dark) };
  return { bg: background, ink, accent };
}

/** Split's edge: how far down the accent half reaches, and its tilt, for this moment. */
function splitEdge(scenes: Scene[], index: number, local: number, t: number) {
  const depth = (i: number) => (scenes[i]?.kind === "details" ? 620 : 760);
  const tilt = (i: number) => (i % 2 ? -120 : 120);
  if (index === 0) {
    const p = easeOutCubic(clamp01(t / 0.6));
    return { depth: depth(0) * p, tilt: tilt(0) * p };
  }
  const p = easeInOut(clamp01(local / 0.6));
  return { depth: lerp(depth(index - 1), depth(index), p), tilt: lerp(tilt(index - 1), tilt(index), p) };
}

/** Split's heading on the accent half, by scene. */
function splitHeading(design: Design, scene: Scene): string {
  if (scene.kind === "hook") return design.badge.trim() || "Update";
  if (scene.kind === "stat") return "By the numbers";
  if (scene.kind === "details") return "What to know";
  return "Follow";
}

/** The card look's card: where it sits for this frame. */
function cardBox(design: Design, t: number) {
  const front = design.images.some((i) => i.front);
  const top = 280;
  const bottom = front ? 1230 : 1470;
  return { x: M - 24, y: top + Math.sin(t * 0.9) * 8, w: W - (M - 24) * 2, h: bottom - top };
}

/** Draws the reel at `t` seconds. Pure drawing: the same `t` always gives the same frame. */
export function drawReel(ctx: CanvasRenderingContext2D, t: number, content: ReelContent, assets: ReelAssets) {
  const { design, brand, motion } = content;
  const look = motion.look ?? "classic";
  const { bg, ink, accent } = lookPalette(look, design.palette);
  const onAccent = readableOn(accent);
  const timing = STYLE_TIMING[motion.style];
  const scenes = content.timing?.scenes ?? reelScenes(design, motion);
  const { scene, index, local } = sceneAt(scenes, t);
  const frontPictures = design.images.some((i) => i.front);
  const edge = look === "split" ? splitEdge(scenes, index, local, t) : null;
  /** Progress bars and the brand row: on Split they sit on the accent half. */
  const chrome = look === "split" ? onAccent : ink;
  const last = index === scenes.length - 1;
  const out = exitProgress(scene, t, last);
  const progress = t / reelLength(content);
  const captions = motion.captions && content.timing?.cues.length ? content.timing.cues : null;
  const display = (size: number, weight = 600) => `${weight} ${size}px ${assets.fonts.display}`;
  const text = (size: number, weight = 500) => `${weight} ${size}px ${assets.fonts.text}`;
  const brandLine = brand.handle || brand.name;

  ctx.save();
  ctx.clearRect(0, 0, W, H);
  ctx.textBaseline = "alphabetic";

  // Background: color (a gradient for Card), then the photo with a slow push-in, then the darkening layer.
  if (look === "card") {
    const g = ctx.createLinearGradient(0, 0, W, H);
    g.addColorStop(0, bg);
    g.addColorStop(1, mix(bg, accent, 0.45));
    ctx.fillStyle = g;
  } else ctx.fillStyle = bg;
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

  // Each look's backdrop.
  ctx.save();
  if (look === "classic") {
    // Slow drifting shapes in the accent color give the frame some life.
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
  } else if (look === "bold") {
    // A huge faint scene number, and diagonal stripes drifting across.
    ctx.globalAlpha = 0.07;
    ctx.fillStyle = ink;
    ctx.font = display(760, 800);
    ctx.textAlign = "right";
    ctx.fillText(String(index + 1).padStart(2, "0"), W + 40, H - 160 + 40 * progress);
    ctx.textAlign = "start";
    ctx.globalAlpha = 0.1;
    ctx.fillStyle = accent;
    for (let i = 0; i < 3; i++) {
      const x = -400 + i * 520 + 220 * progress;
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x + 120, 0);
      ctx.lineTo(x + 120 - 700, H);
      ctx.lineTo(x - 700, H);
      ctx.closePath();
      ctx.fill();
    }
  } else if (look === "news") {
    // A faint grid, like a studio wall.
    ctx.globalAlpha = 0.06;
    ctx.strokeStyle = ink;
    ctx.lineWidth = 2;
    for (let x = 0; x <= W; x += 120) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, H);
      ctx.stroke();
    }
    for (let y = 0; y <= H; y += 120) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(W, y);
      ctx.stroke();
    }
  } else if (look === "card") {
    // Soft glows behind the card.
    const glow = (x: number, y: number, r: number, color: string, a: number) => {
      const g = ctx.createRadialGradient(x, y, 0, x, y, r);
      g.addColorStop(0, withAlpha(color, a));
      g.addColorStop(1, withAlpha(color, 0));
      ctx.fillStyle = g;
      ctx.fillRect(x - r, y - r, r * 2, r * 2);
    };
    glow(W * 0.85 - 80 * progress, H * 0.12, 520, accent, 0.45);
    glow(W * 0.1 + 60 * progress, H * 0.85, 600, accent, 0.3);
  } else if (look === "minimal") {
    // A hairline frame.
    ctx.globalAlpha = 0.28;
    ctx.strokeStyle = ink;
    ctx.lineWidth = 2;
    ctx.strokeRect(48, 48, W - 96, H - 96);
  } else if (look === "aurora") {
    // Three soft color clouds wander slowly and blend where they meet.
    const cloud = (x: number, y: number, r: number, color: string, a: number) => {
      const g = ctx.createRadialGradient(x, y, 0, x, y, r);
      g.addColorStop(0, withAlpha(color, a));
      g.addColorStop(1, withAlpha(color, 0));
      ctx.fillStyle = g;
      ctx.fillRect(x - r, y - r, r * 2, r * 2);
    };
    ctx.globalCompositeOperation = "screen";
    cloud(W * (0.3 + 0.2 * Math.sin(t * 0.5)), H * (0.22 + 0.06 * Math.cos(t * 0.4)), 900, accent, 0.6);
    cloud(W * (0.78 + 0.14 * Math.cos(t * 0.6)), H * (0.55 + 0.08 * Math.sin(t * 0.35)), 820, hueShift(accent, 55), 0.5);
    cloud(W * (0.35 + 0.2 * Math.sin(t * 0.45 + 2)), H * 0.92, 820, hueShift(accent, -65), 0.45);
  } else if (look === "neon") {
    // A setting sun and a grid floor rolling toward the viewer.
    const horizon = 1300;
    const sunR = 220;
    const sun = ctx.createLinearGradient(0, horizon - sunR, 0, horizon);
    sun.addColorStop(0, hueShift(accent, 45));
    sun.addColorStop(1, accent);
    ctx.globalAlpha = 0.5;
    ctx.fillStyle = sun;
    ctx.beginPath();
    ctx.arc(W / 2, horizon, sunR, Math.PI, 0);
    ctx.closePath();
    ctx.fill();
    ctx.globalAlpha = 1;
    ctx.fillStyle = bg;
    for (let i = 0; i < 6; i++) ctx.fillRect(W / 2 - sunR, horizon - 24 - i * 40, sunR * 2, 4 + (5 - i) * 2);
    ctx.strokeStyle = accent;
    ctx.lineWidth = 3;
    ctx.shadowColor = accent;
    ctx.shadowBlur = 16;
    ctx.globalAlpha = 0.6;
    ctx.beginPath();
    ctx.moveTo(0, horizon);
    ctx.lineTo(W, horizon);
    ctx.stroke();
    ctx.globalAlpha = 0.35;
    for (let i = -12; i <= 12; i++) {
      ctx.beginPath();
      ctx.moveTo(W / 2 + i * 40, horizon);
      ctx.lineTo(W / 2 + i * 240, H);
      ctx.stroke();
    }
    const phase = (t * 0.5) % 1;
    for (let k = 0; k < 9; k++) {
      const d = (k + phase) / 9;
      const y = horizon + (H - horizon) * d * d;
      ctx.globalAlpha = 0.1 + 0.4 * d;
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(W, y);
      ctx.stroke();
    }
    ctx.shadowBlur = 0;
    // The floor fades out at the bottom so the captions and small print stay readable.
    ctx.globalAlpha = 1;
    const fade = ctx.createLinearGradient(0, 1480, 0, H);
    fade.addColorStop(0, withAlpha(bg, 0));
    fade.addColorStop(1, withAlpha(bg, 0.92));
    ctx.fillStyle = fade;
    ctx.fillRect(0, 1480, W, H - 1480);
    // A neon tube frames the words and flickers on at the start.
    const on = t < 0.9 ? (Math.floor(t * 18) % 3 === 0 ? 0.25 : 1) * clamp01(t / 0.9) : 1;
    ctx.globalAlpha = 0.9 * on;
    ctx.strokeStyle = hueShift(accent, 45);
    ctx.lineWidth = 6;
    ctx.shadowColor = ctx.strokeStyle;
    ctx.shadowBlur = 34;
    roundRect(ctx, M - 48, 220, W - (M - 48) * 2, 840, 44);
    ctx.stroke();
  } else if (look === "editorial") {
    // A masthead: the brand name between heavy and hairline rules, with the scene count.
    const name = (brandLine || "The briefing").toUpperCase();
    const fit = fitLine(ctx, name, (sz) => display(sz, 800), 92, W - M * 2);
    ctx.fillStyle = ink;
    ctx.textAlign = "center";
    ctx.fillText(fit.lines[0] ?? "", W / 2, 200);
    ctx.textAlign = "start";
    ctx.fillRect(M, 236, W - M * 2, 7);
    ctx.fillRect(M, 252, W - M * 2, 2);
    ctx.font = text(28, 800);
    ctx.fillStyle = accent;
    ctx.fillText((design.badge.trim() || "Briefing").toUpperCase(), M, 302);
    ctx.fillStyle = withAlpha(ink, 0.7);
    ctx.textAlign = "right";
    ctx.fillText(`No. ${String(index + 1).padStart(2, "0")} / ${String(scenes.length).padStart(2, "0")}`, W - M, 302);
    ctx.textAlign = "start";
    ctx.fillStyle = withAlpha(ink, 0.15);
    ctx.fillRect(M, 324, W - M * 2, 2);
    ctx.fillStyle = accent;
    ctx.fillRect(M, 323, (W - M * 2) * clamp01(progress), 4);
    // An accent strip down the left edge, and a closing rule above the small print.
    ctx.fillRect(0, 340, 22, (H - 600) * easeOutCubic(clamp01(t / 0.8)));
    ctx.fillStyle = withAlpha(ink, 0.25);
    ctx.fillRect(M, H - 250, W - M * 2, 2);
  } else if (look === "split" && edge) {
    // The accent half, with a second band just under its edge.
    const yl = edge.depth - edge.tilt;
    const yr = edge.depth + edge.tilt;
    ctx.fillStyle = withAlpha(accent, 0.35);
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(W, 0);
    ctx.lineTo(W, yr + 36);
    ctx.lineTo(0, yl + 36);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = accent;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(W, 0);
    ctx.lineTo(W, yr);
    ctx.lineTo(0, yl);
    ctx.closePath();
    ctx.fill();
    // The scene's heading and number, on the accent half.
    const top = edge.depth - Math.abs(edge.tilt);
    const p = easeOutCubic(clamp01(local / 0.5));
    ctx.globalAlpha = out * p;
    ctx.fillStyle = onAccent;
    const heading = splitHeading(design, scene).toUpperCase();
    const fit = fitLine(ctx, heading, (sz) => display(sz, 800), 120, W - M * 2);
    const hy = top - 80 + (1 - p) * 40;
    if (hy - fit.size > 200) {
      ctx.fillText(fit.lines[0] ?? "", M, hy);
      ctx.font = text(40, 800);
      ctx.fillStyle = withAlpha(onAccent, 0.75);
      ctx.fillText(String(index + 1).padStart(2, "0"), M, hy - fit.size - 30);
    }
  } else if (look === "pop") {
    // Halftone dots that ripple across the frame.
    ctx.fillStyle = withAlpha(accent, 0.22);
    for (let y = 24; y < H; y += 48) {
      for (let x = ((y / 48) % 2) * 24; x < W; x += 48) {
        const r = 3 + 9 * (0.5 + 0.5 * Math.sin(x * 0.004 + y * 0.003 - t * 1.4));
        ctx.beginPath();
        ctx.arc(x, y, r, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }
  ctx.restore();

  // Progress: story segments, a single bar, dots or a hairline, by look.
  if (look === "bold") {
    ctx.fillStyle = withAlpha(ink, 0.2);
    roundRect(ctx, M, 64, W - M * 2, 10, 5);
    ctx.fill();
    ctx.fillStyle = accent;
    roundRect(ctx, M, 64, (W - M * 2) * clamp01(progress), 10, 5);
    ctx.fill();
  } else if (look === "minimal") {
    ctx.fillStyle = accent;
    ctx.fillRect(48, H - 50, (W - 96) * clamp01(progress), 4);
  } else if (look === "card") {
    const r = 9;
    const span = (scenes.length - 1) * 44;
    scenes.forEach((s, i) => {
      const x = W / 2 - span / 2 + i * 44;
      ctx.fillStyle = i === index ? accent : withAlpha(ink, i < index ? 0.8 : 0.3);
      ctx.beginPath();
      ctx.arc(x, 196, i === index ? r + 3 : r, 0, Math.PI * 2);
      ctx.fill();
    });
  } else if (look !== "news" && look !== "editorial") {
    const gap = 10;
    const segW = (W - M * 2 - gap * (scenes.length - 1)) / scenes.length;
    scenes.forEach((s, i) => {
      const x = M + i * (segW + gap);
      ctx.fillStyle = withAlpha(chrome, 0.22);
      roundRect(ctx, x, 64, segW, 8, 4);
      ctx.fill();
      const fill = i < index ? 1 : i > index ? 0 : clamp01((t - s.start) / (s.end - s.start));
      if (fill > 0) {
        ctx.fillStyle = chrome;
        roundRect(ctx, x, 64, segW * fill, 8, 4);
        ctx.fill();
      }
    });
  }

  // Brand row: logo and handle, always on screen. Newsroom puts it in its strip instead.
  if (look === "news") {
    ctx.fillStyle = accent;
    ctx.fillRect(0, 0, W, 150);
    const pulse = 0.55 + 0.45 * Math.abs(Math.sin(t * 3));
    ctx.fillStyle = withAlpha(onAccent, pulse);
    ctx.beginPath();
    ctx.arc(M + 14, 92, 14, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = onAccent;
    ctx.font = text(36, 800);
    const tag = (design.badge.trim() || "Update").toUpperCase();
    ctx.fillText(tag, M + 48, 105);
    const tagEnd = M + 48 + ctx.measureText(tag).width + 40;
    if (brandLine) {
      ctx.font = text(32, 700);
      ctx.textAlign = "right";
      const fit = fitText(ctx, brandLine, (s) => text(s, 700), 32, 22, W - M - tagEnd, 1);
      ctx.fillText(fit.lines[0] ?? "", W - M, 104);
      ctx.textAlign = "start";
    }
    ctx.fillStyle = withAlpha(ink, 0.25);
    ctx.fillRect(0, 150, W, 8);
    ctx.fillStyle = ink;
    ctx.fillRect(0, 150, W * clamp01(progress), 8);
  } else if (look !== "editorial") {
    let bx = M;
    const by = look === "card" ? 88 : 110;
    if (assets.logo) {
      const h = 72;
      const w = Math.min(220, (assets.logo.width / assets.logo.height) * h);
      ctx.drawImage(assets.logo, bx, by, w, h);
      bx += w + 22;
    }
    if (brandLine) {
      ctx.fillStyle = chrome;
      ctx.font = text(36, 700);
      ctx.fillText(brandLine, bx, by + 48);
    }
  }

  // Pictures placed behind the text.
  drawPictures(ctx, design, assets, false, t);

  // The card, behind this scene's words.
  const card = look === "card" ? cardBox(design, t) : null;
  if (card) {
    const p = index === 0 ? easeOutBack(clamp01(t / 0.7)) : 1;
    ctx.save();
    ctx.globalAlpha = clamp01(p * 1.4);
    ctx.translate(0, (1 - p) * 120);
    ctx.shadowColor = "rgba(0, 0, 0, 0.28)";
    ctx.shadowBlur = 70;
    ctx.shadowOffsetY = 30;
    ctx.fillStyle = ink;
    roundRect(ctx, card.x, card.y, card.w, card.h, 48);
    ctx.fill();
    ctx.restore();
  }

  // Bold: the figure scene is set on a full accent field, and each scene opens with a colour wipe.
  const boldField = look === "bold" && scene.kind === "stat";
  if (boldField) {
    const p = easeOutCubic(clamp01(local / 0.45));
    ctx.save();
    ctx.globalAlpha = out;
    ctx.fillStyle = accent;
    ctx.beginPath();
    ctx.arc(W / 2, H / 2, Math.hypot(W, H) * 0.6 * p, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  // Pop: the figure lands on a spinning starburst with a hard shadow.
  const popBurst = look === "pop" && scene.kind === "stat";
  if (popBurst) {
    const p = easeOutBack(clamp01(local / 0.5));
    const star = (ox: number, oy: number) => {
      ctx.beginPath();
      for (let i = 0; i < 36; i++) {
        const a = t * 0.25 + (i * Math.PI) / 18;
        const r = (i % 2 ? 440 : 530) * p;
        ctx.lineTo(W / 2 + ox + Math.cos(a) * r, 900 + oy + Math.sin(a) * r);
      }
      ctx.closePath();
    };
    ctx.save();
    ctx.globalAlpha = out;
    ctx.fillStyle = ink;
    star(22, 22);
    ctx.fill();
    ctx.fillStyle = accent;
    star(0, 0);
    ctx.fill();
    ctx.lineWidth = 10;
    ctx.strokeStyle = ink;
    ctx.stroke();
    ctx.restore();
  }

  const base: Layout = {
    x: M,
    w: W - M * 2,
    top: 260,
    bottom: 1540,
    align: "left",
    ink,
    accent,
    onAccent,
    upper: false,
    headWeight: 700,
    headMax: 112,
    marker: "bar",
    pop: false,
    noBadge: false,
    panel: null,
    panelStyle: "solid",
    glow: null,
  };
  const roomy = (top: number, bottom: number) => ({ top, bottom: frontPictures ? Math.min(bottom, 1260) : bottom });
  // Split's words sit below where the edge comes to rest, so they don't ride along as it moves.
  const splitTop = (scene.kind === "details" ? 620 : 760) + 120 + 80;
  const L: Layout =
    look === "bold"
      ? { ...base, align: "center", upper: true, headWeight: 800, headMax: 128, marker: "number", pop: true, ...(boldField ? { ink: onAccent, accent: onAccent } : {}) }
      : look === "news"
        ? scene.kind === "outro"
          ? { ...base, top: 300, bottom: 1500 }
          : { ...base, x: M + 24, w: W - M * 2 - 48, top: 300, bottom: 1500, marker: "square", noBadge: true, panel: ink, ink: bg, headMax: 100 }
        : look === "card" && card
          ? { ...base, x: card.x + 72, w: card.w - 144, top: card.y + 110, bottom: card.y + card.h - 80, ink: bg, accent: accentOn(accent, ink, bg), onAccent: readableOn(accentOn(accent, ink, bg)), headMax: 100, marker: "bar" }
          : look === "minimal"
            ? { ...base, align: "center", headWeight: 500, headMax: 100, marker: "rule" }
            : look === "aurora"
              ? { ...base, ...roomy(300, 1480), x: M + 24, w: W - M * 2 - 48, panel: bg, panelStyle: "glass", headMax: 104 }
              : look === "neon"
                ? { ...base, ...roomy(280, 1000), align: "center", upper: true, headWeight: 800, headMax: 100, marker: "rule", glow: accent }
                : look === "editorial"
                  ? { ...base, ...roomy(400, 1500), headWeight: 800, headMax: 124, marker: "number", noBadge: true }
                  : look === "split"
                    ? { ...base, ...roomy(Math.max(splitTop, 700), 1500), noBadge: scene.kind === "hook", headMax: 96 }
                    : look === "pop"
                      ? popBurst
                        ? { ...base, x: M + 100, w: W - M * 2 - 200, top: 600, bottom: 1200, align: "center", ink: onAccent, accent: onAccent, pop: true, headWeight: 800 }
                        : { ...base, ...roomy(300, 1480), x: M + 30, w: W - M * 2 - 60, upper: true, headWeight: 800, headMax: 100, pop: true, panel: bg, panelStyle: "sticker" }
                      : base;

  // Neon words flicker as they switch on.
  const flicker = look === "neon" && local < 0.3 ? (Math.floor(local * 30) % 2 ? 0.4 : 1) : 1;
  ctx.save();
  ctx.globalAlpha = out * flicker;
  if (L.glow) {
    ctx.shadowColor = L.glow;
    ctx.shadowBlur = 30;
  }
  // Pop's stickers sit at a slight angle, alternating by scene.
  if (look === "pop" && !popBurst && scene.kind !== "outro") {
    ctx.translate(W / 2, H / 2);
    ctx.rotate(index % 2 ? 0.035 : -0.035);
    ctx.translate(-W / 2, -H / 2);
  }
  const env: Env = { ctx, L, design, timing, local, scene, out: out * flicker, display, text };
  if (scene.kind === "hook") drawHook(env);
  if (scene.kind === "stat") drawStat(env);
  if (scene.kind === "details") drawDetails(env);
  if (scene.kind === "outro") drawOutro(env, assets, brandLine, content.source);
  ctx.restore();
  ctx.globalAlpha = 1;

  // Bold's wipe: an accent band sweeps across as each scene after the first begins.
  if (look === "bold" && index > 0 && local < 0.6) {
    const p = easeInOut(local / 0.6);
    const x = lerp(-W * 0.9, W * 1.2, p);
    ctx.save();
    ctx.fillStyle = accent;
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x + W * 0.55, 0);
    ctx.lineTo(x + W * 0.25, H);
    ctx.lineTo(x - W * 0.3, H);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }

  // Pictures in front of the text.
  drawPictures(ctx, design, assets, true, t, Boolean(captions), look === "news" ? 1560 : look === "editorial" ? 1640 : undefined);

  // Newsroom: a ticker runs along the bottom.
  if (look === "news") {
    const y = 1604;
    const h = 78;
    ctx.fillStyle = ink;
    ctx.fillRect(0, y, W, h);
    ctx.fillStyle = accent;
    ctx.fillRect(0, y, 14, h);
    ctx.font = text(34, 700);
    const item = [design.headline.trim(), content.source].filter(Boolean).join("  •  ") || brandLine || "Update";
    const unit = `${item}     •     `;
    const uw = ctx.measureText(unit).width;
    ctx.save();
    ctx.beginPath();
    ctx.rect(14, y, W - 14, h);
    ctx.clip();
    ctx.fillStyle = bg;
    let x = 40 - ((t * 150) % uw);
    while (x < W) {
      ctx.fillText(unit, x, y + 52);
      x += uw;
    }
    ctx.restore();
  }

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
      const y = look === "news" ? 1530 : 1560;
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
        ctx.fillStyle = active ? onAccent : ink;
        ctx.fillText(w.word, x, 0);
        x += widths[i] + space;
      });
      ctx.restore();
    }
  }

  // The disclaimer stays readable at the bottom of every frame.
  if (design.disclaimer.trim()) {
    ctx.fillStyle = withAlpha(boldField ? onAccent : ink, 0.72);
    const fit = fitText(ctx, design.disclaimer, (s) => text(s, 500), 28, 22, W - M * 2, 3);
    const lh = fit.size * 1.35;
    const align = look === "bold" || look === "minimal" || look === "neon" ? "center" : "left";
    ctx.textAlign = align;
    fit.lines.forEach((l, i) => ctx.fillText(l, align === "center" ? W / 2 : M, H - 110 - (fit.lines.length - 1 - i) * lh));
    ctx.textAlign = "start";
  }
  ctx.restore();
}

/**
 * Pictures set behind the text keep their place as a backdrop. Pictures in front get their own
 * area in the lower part of the frame, because the reel's text moves and would be covered.
 */
function drawPictures(ctx: CanvasRenderingContext2D, design: Design, assets: ReelAssets, front: boolean, t: number, captions = false, bottomLimit = H) {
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
  const slotBottom = Math.min(captions ? 1460 : 1740, bottomLimit);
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
