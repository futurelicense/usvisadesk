import type { Metadata } from "next";
import { TourDemo, type TourItem } from "@/components/tour/TourDemo";
import { getCurrentUser } from "@/server/auth";
import { listNiches, nicheFeed, nicheSources } from "@/server/feed";
import "./tour.css";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Take the tour",
  description: "See how Syntra turns live industry updates into posts and infographics, with real updates and no sign-up.",
};

const FALLBACK: TourItem[] = [
  {
    id: "a",
    title: "Agency raises the annual filing fee to $715 from March 1",
    summary: "The new fee applies to filings postmarked on or after March 1. Requests sent before then keep the old fee. The agency says the change funds faster processing.",
    sourceName: "Official notice",
    sourceTier: "official",
    publishedAt: new Date().toISOString(),
    url: "#",
  },
  {
    id: "b",
    title: "Processing times fall to 4.2 months as backlog clears",
    summary: "Median processing time dropped for the third quarter in a row. Applicants in most categories should see decisions sooner.",
    sourceName: "Trusted outlet",
    sourceTier: "news",
    publishedAt: new Date().toISOString(),
    url: "#",
  },
  {
    id: "c",
    title: "New online portal opens for renewals",
    summary: "Renewals can now be filed and paid online. Paper filing stays available for those who need it.",
    sourceName: "Official notice",
    sourceTier: "official",
    publishedAt: new Date().toISOString(),
    url: "#",
  },
];

/** A public, no-sign-up walkthrough built on real updates from one industry. */
export default async function TourPage() {
  const [user, niches] = await Promise.all([getCurrentUser(), listNiches()]);
  const sample = niches.find((n) => n.slug === "immigration") ?? niches[0];
  let items: TourItem[] = [];
  if (sample) {
    const sources = (await nicheSources(sample.id)).filter((s) => s.isDefault);
    const feed = await nicheFeed(sample, { sourceIds: sources.map((s) => s.id), limit: 60, days: 45 });
    // Lead with ones that have a summary, mixing official and reported.
    const withSummary = feed.filter((i) => (i.summary ?? "").length > 60);
    const official = withSummary.filter((i) => i.sourceTier === "official").slice(0, 2);
    const news = withSummary.filter((i) => i.sourceTier !== "official").slice(0, 2);
    items = [...official, ...news]
      .sort((a, b) => b.publishedAt.localeCompare(a.publishedAt))
      .slice(0, 3)
      .map((i) => ({
        id: i.id,
        title: i.title,
        summary: i.summary,
        sourceName: i.sourceName.split(" · ")[0],
        sourceTier: i.sourceTier,
        publishedAt: i.publishedAt,
        url: i.url,
      }));
  }
  if (items.length < 2) items = FALLBACK;

  return (
    <TourDemo
      items={items}
      niches={niches.map((n) => ({ slug: n.slug, name: n.name }))}
      sampleLane={sample?.name ?? "U.S. immigration"}
      signedIn={Boolean(user)}
    />
  );
}
