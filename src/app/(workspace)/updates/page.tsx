import type { Metadata } from "next";
import Link from "next/link";
import { TodayFeed, type FeedEntry } from "@/components/today/TodayFeed";
import { JumpTo } from "@/components/today/JumpTo";
import { TodayHero } from "@/components/today/TodayHero";
import { AppTour } from "@/components/tour/AppTour";
import { getActivity } from "@/server/activity";
import { Icon } from "@/components/shell/icons";
import { isAiConfigured } from "@/lib/studio/ai-draft";
import { applyView, countBy, groupByDay, PAGE_SIZE, RANGES, readFeedView, timeAgo, viewHref } from "@/lib/feed-view";
import { nicheFeed, nicheSources, staleSources } from "@/server/feed";
import { bookmarkIds, followedSourceIds, laneFor, listDrafts, requireWorkspace } from "@/server/workspace";
import "./today.css";

export const metadata: Metadata = { title: "Today" };
export const dynamic = "force-dynamic";

const one = (v: string | string[] | undefined) => (typeof v === "string" ? v : undefined);

export default async function TodayPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const params = await searchParams;
  const ctx = await requireWorkspace("/updates");
  const { workspace, niches } = ctx;
  const lane = laneFor(ctx, one(params.lane));
  const laneSlug = lane.id === ctx.niche.id ? undefined : lane.slug;

  const followed = await followedSourceIds(workspace.id);
  const sources = (await nicheSources(lane.id)).filter((s) => followed.includes(s.id));
  const feedSources = sources.filter((s) => s.connector !== "reference");
  const references = sources.filter((s) => s.connector === "reference");

  const view = readFeedView(params, { topics: lane.topics.map((t) => t.slug), sources: feedSources.map((s) => s.id), lane: laneSlug });
  const [all, saved, stale, drafts, activity] = await Promise.all([
    nicheFeed(lane, { sourceIds: followed, days: 90, limit: 600 }),
    bookmarkIds(workspace.id),
    staleSources(feedSources.map((s) => s.id)),
    listDrafts(workspace.id),
    getActivity(workspace.id),
  ]);
  const now = new Date();
  const draftFor = new Map(drafts.filter((d) => d.updateId).map((d) => [d.updateId!, d.id]));

  const items = applyView(all, view, now);
  const dayAgo = now.getTime() - 86400000;
  const newToday = all.filter((i) => new Date(i.publishedAt).getTime() > dayAgo).length;
  const officialWeek = all.filter((i) => i.sourceTier === "official" && new Date(i.publishedAt).getTime() > now.getTime() - 7 * 86400000).length;
  const tierCounts = countBy(applyView(all, view, now, "tier"), (i) => [i.sourceTier]);
  const tierTotal = applyView(all, view, now, "tier").length;
  const topicCounts = countBy(applyView(all, view, now, "topic"), (i) => i.tags);
  const sourceCounts = countBy(applyView(all, view, now, "source"), (i) => i.sources.map((s) => s.id));
  const filtered = Boolean(view.tier || view.topic || view.source || view.q || view.range !== "90d");
  const shown = items.slice(0, view.limit);
  const groups = groupByDay(shown, now);
  const lastRefresh = feedSources.map((s) => s.lastSuccessAt).filter(Boolean).sort().at(-1) ?? null;
  const topics = lane.topics.filter((t) => (topicCounts.get(t.slug) ?? 0) > 0 || view.topic === t.slug);
  const activeTopic = lane.topics.find((t) => t.slug === view.topic)?.label ?? (view.topic === "general" ? "Other" : undefined);
  const activeSource = feedSources.find((s) => s.id === view.source)?.name;
  const allStale = feedSources.length > 0 && stale.length === feedSources.length;
  const rangeLabel = view.range === "90d" ? "Last 90 days" : RANGES.find((r) => r.id === view.range)!.label;
  const cleared = viewHref({ range: "90d", limit: PAGE_SIZE, lane: laneSlug }, {});

  const entry = (i: (typeof shown)[number]): FeedEntry => ({
    id: i.id,
    title: i.title,
    summary: i.summary,
    url: i.url,
    publishedAt: i.publishedAt,
    sourceName: i.sourceName,
    sourceTier: i.sourceTier,
    tags: i.tags,
    saved: saved.has(i.id),
    draftId: draftFor.get(i.id) ?? null,
  });

  return (
    <div className="today">
      <AppTour />
      <header className="t-bar">
        <div className="t-bar-row">
          <nav className="t-lanes" aria-label="Industries you follow" data-tour="lanes">
            {niches.map((n) => {
              const active = n.id === lane.id;
              return (
                <Link
                  key={n.id}
                  href={viewHref({ ...view, limit: PAGE_SIZE }, { lane: n.id === ctx.niche.id ? undefined : n.slug })}
                  className={`s-chip${active ? " active" : ""}`}
                  aria-current={active ? "true" : undefined}
                >
                  {n.name}
                </Link>
              );
            })}
            <Link href="/workspace#lanes" className="s-chip t-add-lane" title="Follow another industry">
              <Icon name="plus" size={16} />
              <span className="visually-hidden">Follow another industry</span>
            </Link>
          </nav>
          <div className="t-bar-end">
            {lastRefresh ? (
              <span className="s-mono t-updated" title={new Date(lastRefresh).toLocaleString()}>
                Updated {timeAgo(new Date(lastRefresh).toISOString(), now)}
              </span>
            ) : null}
            <JumpTo
              lane={laneSlug}
              items={all.slice(0, 300).map((i) => ({ id: i.id, title: i.title, sourceName: i.sourceName, publishedAt: i.publishedAt }))}
              topics={topics.map((t) => ({ slug: t.slug, label: t.label }))}
              lanes={niches.map((n) => ({ slug: n.id === ctx.niche.id ? "" : n.slug, name: n.name }))}
            />
          </div>
        </div>
        <div className="s-gradient-rule" />
      </header>

      <div className="t-wrap">
        <div className="t-col">
          <TodayHero name={ctx.user.name} lane={lane.name} today={newToday} official={officialWeek} weeks={activity.weeks} />
          <div className="t-filters" data-tour="filters">
            <div className="t-tabs" role="tablist" aria-label="Source type">
              {(
                [
                  [undefined, "All", tierTotal],
                  ["official", "Official", tierCounts.get("official") ?? 0],
                  ["news", "Reported", tierCounts.get("news") ?? 0],
                ] as const
              ).map(([tier, label, count]) => (
                <Link
                  key={label}
                  href={viewHref(view, { tier })}
                  role="tab"
                  aria-selected={view.tier === tier}
                  className={view.tier === tier ? "active" : undefined}
                >
                  {label} <span className="s-count">{count}</span>
                </Link>
              ))}
            </div>
            <div className="t-menus">
              <details className="t-menu">
                <summary className="s-chip">
                  {activeTopic ?? "Topics"} <Icon name="chevron-down" size={14} />
                </summary>
                <div className="t-menu-pop">
                  {topics.length ? (
                    topics.map((t) => (
                      <Link
                        key={t.slug}
                        href={viewHref(view, { topic: view.topic === t.slug ? undefined : t.slug })}
                        className={view.topic === t.slug ? "active" : undefined}
                      >
                        <span>{t.label}</span>
                        <span className="s-count">{topicCounts.get(t.slug) ?? 0}</span>
                      </Link>
                    ))
                  ) : (
                    <p className="t-menu-empty">No topics in this view.</p>
                  )}
                </div>
              </details>
              <details className="t-menu">
                <summary className="s-chip">
                  {activeSource ?? "Sources"} <Icon name="chevron-down" size={14} />
                </summary>
                <div className="t-menu-pop">
                  {feedSources.map((s) => (
                    <Link
                      key={s.id}
                      href={viewHref(view, { source: view.source === s.id ? undefined : s.id })}
                      className={view.source === s.id ? "active" : undefined}
                    >
                      <span>{s.name}</span>
                      <span className="s-count">{sourceCounts.get(s.id) ?? 0}</span>
                    </Link>
                  ))}
                  <Link href="/workspace#sources" className="t-menu-manage">
                    Manage sources
                  </Link>
                </div>
              </details>
              <details className="t-menu">
                <summary className="s-chip">
                  {rangeLabel} <Icon name="chevron-down" size={14} />
                </summary>
                <div className="t-menu-pop narrow">
                  {RANGES.map((r) => (
                    <Link key={r.id} href={viewHref(view, { range: r.id })} className={view.range === r.id ? "active" : undefined}>
                      {r.label}
                    </Link>
                  ))}
                </div>
              </details>
            </div>
          </div>

          {filtered ? (
            <div className="t-active" aria-live="polite">
              <span className="s-mono">
                {items.length} {items.length === 1 ? "update" : "updates"}
              </span>
              {view.q ? <Link href={viewHref(view, { q: undefined })}>“{view.q}” ✕</Link> : null}
              {activeTopic ? <Link href={viewHref(view, { topic: undefined })}>{activeTopic} ✕</Link> : null}
              {activeSource ? <Link href={viewHref(view, { source: undefined })}>{activeSource} ✕</Link> : null}
              {view.range !== "90d" ? <Link href={viewHref(view, { range: "90d" })}>{RANGES.find((r) => r.id === view.range)!.label} ✕</Link> : null}
              <Link href={cleared} className="t-clear">
                Clear all
              </Link>
            </div>
          ) : null}

          {stale.length ? (
            <div className="t-state" role="status">
              <Icon name="pause" />
              <span>
                {allStale ? "Updates paused." : `${stale.map((s) => s.name).join(", ")} ${stale.length === 1 ? "is" : "are"} behind.`}{" "}
                {lastRefresh ? `Last checked ${timeAgo(new Date(lastRefresh).toISOString(), now)}.` : "Not checked yet."} Earlier items are still shown.
              </span>
              <Link href={viewHref(view, {})} className="s-btn">
                Check now
              </Link>
            </div>
          ) : null}

          {groups.length ? (
            <TodayFeed
              groups={groups.map((g) => ({ key: g.key, label: g.label, items: g.items.map(entry) }))}
              topics={lane.topics.map((t) => ({ slug: t.slug, label: t.label }))}
              lane={laneSlug}
              now={now.toISOString()}
              brand={workspace.brand}
              industry={lane.settings}
              aiEnabled={isAiConfigured() && process.env.AI_DRAFTING !== "off"}
            />
          ) : (
            <div className="t-empty">
              <span className="s-empty-icon">
                <Icon name="rss" />
              </span>
              {feedSources.length && filtered ? (
                <>
                  <h2>Nothing matches these filters.</h2>
                  <p>Try a longer date range, or clear the filters to see everything in this lane.</p>
                  <Link href={cleared} className="s-btn primary">
                    Clear filters
                  </Link>
                </>
              ) : feedSources.length ? (
                <>
                  <h2>Your desk is quiet.</h2>
                  <p>Nothing new from your sources in the last 90 days. New updates appear here as soon as they’re published.</p>
                  <Link href="/workspace#sources" className="s-btn primary">
                    Add sources
                  </Link>
                </>
              ) : (
                <>
                  <h2>Your desk is quiet.</h2>
                  <p>You aren’t following any sources in {lane.name} yet. Pick a few to start seeing updates.</p>
                  <Link href="/workspace#sources" className="s-btn primary">
                    Pick your sources
                  </Link>
                </>
              )}
            </div>
          )}

          {items.length > shown.length ? (
            <Link href={viewHref(view, { limit: view.limit + PAGE_SIZE })} className="t-more" scroll={false}>
              Show {Math.min(PAGE_SIZE, items.length - shown.length)} more
            </Link>
          ) : null}

          {references.length ? (
            <section className="t-pinned" aria-labelledby="t-pinned">
              <h2 id="t-pinned" className="s-eyebrow">
                Pinned links
              </h2>
              <ul>
                {references.map((r) => (
                  <li key={r.id}>
                    <a href={r.url} target="_blank" rel="noopener noreferrer">
                      {r.name} <Icon name="external" size={14} />
                    </a>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}
        </div>
      </div>
    </div>
  );
}
