/** Infographics: a template, a few settings, and the facts shown. Everything is normalized here. */

export const INFO_TEMPLATES = [
  { id: "stat", label: "Stat" },
  { id: "compare", label: "Compare" },
  { id: "timeline", label: "Timeline" },
  { id: "list", label: "List" },
] as const;
export type InfoTemplate = (typeof INFO_TEMPLATES)[number]["id"];

export const INFO_COLORS = {
  blue: "#2563EB",
  sky: "#0EA5E9",
  violet: "#7A5AF8",
  coral: "#F2685B",
  amber: "#F59E0B",
  mint: "#19B394",
} as const;
export type InfoColor = keyof typeof INFO_COLORS;
/** Bar colors cycle from the chosen one. */
export const BAR_ORDER: InfoColor[] = ["blue", "violet", "coral", "amber", "mint", "sky"];

export const INFO_CHARTS = [
  { id: "hero", label: "Hero number" },
  { id: "bars", label: "Horizontal bars" },
  { id: "split", label: "Split callout" },
] as const;
export type InfoChart = (typeof INFO_CHARTS)[number]["id"];
export type InfoSize = "s" | "m" | "l";

export interface InfoRow {
  label: string;
  /** Shown as written, e.g. "€7". */
  value: string;
  /** Bar length, compared with the other rows. */
  amount: number;
}

export interface InfoStep {
  when: string;
  text: string;
}

export interface InfoSpec {
  template: InfoTemplate;
  color: InfoColor;
  size: InfoSize;
  chart: InfoChart;
  title: string;
  stat: { value: string; label: string; note: string };
  /** Heading above the bars, steps, or list. */
  heading: string;
  rows: InfoRow[];
  steps: InfoStep[];
  items: string[];
  source: string;
  /** The workspace's name, shown in the footer. */
  credit: string;
}

export const MAX_ROWS = 6;
const text = (v: unknown, max: number) => (typeof v === "string" ? v.slice(0, max) : "");
const pick = <T extends string>(v: unknown, allowed: readonly T[], fallback: T): T =>
  allowed.includes(v as T) ? (v as T) : fallback;

/** The number in a value like "€7", "45 days" or "$1,200", for bar lengths. */
export function amountOf(value: string): number {
  const match = value.replace(/,/g, "").match(/-?\d+(\.\d+)?/);
  return match ? Math.abs(Number(match[0])) : 0;
}

export function normalizeSpec(input: unknown): InfoSpec {
  const v = (input && typeof input === "object" ? input : {}) as Record<string, unknown>;
  const stat = (v.stat && typeof v.stat === "object" ? v.stat : {}) as Record<string, unknown>;
  const list = (x: unknown) => (Array.isArray(x) ? x.slice(0, MAX_ROWS) : []);
  return {
    template: pick(v.template, INFO_TEMPLATES.map((t) => t.id), "stat"),
    color: pick(v.color, Object.keys(INFO_COLORS) as InfoColor[], "blue"),
    size: pick(v.size, ["s", "m", "l"] as const, "l"),
    chart: pick(v.chart, INFO_CHARTS.map((c) => c.id), "hero"),
    title: text(v.title, 160),
    stat: { value: text(stat.value, 24), label: text(stat.label, 160), note: text(stat.note, 40) },
    heading: text(v.heading, 80),
    rows: list(v.rows).map((r) => {
      const row = (r && typeof r === "object" ? r : {}) as Record<string, unknown>;
      const value = text(row.value, 24);
      const amount = typeof row.amount === "number" && Number.isFinite(row.amount) ? Math.abs(row.amount) : amountOf(value);
      return { label: text(row.label, 40), value, amount: Math.min(amount, 1e12) };
    }),
    steps: list(v.steps).map((s) => {
      const step = (s && typeof s === "object" ? s : {}) as Record<string, unknown>;
      return { when: text(step.when, 30), text: text(step.text, 120) };
    }),
    items: list(v.items).map((i) => text(i, 120)),
    source: text(v.source, 140),
    credit: text(v.credit, 60),
  };
}

const FIGURE = /(?:[$€£₦]|A\$|C\$)\s?\d[\d,.]*\s?(?:[kKmMbB]n?|million|billion)?|\d[\d,.]*\s?(?:%|percent|days?|weeks?|months?|years?)|\b\d[\d,.]{1,}\b/;

/** A first draft from an update's headline: the most prominent figure becomes the stat. */
export function specFromUpdate(update: { title: string; summary?: string; sourceName: string; publishedAt: string }, credit: string): InfoSpec {
  const figure = update.title.match(FIGURE)?.[0] ?? update.summary?.match(FIGURE)?.[0] ?? "";
  const date = new Date(update.publishedAt).toLocaleDateString("en-US", { month: "short", year: "numeric", timeZone: "UTC" });
  // Without a figure there's no stat to lead with, so start from the summary as a list.
  const points = (update.summary ?? "").split(/(?<=[.!?])\s+/).map((p) => p.trim()).filter((p) => p.length > 12).slice(0, 3);
  return normalizeSpec({
    template: figure || !points.length ? "stat" : "list",
    chart: "hero",
    title: update.title,
    stat: { value: figure.trim(), label: update.title, note: "" },
    heading: "",
    rows: [],
    steps: [],
    items: figure ? [] : points,
    source: `Source: ${update.sourceName.split(" · ")[0]} · Reported ${date}`,
    credit,
  });
}

export function blankSpec(credit: string): InfoSpec {
  return normalizeSpec({ template: "stat", title: "", stat: { value: "", label: "", note: "" }, credit });
}
