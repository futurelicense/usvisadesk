import Link from "next/link";
import { RefreshButton } from "@/components/RefreshButton";
import { UpdateList } from "@/components/UpdateList";
import { ingestAll } from "@/lib/ingest";
import { PINNED_OFFICIAL } from "@/lib/sources";
import { readStore } from "@/lib/store";
import type { UpdateItem } from "@/lib/types";

export const dynamic = "force-dynamic";

const NEWS_WINDOW_DAYS = 14;

function formatStamp(iso: string | null, newestArticleAt: string | null): string {
  if (!iso) return "Feeds not checked yet";
  const checked = new Date(iso).toLocaleString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
    timeZone: "America/New_York",
    timeZoneName: "short",
  });
  if (!newestArticleAt) return `Feeds checked ${checked}`;
  const newest = new Date(newestArticleAt).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    timeZone: "America/New_York",
  });
  return `Feeds checked ${checked} · newest story ${newest}`;
}

function recentNews(items: UpdateItem[]): UpdateItem[] {
  const cutoff = Date.now() - NEWS_WINDOW_DAYS * 24 * 60 * 60 * 1000;
  return items
    .filter((i) => i.sourceTier === "news" && new Date(i.publishedAt).getTime() >= cutoff)
    .slice(0, 40);
}

export default async function Home() {
  let store = await readStore();

  if (!store.lastRefreshedAt || store.items.length === 0) {
    try {
      const result = await ingestAll();
      store = result.store;
    } catch {
      // Keep empty store; user can refresh from the UI.
    }
  }

  const allOfficial = store.items.filter((i) => i.sourceTier === "official");
  const official = allOfficial.filter((i) => !i.tags.includes("enforcement")).slice(0, 25);
  const enforcement = allOfficial.filter((i) => i.tags.includes("enforcement")).slice(0, 10);
  const news = recentNews(store.items);
  const newestArticleAt = store.items[0]?.publishedAt ?? null;

  return (
    <main className="shell">
      <header className="hero">
        <h1 className="brand">
          USVisa
          <span>Desk</span>
        </h1>
        <p className="lede">
          One page for U.S. visa and green card updates — official notices first,
          then the latest news.
        </p>
        <div className="hero-actions">
          <RefreshButton />
          <Link href="/studio" className="studio-link">
            Open Studio →
          </Link>
          <p className="stamp">
            {formatStamp(store.lastRefreshedAt, newestArticleAt)}
          </p>
        </div>
      </header>

      <section className="section" aria-labelledby="official-heading">
        <div className="section-head">
          <div>
            <h2 id="official-heading">Must-know · Official</h2>
            <p>USCIS alerts and newsroom, Federal Register, and the Visa Bulletin.</p>
          </div>
        </div>

        <div className="pinned">
          {PINNED_OFFICIAL.map((pin) => (
            <a key={pin.url} href={pin.url} target="_blank" rel="noopener noreferrer">
              <span className="pinned-title">{pin.title}</span>
              <span className="pinned-source">{pin.sourceName}</span>
            </a>
          ))}
        </div>

        <UpdateList items={official} />
      </section>

      <section className="section" aria-labelledby="news-heading">
        <div className="section-head">
          <div>
            <h2 id="news-heading">Latest · News</h2>
            <p>
              Filtered coverage on visas, green cards, and immigration policy from
              the last {NEWS_WINDOW_DAYS} days.
            </p>
          </div>
        </div>
        <UpdateList items={news} />
      </section>

      <section className="section" aria-labelledby="enforcement-heading">
        <div className="section-head">
          <div>
            <h2 id="enforcement-heading">Enforcement · Official</h2>
            <p>Agency press releases on arrests, charges, and fraud cases.</p>
          </div>
        </div>
        <UpdateList items={enforcement} />
      </section>

      <footer className="disclaimer">
        USVisa Desk aggregates public sources for awareness only. It is not legal
        advice. Always verify on the original agency or publisher page before
        acting.
      </footer>
    </main>
  );
}
