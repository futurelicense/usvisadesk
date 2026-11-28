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
  /** Checks to show the reviewer for the AI draft this design came from. */
  ai?: AiDraft;
  /** Size multiplier and drag offset per element, in canvas pixels. */
  scale: Partial<Record<ElementId, number>>;
  offsets: Partial<Record<ElementId, Offset>>;
}
