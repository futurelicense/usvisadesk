import { DEFAULT_VOICE, isVoice, MUSIC_MOODS, type MusicMood } from "./narration";

/**
 * Reels: short vertical videos made from a post. This file holds the pure parts (which scenes a
 * post gets, how long each runs, how things ease in) so they can be tested without a browser.
 */

export type MotionStyle = "smooth" | "punchy" | "calm";
export const MOTION_STYLES: { id: MotionStyle; label: string; hint: string }[] = [
  { id: "smooth", label: "Smooth", hint: "Gentle slides and fades" },
  { id: "punchy", label: "Punchy", hint: "Quick pops for social feeds" },
  { id: "calm", label: "Calm", hint: "Slow fades, easy to read" },
];
/** How a reel looks: its layout, backdrop and scene changes. Motion styles set the pace on top. */
export type ReelLook = "classic" | "bold" | "news" | "card" | "minimal" | "aurora" | "neon" | "editorial" | "split" | "pop";
export const REEL_LOOKS: { id: ReelLook; label: string; hint: string }[] = [
  { id: "classic", label: "Classic", hint: "Story bars and drifting shapes" },
  { id: "bold", label: "Bold", hint: "Big centred words, colour wipes" },
  { id: "news", label: "Newsroom", hint: "News strip, lower third, ticker" },
  { id: "card", label: "Card", hint: "A floating card on a gradient" },
  { id: "minimal", label: "Minimal", hint: "Centred, light and quiet" },
  { id: "aurora", label: "Aurora", hint: "Glowing colour waves, frosted glass" },
  { id: "neon", label: "Neon", hint: "Glowing type over a retro grid" },
  { id: "editorial", label: "Editorial", hint: "Magazine masthead and rules" },
  { id: "split", label: "Split", hint: "Two-tone screen with a moving edge" },
  { id: "pop", label: "Pop", hint: "Stickers, halftone dots, a starburst" },
];
export const REEL_LENGTHS = [8, 12, 15] as const;
export type ReelLength = (typeof REEL_LENGTHS)[number];

export interface Motion {
  /** The post is being made as a reel. */
  enabled: boolean;
  style: MotionStyle;
  look: ReelLook;
  /** Length without a voiceover. With one, the reel runs as long as the voice. */
  length: ReelLength;
  /** A voice reads the narration, and the reel is timed to it. */
  narrated: boolean;
  voice: string;
  music: MusicMood;
  /** Word-by-word captions that follow the voice. */
  captions: boolean;
}

export const DEFAULT_MOTION: Motion = {
  enabled: false,
  style: "smooth",
  look: "classic",
  length: 12,
  narrated: false,
  voice: DEFAULT_VOICE,
  music: "calm",
  captions: true,
};

export const REEL_WIDTH = 1080;
export const REEL_HEIGHT = 1920;
export const REEL_FPS = 30;

export type SceneKind = "hook" | "stat" | "details" | "outro";

export interface Scene {
  kind: SceneKind;
  start: number;
  end: number;
}

const WEIGHTS: Record<SceneKind, number> = { hook: 1.25, stat: 1, details: 1.35, outro: 0.95 };

export function normalizeMotion(v: unknown): Motion | undefined {
  if (!v || typeof v !== "object") return undefined;
  const m = v as Record<string, unknown>;
  return {
    enabled: m.enabled === true,
    style: MOTION_STYLES.some((s) => s.id === m.style) ? (m.style as MotionStyle) : DEFAULT_MOTION.style,
    look: REEL_LOOKS.some((l) => l.id === m.look) ? (m.look as ReelLook) : DEFAULT_MOTION.look,
    length: (REEL_LENGTHS as readonly number[]).includes(m.length as number) ? (m.length as ReelLength) : DEFAULT_MOTION.length,
    narrated: m.narrated === true,
    voice: isVoice(m.voice) ? m.voice : DEFAULT_VOICE,
    music: MUSIC_MOODS.some((x) => x.id === m.music) ? (m.music as MusicMood) : DEFAULT_MOTION.music,
    captions: m.captions !== false,
  };
}

/** The shortest a scene may run, so even a quick line gets time on screen. */
export const MIN_SCENE = 1.6;
/** Silence after each scene's narration, before the next scene. */
export const SCENE_TAIL = 0.45;

/**
 * Scenes timed to a voiceover: each runs as long as the narration read over it. Scenes with
 * neither post content nor narration are skipped.
 */
export function planTimedScenes(content: { stat: string; body: string }, spoken: Partial<Record<SceneKind, number>>): Scene[] {
  const kinds = sceneKinds(content);
  let t = 0;
  return kinds.map((kind) => {
    const d = Math.max(MIN_SCENE, (spoken[kind] ?? 0) + SCENE_TAIL);
    const scene = { kind, start: round(t), end: round(t + d) };
    t += d;
    return scene;
  });
}

