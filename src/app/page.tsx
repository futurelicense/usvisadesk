import { RefreshButton } from "@/components/RefreshButton";
import { UpdateList } from "@/components/UpdateList";
import { ingestAll } from "@/lib/ingest";
import { PINNED_OFFICIAL } from "@/lib/sources";
import { readStore } from "@/lib/store";

export const dynamic = "force-dynamic";

function formatStamp(iso: string | null, newestArticleAt: string | null): string {
  if (!iso) return "Feeds not checked yet";
  const checked = new Date(iso).toLocaleString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
  if (!newestArticleAt) return `Feeds checked ${checked}`;
  const newest = new Date(newestArticleAt).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
  return `Feeds checked ${checked} · newest story ${newest}`;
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

  const official = store.items.filter((i) => i.sourceTier === "official").slice(0, 20);
  const news = store.items.filter((i) => i.sourceTier === "news").slice(0, 40);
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
          then the week&apos;s news.
        </p>
        <div className="hero-actions">
          <RefreshButton />
          <p className="stamp">
            {formatStamp(store.lastRefreshedAt, newestArticleAt)}
          </p>
        </div>
      </header>

      <section className="section" aria-labelledby="official-heading">
        <div className="section-head">
          <div>
            <h2 id="official-heading">Must-know · Official</h2>
            <p>Federal Register, USCIS, and Visa Bulletin references.</p>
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
            <h2 id="news-heading">This week · News</h2>
            <p>Filtered coverage on visas, green cards, and immigration policy.</p>
          </div>
        </div>
        <UpdateList items={news} />
      </section>

      <footer className="disclaimer">
        USVisa Desk aggregates public sources for awareness only. It is not legal
        advice. Always verify on the original agency or publisher page before
        acting.
      </footer>
    </main>
  );
}
