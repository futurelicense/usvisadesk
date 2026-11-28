import type { Metadata } from "next";
import Link from "next/link";
import { UpdateCard } from "@/components/UpdateCard";
import { nicheFeed, nicheSources, staleSources } from "@/server/feed";
import { bookmarkIds, followedSourceIds, requireWorkspace } from "@/server/workspace";

export const metadata: Metadata = { title: "Updates — USVisa Desk" };
export const dynamic = "force-dynamic";

const DATE = /^\d{4}-\d{2}-\d{2}$/;

export default async function UpdatesPage({
  searchParams,
}: {
  searchParams: Promise<{ source?: string; topic?: string; from?: string; to?: string }>;
}) {
  const params = await searchParams;
  const { workspace, niche } = await requireWorkspace("/updates");
  const followed = await followedSourceIds(workspace.id);
  const sources = (await nicheSources(niche.id)).filter((s) => followed.includes(s.id));
  const feedSources = sources.filter((s) => s.connector !== "reference");
  const references = sources.filter((s) => s.connector === "reference");

  const source = feedSources.some((s) => s.id === params.source) ? params.source : undefined;
  const topic = niche.topics.some((t) => t.slug === params.topic) || params.topic === "general" ? params.topic : undefined;
  const from = params.from && DATE.test(params.from) ? params.from : undefined;
  const to = params.to && DATE.test(params.to) ? params.to : undefined;

  const [items, saved, stale] = await Promise.all([
    nicheFeed(niche, { sourceIds: followed, sourceId: source, topic, from, to, limit: 200 }),
    bookmarkIds(workspace.id),
    staleSources(feedSources.map((s) => s.id)),
  ]);
  const filtered = Boolean(source || topic || from || to);

  return (
    <>
      <header className="page-head">
        <h1>Updates</h1>
        <p className="muted">
          {niche.name} · {feedSources.length} followed source{feedSources.length === 1 ? "" : "s"} ·{" "}
          <Link href="/workspace">Change sources</Link>
        </p>
      </header>

      {references.length ? (
        <nav className="pinned" aria-label="Official resources">
          {references.map((r) => (
            <a key={r.id} href={r.url} target="_blank" rel="noopener noreferrer">
              <span className="pinned-title">{r.name}</span>
              <span className="pinned-source">{new URL(r.url).hostname.replace(/^www\./, "")}</span>
            </a>
          ))}
        </nav>
      ) : null}

      {stale.length ? (
        <div className="notice" role="status">
          <strong>Coverage may be incomplete.</strong> These sources didn&apos;t refresh recently, so newer items may
          be missing: {stale.map((s) => s.name).join(", ")}. Earlier items are still shown.
        </div>
      ) : null}

      <form className="filters" method="get">
        <label className="field">
          <span>Source</span>
          <select name="source" defaultValue={source ?? ""}>
            <option value="">All followed sources</option>
            {feedSources.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          <span>Topic</span>
          <select name="topic" defaultValue={topic ?? ""}>
            <option value="">All topics</option>
            {niche.topics.map((t) => (
              <option key={t.slug} value={t.slug}>
                {t.label}
              </option>
            ))}
            <option value="general">Other</option>
          </select>
        </label>
        <label className="field">
          <span>From</span>
          <input type="date" name="from" defaultValue={from} />
        </label>
        <label className="field">
          <span>To</span>
          <input type="date" name="to" defaultValue={to} />
        </label>
        <div className="filter-actions">
          <button className="button-secondary">Apply</button>
          {filtered ? <Link href="/updates">Clear</Link> : null}
        </div>
      </form>

      <p className="muted small" aria-live="polite">
        {items.length} update{items.length === 1 ? "" : "s"}
        {filtered ? " match these filters" : " in the last 90 days"}
      </p>

      {items.length ? (
        <div className="card-list">
          {items.map((item) => (
            <UpdateCard key={item.id} item={item} saved={saved.has(item.id)} topics={niche.topics} />
          ))}
        </div>
      ) : (
        <p className="empty-state">
          {feedSources.length
            ? "No updates match. Try clearing the filters."
            : "You aren't following any sources yet. Choose some in Workspace."}
        </p>
      )}
    </>
  );
}
