import Link from "next/link";
import { toggleBookmark } from "@/app/actions/workspace";
import type { FeedItem } from "@/lib/catalog";
import type { Topic } from "@/lib/catalog";

const formatDate = (iso: string) =>
  new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "America/New_York" });

export function UpdateCard({ item, saved, topics }: { item: FeedItem; saved: boolean; topics: Topic[] }) {
  const label = (slug: string) => topics.find((t) => t.slug === slug)?.label ?? slug.replace(/-/g, " ");
  return (
    <article className="update-card">
      <div className="update-meta">
        <span className={`tier tier-${item.sourceTier}`}>{item.sourceTier === "official" ? "Official" : "News"}</span>
        <time dateTime={item.publishedAt}>{formatDate(item.publishedAt)}</time>
        <span className="source">{item.sourceName}</span>
      </div>
      <a href={item.url} target="_blank" rel="noopener noreferrer" className="update-title">
        {item.title}
      </a>
      {item.summary ? <p className="update-summary">{item.summary}</p> : null}
      <div className="card-foot">
        <div className="tag-row">
          {item.tags.map((t) => (
            <span key={t} className="tag">
              {label(t)}
            </span>
          ))}
        </div>
        <div className="card-actions">
          <form action={toggleBookmark}>
            <input type="hidden" name="updateId" value={item.id} />
            <input type="hidden" name="save" value={saved ? "0" : "1"} />
            <button className="link-button" aria-pressed={saved}>
              {saved ? "Saved ✓" : "Save"}
            </button>
          </form>
          <Link href={`/studio?update=${item.id}`} className="card-create">
            Create from this update →
          </Link>
        </div>
      </div>
    </article>
  );
}
