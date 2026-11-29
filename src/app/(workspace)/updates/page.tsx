import type { Metadata } from "next";
import Link from "next/link";
import { UpdateCard } from "@/components/UpdateCard";
import { applyView, countBy, groupByDay, PAGE_SIZE, RANGES, readFeedView, timeAgo, viewHref } from "@/lib/feed-view";
import { nicheFeed, nicheSources, staleSources } from "@/server/feed";
import { bookmarkIds, followedSourceIds, listDrafts, requireWorkspace } from "@/server/workspace";
import "./updates.css";

export const metadata: Metadata = { title: "Updates — USVisa Desk" };
export const dynamic = "force-dynamic";

const HIGHLIGHTS = 3;

export default async function UpdatesPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const params = await searchParams;
  const { workspace, niche } = await requireWorkspace("/updates");
  const followed = await followedSourceIds(workspace.id);
  const sources = (await nicheSources(niche.id)).filter((s) => followed.includes(s.id));
  const feedSources = sources.filter((s) => s.connector !== "reference");
  const references = sources.filter((s) => s.connector === "reference");

  const view = readFeedView(params, { topics: niche.topics.map((t) => t.slug), sources: feedSources.map((s) => s.id) });
  const [all, saved, stale, drafts] = await Promise.all([
    nicheFeed(niche, { sourceIds: followed, days: 90, limit: 600 }),
    bookmarkIds(workspace.id),
    staleSources(feedSources.map((s) => s.id)),
    listDrafts(workspace.id),
  ]);
  const now = new Date();
  const draftUpdates = new Set(drafts.map((d) => d.updateId).filter(Boolean));

  const items = applyView(all, view, now);
  // Each filter's counts reflect every other active filter, so the numbers match what a click shows.
  const tierCounts = countBy(applyView(all, view, now, "tier"), (i) => [i.sourceTier]);
  const tierTotal = applyView(all, view, now, "tier").length;
  const topicCounts = countBy(applyView(all, view, now, "topic"), (i) => i.tags);
  const sourceCounts = countBy(applyView(all, view, now, "source"), (i) => i.sources.map((s) => s.id));

  const filtered = Boolean(view.tier || view.topic || view.source || view.q || view.range !== "90d");
  const highlights = filtered ? [] : all.filter((i) => i.sourceTier === "official").slice(0, HIGHLIGHTS);
  const highlightIds = new Set(highlights.map((i) => i.id));
  const listed = items.filter((i) => !highlightIds.has(i.id));
  const shown = listed.slice(0, view.limit);
  const groups = groupByDay(shown, now);

  const today = applyView(all, { range: "today", limit: PAGE_SIZE }, now);
  const week = applyView(all, { range: "7d", limit: PAGE_SIZE }, now);
  const lastRefresh = feedSources.map((s) => s.lastSuccessAt).filter(Boolean).sort().at(-1) ?? null;
  const topics = niche.topics.filter((t) => (topicCounts.get(t.slug) ?? 0) > 0 || view.topic === t.slug);
  const activeTopic = niche.topics.find((t) => t.slug === view.topic)?.label ?? (view.topic === "general" ? "Other" : undefined);
  const activeSource = feedSources.find((s) => s.id === view.source)?.name;

  // Rendered twice (a collapsible panel on phones, a sidebar on wide screens), so ids need a suffix.
  const filters = (suffix: string) => (
    <>
      <form className="uf-search" role="search" action="/updates">
        {view.tier ? <input type="hidden" name="tier" value={view.tier} /> : null}
        {view.topic ? <input type="hidden" name="topic" value={view.topic} /> : null}
        {view.source ? <input type="hidden" name="source" value={view.source} /> : null}
        {view.range !== "90d" ? <input type="hidden" name="range" value={view.range} /> : null}
        <label className="visually-hidden" htmlFor={`uf-q-${suffix}`}>
          Search updates
        </label>
        <input id={`uf-q-${suffix}`} name="q" type="search" defaultValue={view.q} placeholder="Search headlines…" />
        <button type="submit">Search</button>
      </form>

      <nav className="uf-group" aria-label="Date range">
        <h2>When</h2>
        <div className="uf-pills">
          {RANGES.map((r) => (
            <Link key={r.id} href={viewHref(view, { range: r.id })} className={view.range === r.id ? "active" : undefined} aria-current={view.range === r.id ? "true" : undefined}>
              {r.label}
            </Link>
          ))}
        </div>
      </nav>

      <nav className="uf-group" aria-label="Topics">
        <h2>Topics</h2>
        <ul className="uf-list">
          {topics.map((t) => (
            <li key={t.slug}>
              <Link
                href={viewHref(view, { topic: view.topic === t.slug ? undefined : t.slug })}
                className={view.topic === t.slug ? "active" : undefined}
                aria-current={view.topic === t.slug ? "true" : undefined}
              >
                <span>{t.label}</span>
                <span className="uf-count">{topicCounts.get(t.slug) ?? 0}</span>
              </Link>
            </li>
          ))}
        </ul>
      </nav>

      <nav className="uf-group" aria-label="Sources">
        <h2>Sources</h2>
        <ul className="uf-list">
          {feedSources.map((s) => (
            <li key={s.id}>
              <Link
                href={viewHref(view, { source: view.source === s.id ? undefined : s.id })}
                className={view.source === s.id ? "active" : undefined}
                aria-current={view.source === s.id ? "true" : undefined}
              >
                <span>{s.name}</span>
                <span className="uf-count">{sourceCounts.get(s.id) ?? 0}</span>
              </Link>
            </li>
          ))}
        </ul>
        <Link href="/workspace" className="uf-manage">
          Manage sources
        </Link>
      </nav>

      {references.length ? (
        <nav className="uf-group" aria-label="Official resources">
          <h2>Pinned links</h2>
          <ul className="uf-links">
            {references.map((r) => (
              <li key={r.id}>
                <a href={r.url} target="_blank" rel="noopener noreferrer">
                  {r.name} ↗
                </a>
              </li>
            ))}
          </ul>
        </nav>
      ) : null}
    </>
  );

  return (
    <div className="updates">
      <header className="u-hero">
        <div>
          <p className="u-kicker">{niche.name}</p>
          <h1>Updates</h1>
          <p className="u-stats">
            <strong>{today.length}</strong> today · <strong>{week.length}</strong> this week · from {feedSources.length} sources
            {lastRefresh ? <span className="muted"> · refreshed {timeAgo(new Date(lastRefresh).toISOString(), now)}</span> : null}
          </p>
        </div>
        <Link href="/studio?new=1" className="button-primary">
          Create post
        </Link>
      </header>

      {stale.length ? (
        <div className="notice" role="status">
          <strong>Coverage may be incomplete.</strong> {stale.map((s) => s.name).join(", ")}{" "}
          {stale.length === 1 ? "hasn't" : "haven't"} refreshed recently, so newer items may be missing. Earlier items are still shown.
        </div>
      ) : null}

      <div className="u-layout">
        <aside className="u-filters" aria-label="Filters">
          <details className="u-filters-toggle">
            <summary>Filters{filtered ? " (on)" : ""}</summary>
            {filters("m")}
          </details>
          <div className="u-filters-wide">{filters("w")}</div>
        </aside>

        <main className="u-main">
          <div className="u-tabs" role="tablist" aria-label="Source type">
            {(
              [
                [undefined, "All", tierTotal],
                ["official", "Official", tierCounts.get("official") ?? 0],
                ["news", "News", tierCounts.get("news") ?? 0],
              ] as const
            ).map(([tier, label, count]) => (
              <Link key={label} href={viewHref(view, { tier })} role="tab" aria-selected={view.tier === tier} className={view.tier === tier ? "active" : undefined}>
                {label} <span className="uf-count">{count}</span>
              </Link>
            ))}
          </div>

          {filtered ? (
            <div className="u-active" aria-live="polite">
              <span>
                {items.length} {items.length === 1 ? "update" : "updates"}
              </span>
              {view.q ? (
                <Link href={viewHref(view, { q: undefined })} className="u-chip">
                  “{view.q}” ✕
                </Link>
              ) : null}
              {activeTopic ? (
                <Link href={viewHref(view, { topic: undefined })} className="u-chip">
                  {activeTopic} ✕
                </Link>
              ) : null}
              {activeSource ? (
                <Link href={viewHref(view, { source: undefined })} className="u-chip">
                  {activeSource} ✕
                </Link>
              ) : null}
              {view.range !== "90d" ? (
                <Link href={viewHref(view, { range: "90d" })} className="u-chip">
                  {RANGES.find((r) => r.id === view.range)!.label} ✕
                </Link>
              ) : null}
              <Link href="/updates" className="u-clear">
                Clear all
              </Link>
            </div>
          ) : null}

          {highlights.length ? (
            <section className="u-highlights" aria-labelledby="u-hl">
              <h2 id="u-hl">Latest official</h2>
              <div className="u-hl-row">
                {highlights.map((h) => (
                  <article key={h.id} className="u-hl">
                    <p className="u-hl-meta">
                      {h.sourceName.split(" · ")[0]} · {timeAgo(h.publishedAt, now)}
                    </p>
                    <a href={h.url} target="_blank" rel="noopener noreferrer" className="u-hl-title">
                      {h.title}
                    </a>
                    <Link href={`/studio?update=${h.id}`} className="u-hl-create">
                      {draftUpdates.has(h.id) ? "Continue post →" : "Create post →"}
                    </Link>
                  </article>
                ))}
              </div>
            </section>
          ) : null}

          {groups.length ? (
            groups.map((g) => (
              <section key={g.key} className="u-day" aria-labelledby={`d-${g.key}`}>
                <h2 id={`d-${g.key}`} className="u-day-label">
                  {g.label} <span className="muted">{g.items.length}</span>
                </h2>
                <div className="u-cards">
                  {g.items.map((item) => (
                    <UpdateCard
                      key={item.id}
                      item={item}
                      saved={saved.has(item.id)}
                      topics={niche.topics}
                      hasDraft={draftUpdates.has(item.id)}
                      topicHref={(slug) => viewHref(view, { topic: slug })}
                      now={now}
                    />
                  ))}
                </div>
              </section>
            ))
          ) : highlights.length ? null : (
            <div className="empty-state">
              {feedSources.length ? (
                <>
                  <p>No updates match these filters.</p>
                  <Link href="/updates">Clear filters</Link>
                </>
              ) : (
                <>
                  <p>You aren&apos;t following any sources yet.</p>
                  <Link href="/workspace">Choose sources</Link>
                </>
              )}
            </div>
          )}

          {listed.length > shown.length ? (
            <div className="u-more">
              <Link href={viewHref(view, { limit: view.limit + PAGE_SIZE })} className="button-secondary" scroll={false}>
                Show more ({listed.length - shown.length} left)
              </Link>
            </div>
          ) : null}
        </main>
      </div>
    </div>
  );
}
