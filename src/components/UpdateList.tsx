import Link from "next/link";
import type { UpdateItem } from "@/lib/types";

function formatDate(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

function tagLabel(tag: string): string {
  return tag.replace(/-/g, " ");
}

export function UpdateRow({ item, index }: { item: UpdateItem; index: number }) {
  return (
    <article
      className="update-row"
      style={{ animationDelay: `${Math.min(index, 12) * 40}ms` }}
    >
      <div className="update-meta">
        <span className={`tier tier-${item.sourceTier}`}>
          {item.sourceTier === "official" ? "Official" : "News"}
        </span>
        <time dateTime={item.publishedAt}>{formatDate(item.publishedAt)}</time>
        <span className="source">{item.sourceName}</span>
      </div>
      <a
        href={item.url}
        target="_blank"
        rel="noopener noreferrer"
        className="update-title"
      >
        {item.title}
      </a>
      {item.summary ? <p className="update-summary">{item.summary}</p> : null}
      <div className="tag-row">
        {item.tags.map((tag) => (
          <span key={tag} className="tag">
            {tagLabel(tag)}
          </span>
        ))}
        <Link href={`/studio?item=${item.id}`} className="make-post">
          Make a post →
        </Link>
      </div>
    </article>
  );
}

export function UpdateList({ items }: { items: UpdateItem[] }) {
  if (items.length === 0) {
    return (
      <p className="empty">
        No items yet. Hit <strong>Refresh feeds</strong> to pull the latest
        updates.
      </p>
    );
  }

  return (
    <div className="update-list">
      {items.map((item, index) => (
        <UpdateRow key={item.id} item={item} index={index} />
      ))}
    </div>
  );
}