function sceneKinds(content: { stat: string; body: string }): SceneKind[] {
  const kinds: SceneKind[] = ["hook"];
  if (content.stat.trim()) kinds.push("stat");
  if (content.body.trim()) kinds.push("details");
  kinds.push("outro");
  return kinds;
}

/** The scenes a post gets, in order, sharing the reel's length by weight. */
export function planScenes(content: { stat: string; body: string }, length: number): Scene[] {
  const kinds = sceneKinds(content);
  const total = kinds.reduce((sum, k) => sum + WEIGHTS[k], 0);
  let t = 0;
  return kinds.map((kind, i) => {
    const d = (WEIGHTS[kind] / total) * length;
    const scene = { kind, start: round(t), end: i === kinds.length - 1 ? length : round(t + d) };
    t += d;
    return scene;
  });
}

const round = (n: number) => Math.round(n * 1000) / 1000;

export function sceneAt(scenes: Scene[], t: number): { scene: Scene; index: number; local: number } {
  let index = scenes.findIndex((s) => t >= s.start && t < s.end);
  if (index === -1) index = t <= 0 ? 0 : scenes.length - 1;
  const scene = scenes[index];
  return { scene, index, local: Math.max(0, t - scene.start) };
}

/** A figure that can count up on screen: "$715" → 0 … 715, "4.2 months" → 0.0 … 4.2. */
export interface CountUp {
  prefix: string;
  value: number;
  decimals: number;
  suffix: string;
  /** Thousands separators were used in the original. */
  grouped: boolean;
}

export function parseFigure(text: string): CountUp | null {
  const m = text.trim().match(/^([^\d-]*?)(\d{1,3}(?:,\d{3})+|\d+)(?:\.(\d+))?(.*)$/);
  if (!m) return null;
  const [, prefix, whole, frac = "", suffix] = m;
  // Dates and form numbers read wrong when counted ("I-130", "2026"), so leave those alone.
  if (/^[A-Z]{1,3}-$/.test(prefix.trim()) || (/^(19|20)\d\d$/.test(whole) && !frac && !suffix.trim())) return null;
  const value = Number(`${whole.replace(/,/g, "")}${frac ? `.${frac}` : ""}`);
  if (!Number.isFinite(value)) return null;
  return { prefix, value, decimals: frac.length, suffix, grouped: whole.includes(",") };
}

export function formatCount(c: CountUp, progress: number): string {
  const n = c.value * Math.min(1, Math.max(0, progress));
  const fixed = n.toFixed(c.decimals);
  const [int, dec] = fixed.split(".");
  const intText = c.grouped ? Number(int).toLocaleString("en-US") : int;
  return `${c.prefix}${intText}${dec ? `.${dec}` : ""}${c.suffix}`;
}

/** Up to three short lines for the details scene, split on sentences. */
export function detailLines(body: string): string[] {
  return body
    .replace(/\s+/g, " ")
    .split(/(?<=[.!?])\s+(?=[A-Z0-9“"(])/)
    .map((s) => s.trim())
    .filter(Boolean)
    .slice(0, 3);
}

// Easing ----------------------------------------------------------------------

export const clamp01 = (n: number) => Math.min(1, Math.max(0, n));
export const easeOutCubic = (t: number) => 1 - (1 - clamp01(t)) ** 3;
export const easeInOut = (t: number) => {
  const x = clamp01(t);
  return x < 0.5 ? 4 * x * x * x : 1 - (-2 * x + 2) ** 3 / 2;
};
/** Overshoots a little before settling, for the punchy style. */
export const easeOutBack = (t: number) => {
  const x = clamp01(t);
  const c1 = 1.70158;
  const c3 = c1 + 1;
  return 1 + c3 * (x - 1) ** 3 + c1 * (x - 1) ** 2;
};

export interface StyleTiming {
  /** Seconds for one element to come in. */
  enter: number;
  /** Seconds between one element and the next. */
  stagger: number;
  /** Distance elements travel as they come in, in canvas pixels. */
  travel: number;
  ease: (t: number) => number;
  /** Elements grow from this scale. */
  fromScale: number;
}

export const STYLE_TIMING: Record<MotionStyle, StyleTiming> = {
  smooth: { enter: 0.6, stagger: 0.12, travel: 48, ease: easeOutCubic, fromScale: 1 },
  punchy: { enter: 0.38, stagger: 0.07, travel: 28, ease: easeOutBack, fromScale: 0.82 },
  calm: { enter: 0.95, stagger: 0.2, travel: 16, ease: easeInOut, fromScale: 1 },
};

/** 0 → 1 as an element comes in, starting `delay` seconds into its scene. */
export function enterProgress(local: number, delay: number, timing: StyleTiming): number {
  return clamp01((local - delay) / timing.enter);
}

/** 1 → 0 over the last moment of a scene, so scenes hand over cleanly. Never fades the last scene. */
export function exitProgress(scene: Scene, t: number, last: boolean): number {
  if (last) return 1;
  const fade = Math.min(0.35, (scene.end - scene.start) / 4);
  return clamp01((scene.end - t) / fade);
}
