import type { IndustrySettings } from "../industry";
import type { UpdateItem } from "../types";
import type { AiDraft, Brand, Design, ElementId, FormatId, Palette, TemplateId } from "./types";

export const DISCLAIMER = "General information only, not legal advice. Check the source for details.";

export const FORMATS: Record<FormatId, { label: string; width: number; height: number }> = {
  square: { label: "Square 1:1", width: 1080, height: 1080 },
  portrait: { label: "Portrait 4:5", width: 1080, height: 1350 },
  story: { label: "Story 9:16", width: 1080, height: 1920 },
};

export const TEMPLATES: Record<TemplateId, { label: string; badge: string; statHint: string }> = {
  alert: { label: "Policy alert", badge: "Policy alert", statHint: "" },
  fee: { label: "Fee change", badge: "Fee change", statHint: "Add the fee amount" },
  deadline: { label: "Deadline", badge: "Deadline", statHint: "Add the date" },
  bulletin: { label: "Visa Bulletin", badge: "Visa Bulletin", statHint: "Add the bulletin month" },
  news: { label: "News summary", badge: "In the news", statHint: "" },
};

export const PALETTES: { label: string; palette: Palette }[] = [
  { label: "Harbor", palette: { background: "#0a1628", ink: "#f7fafc", accent: "#5fd0c5" } },
  { label: "Paper", palette: { background: "#f7f3ea", ink: "#14213d", accent: "#b4532a" } },
  { label: "Ledger", palette: { background: "#ffffff", ink: "#111827", accent: "#1d4ed8" } },
  { label: "Evergreen", palette: { background: "#12372a", ink: "#fbfada", accent: "#e9c46a" } },
  { label: "Blush", palette: { background: "#f8e9e4", ink: "#2b1d1a", accent: "#b23a48" } },
  { label: "Noir", palette: { background: "#111111", ink: "#f5f5f5", accent: "#e0b84f" } },
];

export const DEFAULT_BRAND: Brand = {
  name: "",
  handle: "",
  logo: null,
  font: "editorial",
  palette: PALETTES[0].palette,
};

const MONTH =
  "January|February|March|April|May|June|July|August|September|October|November|December";
const DEADLINE_WORDS =
  /\b(deadline|comment period|comments? (due|by)|must (file|apply|register)|registration (opens|period)|expires?|effective (on|date))\b/i;

/** Picks the template that fits the item. Used for the first draft only; the user can change it. */
export function pickTemplate(item: UpdateItem): TemplateId {
  const text = `${item.title} ${item.summary}`;
  if (item.tags.includes("visa-bulletin")) return "bulletin";
  if (item.sourceTier === "news") return "news";
  if (DEADLINE_WORDS.test(text)) return "deadline";
  if (item.tags.includes("fees")) return "fee";
  return "alert";
}

/**
 * Pulls the large figure from the source's own words. Returns "" when there is no match,
 * so a figure is never invented: the editor asks the user to add it instead.
 */
export function extractStat(template: TemplateId, item: UpdateItem): string {
  const text = `${item.title} ${item.summary}`;
  if (template === "fee") return text.match(/\$\s?\d[\d,]*(\.\d{2})?/)?.[0].replace(/\s/g, "") ?? "";
  if (template === "deadline") {
    return text.match(new RegExp(`\\b(${MONTH})\\.? \\d{1,2}(, \\d{4})?`))?.[0] ?? "";
  }
  if (template === "bulletin") return text.match(new RegExp(`\\b(${MONTH}) \\d{4}`))?.[0] ?? "";
  return "";
}

/**
 * Feed summaries are cut at a fixed length, sometimes mid-word. End a draft on the last full
 * sentence when there's enough of one, otherwise on the last full word.
 */
