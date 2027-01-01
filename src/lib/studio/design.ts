import { DEFAULT_BRAND, DISCLAIMER, PALETTES } from "./draft";
import type { AiDraft, Brand, Design, DesignBackground, DesignImage, FontId, FormatId, Palette, Reference, TemplateId } from "./types";
import { normalizeNarration } from "./narration";
import { normalizeMotion } from "./reel";

/**
 * Shared by browser and server. The server never stores a design as sent: it rebuilds it
 * from known fields with size limits, so a crafted request can't store arbitrary data.
 */

const TEMPLATES: TemplateId[] = ["alert", "fee", "deadline", "bulletin", "news"];
const FORMATS_LIST: FormatId[] = ["square", "portrait", "story"];
const FONTS: FontId[] = ["editorial", "modern", "classic"];
const ELEMENTS = ["badge", "stat", "headline", "body", "handle", "source", "disclaimer"] as const;
const HEX = /^#[0-9a-f]{6}$/i;
const MAX_LOGO_CHARS = 700_000;

const str = (v: unknown, max: number, fallback = "") => (typeof v === "string" ? v.slice(0, max) : fallback);
const pick = <T extends string>(v: unknown, allowed: readonly T[], fallback: T): T =>
  allowed.includes(v as T) ? (v as T) : fallback;

function palette(v: unknown): Palette {
  const p = (v ?? {}) as Record<string, unknown>;
  const fallback = PALETTES[0].palette;
  return {
    background: HEX.test(String(p.background)) ? String(p.background) : fallback.background,
    ink: HEX.test(String(p.ink)) ? String(p.ink) : fallback.ink,
    accent: HEX.test(String(p.accent)) ? String(p.accent) : fallback.accent,
  };
}

export function normalizeReferences(v: unknown): Reference[] {
  if (!Array.isArray(v)) return [];
  return v
    .slice(0, 5)
    .map((r) => ({ url: str((r as Reference)?.url, 2000).trim(), label: str((r as Reference)?.label, 200).trim() }))
    .filter((r) => /^https?:\/\/\S+$/i.test(r.url));
}

function numberMap(v: unknown, min: number, max: number): Record<string, number> {
  const out: Record<string, number> = {};
  const src = (v ?? {}) as Record<string, unknown>;
  for (const key of ELEMENTS) {
    const n = Number(src[key]);
    if (Number.isFinite(n)) out[key] = Math.min(max, Math.max(min, n));
  }
  return out;
}

function offsets(v: unknown): Design["offsets"] {
  const out: Design["offsets"] = {};
  const src = (v ?? {}) as Record<string, { x?: unknown; y?: unknown }>;
  for (const key of ELEMENTS) {
    const x = Number(src[key]?.x);
    const y = Number(src[key]?.y);
    if (Number.isFinite(x) && Number.isFinite(y)) out[key] = { x: Math.round(x), y: Math.round(y) };
  }
  return out;
}

