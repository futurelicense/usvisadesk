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
}

export interface Design {
  itemId: string;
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
  /** Checks to show the reviewer for the AI draft this design came from. */
  ai?: AiDraft;
  /** Size multiplier and drag offset per element, in canvas pixels. */
  scale: Partial<Record<ElementId, number>>;
  offsets: Partial<Record<ElementId, Offset>>;
}
