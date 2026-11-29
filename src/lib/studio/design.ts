import { DEFAULT_BRAND, DISCLAIMER, PALETTES } from "./draft";
import type { AiDraft, Brand, Design, FontId, FormatId, Palette, Reference, TemplateId } from "./types";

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
    ai: aiDraft(d.ai),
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
    design.references.map((r) => r.url),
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
