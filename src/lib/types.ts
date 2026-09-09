export type SourceTier = "official" | "news";

export type UpdateTag =
  | "visa-bulletin"
  | "h1b"
  | "green-card"
  | "uscis-policy"
  | "forms"
  | "tps"
  | "travel"
  | "general";

export interface UpdateItem {
  id: string;
  title: string;
  summary: string;
  url: string;
  publishedAt: string;
  sourceName: string;
  sourceTier: SourceTier;
  tags: UpdateTag[];
}

export interface UpdatesStore {
  lastRefreshedAt: string | null;
  items: UpdateItem[];
}
