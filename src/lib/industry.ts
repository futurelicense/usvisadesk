import { PALETTES, TEMPLATES } from "./studio/draft";
import type { Palette, TemplateId } from "./studio/types";

/**
 * Settings that make an industry more than a list of sources: what posts say at the bottom,
 * who the AI writes for, what the templates are called, and how strict the review step is.
 * Stored on each niche (an "industry" in the interface), editable by platform admins.
 */
export interface IndustrySettings {
  /** Shown at the bottom of every post. Empty means no disclaimer. */
  disclaimer: string;
  /** Who the posts are for, used by AI drafting, e.g. "tax preparers and CPAs". */
  aiAudience: string;
  /** Extra drafting rules for this industry, e.g. how to refer to people. */
  aiGuidance: string;
  /** Require an editor to confirm a source check before download and caption copy. */
  requireVerification: boolean;
  /** Palette name new workspaces start with. */
  defaultPalette: string;
  /** Renamed templates and their labels, e.g. "Policy alert" becomes "IRS guidance". */
  templateLabels: Partial<Record<TemplateId, { label?: string; badge?: string }>>;
  /** The label on original posts. */
  originalBadge: string;
}

export const DEFAULT_INDUSTRY_SETTINGS: IndustrySettings = {
  disclaimer: "General information only. Check the source for details.",
  aiAudience: "professionals who follow this industry",
  aiGuidance: "",
  requireVerification: true,
  defaultPalette: PALETTES[0].label,
  templateLabels: {},
  originalBadge: "Announcement",
};

const TEMPLATE_IDS = Object.keys(TEMPLATES) as TemplateId[];
const str = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : undefined);

export function normalizeIndustrySettings(value: unknown): IndustrySettings {
  const v = (value ?? {}) as Record<string, unknown>;
  const labels = (v.templateLabels ?? {}) as Record<string, { label?: unknown; badge?: unknown }>;
  const templateLabels: IndustrySettings["templateLabels"] = {};
  for (const id of TEMPLATE_IDS) {
    const label = str(labels[id]?.label, 40);
    const badge = str(labels[id]?.badge, 40);
    if (label || badge) templateLabels[id] = { ...(label ? { label } : {}), ...(badge ? { badge } : {}) };
  }
  return {
    // An empty string is a deliberate choice of no disclaimer, so it's kept.
    disclaimer: typeof v.disclaimer === "string" ? v.disclaimer.trim().slice(0, 400) : DEFAULT_INDUSTRY_SETTINGS.disclaimer,
    aiAudience: str(v.aiAudience, 200) || DEFAULT_INDUSTRY_SETTINGS.aiAudience,
    aiGuidance: str(v.aiGuidance, 2000) ?? "",
    requireVerification: v.requireVerification !== false,
    defaultPalette: PALETTES.some((p) => p.label === v.defaultPalette) ? String(v.defaultPalette) : DEFAULT_INDUSTRY_SETTINGS.defaultPalette,
    templateLabels,
    originalBadge: str(v.originalBadge, 40) || DEFAULT_INDUSTRY_SETTINGS.originalBadge,
  };
}

export interface TemplateInfo {
  label: string;
  badge: string;
  statHint: string;
}

/** The templates with this industry's names and labels. */
export function templatesFor(settings: IndustrySettings): Record<TemplateId, TemplateInfo> {
  const out = {} as Record<TemplateId, TemplateInfo>;
  for (const id of TEMPLATE_IDS) {
    const custom = settings.templateLabels[id];
    out[id] = {
      label: custom?.label || TEMPLATES[id].label,
      badge: custom?.badge || TEMPLATES[id].badge,
      statHint: TEMPLATES[id].statHint,
    };
  }
  return out;
}

export function paletteFor(settings: IndustrySettings): Palette {
  return (PALETTES.find((p) => p.label === settings.defaultPalette) ?? PALETTES[0]).palette;
}
