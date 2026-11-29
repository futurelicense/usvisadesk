import Link from "next/link";
import type { FeedItem, Topic } from "@/lib/catalog";
import { initials, timeAgo } from "@/lib/feed-view";
import { SaveButton } from "./SaveButton";

const exactDate = (iso: string) =>
  new Date(iso).toLocaleString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
    timeZone: "America/New_York",
  });

const NEW_WINDOW_MS = 24 * 3_600_000;

export function UpdateCard({
  item,
  saved,
  topics,
  hasDraft = false,
  topicHref,
  now = new Date(),
}: {
  item: FeedItem;
  saved: boolean;
  topics: Topic[];
  hasDraft?: boolean;
  /** Makes the topic chips filter the feed. */
  topicHref?: (slug: string) => string;
  now?: Date;
}) {
  const label = (slug: string) => (slug === "general" ? "Other" : (topics.find((t) => t.slug === slug)?.label ?? slug.replace(/-/g, " ")));
  const isNew = now.getTime() - new Date(item.publishedAt).getTime() < NEW_WINDOW_MS;
  const official = item.sourceTier === "official";
  const tags = item.tags.filter((t) => t !== "general");

  return (
    <article className={`uc${official ? " uc-official" : ""}`}>
      <div className="uc-avatar" aria-hidden>
        {initials(item.sourceName)}
      </div>
      <div className="uc-body">
        <div className="uc-meta">
          <span className="uc-source">{item.sourceName}</span>
          <span className={`uc-tier ${official ? "official" : "news"}`}>{official ? "Official" : "News"}</span>
          <time dateTime={item.publishedAt} title={exactDate(item.publishedAt)}>
            {timeAgo(item.publishedAt, now)}
          </time>
          {isNew ? <span className="uc-new">New</span> : null}
          {hasDraft ? <span className="uc-draft">Draft started</span> : null}
        </div>
        <h3 className="uc-title">
          <a href={item.url} target="_blank" rel="noopener noreferrer">
            {item.title}
            <span className="visually-hidden"> (opens the original in a new tab)</span>
          </a>
        </h3>
        {item.summary ? <p className="uc-summary">{item.summary}</p> : null}
        <div className="uc-foot">
          <div className="uc-tags">
            {tags.slice(0, 4).map((t) =>
              topicHref ? (
                <Link key={t} href={topicHref(t)} className="uc-tag">
                  {label(t)}
                </Link>
              ) : (
                <span key={t} className="uc-tag">
                  {label(t)}
                </span>
              ),
            )}
          </div>
          <div className="uc-actions">
            <SaveButton updateId={item.id} saved={saved} title={item.title} />
            <a className="uc-link" href={item.url} target="_blank" rel="noopener noreferrer">
              Read source ↗
            </a>
            <Link href={`/studio?update=${item.id}`} className="uc-create">
              {hasDraft ? "Continue post" : "Create post"}
            </Link>
          </div>
        </div>
      </div>
    </article>
  );
}