export function cleanBody(summary: string): string {
  const text = summary.trim();
  if (!text.endsWith("…")) return text;
  const cut = text.slice(0, -1);
  // Two lowercase letters before the period, so "U.S." doesn't count as a sentence end.
  const ends = [...cut.matchAll(/[a-z]{2}[.!?]["”)]?(?=\s)/g)];
  const last = ends.at(-1);
  if (last && last.index + last[0].length >= 40) return cut.slice(0, last.index + last[0].length);
  const space = cut.lastIndexOf(" ");
  return `${(space > 0 ? cut.slice(0, space) : cut).replace(/[\s,;:(-]+$/, "")}…`;
}

function badgeFor(item: UpdateItem, template: TemplateId, industry?: IndustrySettings): string {
  if (item.tags.includes("enforcement")) return "Enforcement";
  if (item.tags.includes("pre-publication")) return "Filed for publication";
  return industry?.templateLabels[template]?.badge || TEMPLATES[template].badge;
}

function luminance(hex: string): number {
  const value = parseInt(hex.replace("#", ""), 16);
  const channels = [(value >> 16) & 255, (value >> 8) & 255, value & 255].map((c) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * channels[0] + 0.7152 * channels[1] + 0.0722 * channels[2];
}

export function contrastRatio(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

/** Dark or light text, whichever reads better on the given color. */
export function readableOn(hex: string): string {
  return contrastRatio(hex, "#0a1628") >= contrastRatio(hex, "#ffffff") ? "#0a1628" : "#ffffff";
}

export function createDraft(
  item: UpdateItem,
  brand: Brand,
  industry?: IndustrySettings,
  template = pickTemplate(item),
): Design {
  return {
    itemId: item.id,
    origin: "update",
    notes: "",
    references: [],
    referenceText: "",
    template,
    format: "square",
    palette: brand.palette,
    font: brand.font,
    badge: badgeFor(item, template, industry),
    stat: extractStat(template, item),
    headline: item.title,
    body: cleanBody(item.summary),
    disclaimer: industry ? industry.disclaimer : DISCLAIMER,
    images: [],
    scale: {},
    offsets: {},
  };
}

/** A blank post in the workspace's brand, for announcements that don't start from an update. */
export function createOriginalDraft(brand: Brand, industry?: IndustrySettings): Design {
  return {
    itemId: "",
    origin: "original",
    notes: "",
    references: [],
    referenceText: "",
    template: "alert",
    format: "square",
    palette: brand.palette,
    font: brand.font,
    badge: industry?.originalBadge ?? "Announcement",
    stat: "",
    headline: "",
    body: "",
    disclaimer: industry ? industry.disclaimer : DISCLAIMER,
    images: [],
    scale: {},
    offsets: {},
  };
}

/** Long headlines get a smaller starting size so a draft fits before anyone touches it. */
export function headlineSize(text: string, format: FormatId, hasStat: boolean): number {
  const n = text.length;
  const base = n < 50 ? 92 : n < 90 ? 76 : n < 140 ? 62 : n < 200 ? 52 : 44;
  const roomy = format === "square" ? 1 : format === "portrait" ? 1.1 : 1.22;
  return Math.round(base * roomy * (hasStat && format === "square" ? 0.85 : 1));
}

export function formatSourceDate(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    timeZone: "America/New_York",
  });
}

/** The source line is built from the item and is not editable, so attribution can't be lost. */
export function sourceLine(item: UpdateItem): string {
  return `Source: ${item.sourceName} · ${formatSourceDate(item.publishedAt)}`;
}

/** Original posts show their references, when the editor supplied any. */
export function referenceLine(design: Design): string {
  const hosts = design.references.map((r) => r.label || sourceHost(r.url) || r.url).filter(Boolean);
  return hosts.length ? `Reference: ${hosts.join(", ")}` : "";
}

/** Google News links are long redirects, so a link is only shown on the graphic if it's direct. */
export function sourceHost(url: string): string | null {
  try {
    const host = new URL(url).hostname.replace(/^www\./, "");
    return host === "news.google.com" ? null : host;
  } catch {
    return null;
  }
}

/** Puts an AI draft onto a design. Layout and colors stay as they are. */
export function applyAiDraft(design: Design, ai: AiDraft): Design {
  const body = [ai.whatChanged, ai.whoIsAffected && `Who's affected: ${ai.whoIsAffected}`]
    .filter(Boolean)
    .join("\n\n");
  return {
    ...design,
    headline: ai.headline,
    body,
    stat: ai.keyFigure,
    caption: ai.caption,
    ai,
    // The new text has a different length, so earlier size changes no longer apply.
    scale: {},
  };
}

/** The caption keeps the original attribution: the source link, or the post's references. */
export function buildCaption(design: Design, item: UpdateItem | null): string {
  const text = design.caption?.trim() ? [design.caption] : [design.headline, design.body];
  const attribution = item
    ? [`Source: ${item.sourceName}, ${item.url}`]
    : design.references.map((r) => `Reference: ${r.label ? `${r.label}, ` : ""}${r.url}`);
  return [...text, ...attribution, design.disclaimer]
    .map((part) => part.trim())
    .filter(Boolean)
    .join("\n\n");
}

/** Hashtags as typed ("visa, #travel  eb2") become "#visa #travel #eb2". */
export function formatHashtags(raw: string | undefined): string {
  return (raw ?? "")
    .split(/[\s,]+/)
    .map((t) => t.replace(/^#+/, "").replace(/[^\p{L}\p{N}_]/gu, ""))
    .filter(Boolean)
    .slice(0, 12)
    .map((t) => `#${t}`)
    .join(" ");
}

/** The full text to share: the caption with its attribution and disclaimer, then hashtags. */
export function shareText(design: Design, item: UpdateItem | null): string {
  return [buildCaption(design, item), formatHashtags(design.hashtags)].filter(Boolean).join("\n\n");
}

/** Source and disclaimer stay anchored to the footer so they can't be dragged off the graphic. */
export function isDraggable(id: ElementId): boolean {
  return id !== "source" && id !== "disclaimer";
}
