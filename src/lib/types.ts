export type SourceTier = "official" | "news";

export interface UpdateItem {
  id: string;
  title: string;
  summary: string;
  url: string;
  publishedAt: string;
  /** The publisher shown on cards and graphics. */
  sourceName: string;
  sourceTier: SourceTier;
  /** Topic slugs from the niche's topic list, e.g. "fees" or "enforcement". */
  tags: string[];
}
