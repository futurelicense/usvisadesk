import type { Narration } from "./narration";
import type { Motion } from "./reel";

export type TemplateId = "alert" | "fee" | "deadline" | "bulletin" | "news";
export type FormatId = "square" | "portrait" | "story";
export type FontId = "editorial" | "modern" | "classic";

/** Elements that can be selected on the canvas. */
export type ElementId = "badge" | "stat" | "headline" | "body" | "handle" | "source" | "disclaimer";

export interface Palette {
  background: string;
  ink: string;
  accent: string;
}

export interface Brand {
  name: string;
  handle: string;
  logo: string | null;
  font: FontId;
  palette: Palette;
}

export interface Offset {
  x: number;
  y: number;
}

export type AiDraftErrorCode =
  | "bad_request"
  | "forbidden"
  | "not_found"
  | "needs_text"
  | "not_configured"
  | "invalid_key"
  | "over_limit"
  | "rate_limited"
  | "refused"
  | "unavailable"
  | "failed";

/** What an AI draft was written from, shown to the editor next to the draft. */
export interface AiSource {
  /** Retrieved from the linked publication, pasted by the editor, or the editor's own notes. */
  kind: "retrieved" | "pasted" | "notes";
  url?: string;
  text: string;
  truncated: boolean;
}

export interface Reference {
  url: string;
  label: string;
}

export interface AiDraft {
  sufficient: boolean;
  headline: string;
  whatChanged: string;
  whoIsAffected: string;
  keyFigure: string;
  caption: string;
  sourceQuote: string;
  missingInfo: string;
  /** Figures, dates, and form numbers in the draft that aren't in the source text. */
  unverifiedFigures: string[];
  quoteVerified: boolean;
  truncated: boolean;
  source?: AiSource;
}

/** A full-bleed photo behind the post. */
export interface DesignBackground {
  assetId: string;
  /** 0 to 0.85: how much the background color is laid over the photo, so text stays readable. */
  dim: number;
  /** 0 to 100: which part of the photo stays in view vertically (50 is the middle). */
  focusY: number;
}

/** A picture placed on the post, such as a product cutout or a headshot. */
export interface DesignImage {
  id: string;
  assetId: string;
  /** Top-left corner and width, in canvas pixels. Height follows the image's shape. */
  x: number;
  y: number;
  width: number;
  /** Height divided by width. */
  aspect: number;
  opacity: number;
  /** In front of the text, or behind it. */
  front: boolean;
}

export interface Design {
  /** The update this post is about; empty for an original post. */
  itemId: string;
  origin: "update" | "original";
  /** Original posts: the editor's headline, rough notes, or full copy. */
  notes: string;
  /** Links shown on the graphic and in the caption, for original posts. */
  references: Reference[];
  /** Original posts: text the editor pasted from a reference, for AI drafting. */
  referenceText: string;
  template: TemplateId;
  format: FormatId;
  palette: Palette;
  font: FontId;
  badge: string;
  stat: string;
  headline: string;
  body: string;
  disclaimer: string;
  /** Set once an AI draft is applied; otherwise the caption is built from the text above. */
  caption?: string;
  /** Added to the end of the caption when it's shared. Not part of the source check. */
  hashtags?: string;
  /** Checks to show the reviewer for the AI draft this design came from. */
  ai?: AiDraft;
  background?: DesignBackground;
  images: DesignImage[];
  /** Set when the post is also made as a reel (a short vertical video). */
  motion?: Motion;
  /** What the voice reads over each scene of a narrated reel. */
  narration?: Narration;
  /** Size multiplier and drag offset per element, in canvas pixels. */
  scale: Partial<Record<ElementId, number>>;
  offsets: Partial<Record<ElementId, Offset>>;
}