function aiDraft(v: unknown): AiDraft | undefined {
  if (!v || typeof v !== "object") return undefined;
  const a = v as Record<string, unknown>;
  const source = a.source as Record<string, unknown> | undefined;
  return {
    sufficient: a.sufficient !== false,
    headline: str(a.headline, 500),
    whatChanged: str(a.whatChanged, 2000),
    whoIsAffected: str(a.whoIsAffected, 1000),
    keyFigure: str(a.keyFigure, 200),
    caption: str(a.caption, 3000),
    sourceQuote: str(a.sourceQuote, 1000),
    missingInfo: str(a.missingInfo, 1000),
    unverifiedFigures: Array.isArray(a.unverifiedFigures) ? a.unverifiedFigures.slice(0, 50).map((f) => str(f, 100)) : [],
    quoteVerified: a.quoteVerified === true,
    truncated: a.truncated === true,
    source: source
      ? {
          kind: pick(source.kind, ["retrieved", "pasted", "notes"] as const, "pasted"),
          url: source.url ? str(source.url, 2000) : undefined,
          text: str(source.text, 60_000),
          truncated: source.truncated === true,
        }
      : undefined,
  };
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const MAX_IMAGES = 4;
const clamp = (n: unknown, min: number, max: number, fallback: number) => {
  const x = Number(n);
  return Number.isFinite(x) ? Math.min(max, Math.max(min, x)) : fallback;
};

function background(v: unknown): DesignBackground | undefined {
  const b = v as Record<string, unknown> | undefined;
  if (!b || typeof b.assetId !== "string" || !UUID.test(b.assetId)) return undefined;
  return { assetId: b.assetId, dim: clamp(b.dim, 0, 0.85, 0.35), focusY: clamp(b.focusY, 0, 100, 50) };
}

function images(v: unknown): DesignImage[] {
  if (!Array.isArray(v)) return [];
  return v
    .filter((i) => i && typeof i.assetId === "string" && UUID.test(i.assetId))
    .slice(0, MAX_IMAGES)
    .map((i, n) => ({
      id: typeof i.id === "string" && /^[a-z0-9-]{1,40}$/i.test(i.id) ? i.id : `img-${n}`,
      assetId: i.assetId,
      x: Math.round(clamp(i.x, -2000, 3000, 0)),
      y: Math.round(clamp(i.y, -2000, 3000, 0)),
      width: Math.round(clamp(i.width, 40, 2400, 400)),
      aspect: clamp(i.aspect, 0.05, 20, 1),
      opacity: clamp(i.opacity, 0.1, 1, 1),
      front: i.front === true,
    }));
}

/** The image a design points at: assets are served to the workspace that owns them. */
export const assetUrl = (assetId: string) => `/api/assets/${assetId}`;

export function normalizeDesign(v: unknown): Design {
  const d = (v ?? {}) as Record<string, unknown>;
  return {
    itemId: str(d.itemId, 64),
    origin: d.origin === "original" ? "original" : "update",
    notes: str(d.notes, 20_000),
    references: normalizeReferences(d.references),
    referenceText: str(d.referenceText, 60_000),
    template: pick(d.template, TEMPLATES, "alert"),
    format: pick(d.format, FORMATS_LIST, "square"),
    palette: palette(d.palette),
    font: pick(d.font, FONTS, "editorial"),
    badge: str(d.badge, 80),
    stat: str(d.stat, 120),
    headline: str(d.headline, 500),
    body: str(d.body, 3000),
    // An empty disclaimer is allowed for industries without one; required ones are enforced on save.
    disclaimer: typeof d.disclaimer === "string" ? d.disclaimer.slice(0, 400) : DISCLAIMER,
    caption: typeof d.caption === "string" ? d.caption.slice(0, 3000) : undefined,
    hashtags: typeof d.hashtags === "string" && d.hashtags.trim() ? d.hashtags.slice(0, 300) : undefined,
    ai: aiDraft(d.ai),
    background: background(d.background),
    images: images(d.images),
    motion: normalizeMotion(d.motion),
    narration: normalizeNarration(d.narration),
    scale: numberMap(d.scale, 0.4, 2),
    offsets: offsets(d.offsets),
  };
}

export function normalizeBrand(v: unknown): Brand {
  const b = (v ?? {}) as Record<string, unknown>;
  const logo = typeof b.logo === "string" && /^data:image\/(png|jpeg|svg\+xml);base64,/.test(b.logo) && b.logo.length <= MAX_LOGO_CHARS ? b.logo : null;
  return {
    name: str(b.name, 120).trim(),
    handle: str(b.handle, 80).trim(),
    logo,
    font: pick(b.font, FONTS, DEFAULT_BRAND.font),
    palette: b.palette ? palette(b.palette) : DEFAULT_BRAND.palette,
  };
}

/**
 * A short fingerprint of what the editor confirmed: the words on the graphic and in the
 * caption, plus the source. Colors and layout aren't included, because changing them doesn't
 * change what the post claims. Not a security hash; it only detects edits.
 */
export function contentFingerprint(design: Design): string {
  const content = JSON.stringify([
    design.itemId,
    design.origin,
    design.badge,
    design.stat,
    design.headline,
    design.body,
    design.disclaimer,
    design.caption ?? null,
    design.references.map((r) => [r.url, r.label]),
    // Pictures change what a post shows, so swapping one needs a fresh check. Moving one doesn't.
    design.background?.assetId ?? null,
    design.images.map((i) => i.assetId),
  ]);
  // cyrb53: fast, dependency-free, and identical in the browser and on the server.
  let h1 = 0xdeadbeef;
  let h2 = 0x41c6ce57;
  for (let i = 0; i < content.length; i++) {
    const ch = content.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(36);
}
