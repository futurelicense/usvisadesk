"use client";

import { useRouter } from "next/navigation";
import { useEffect, useOptimistic, useRef, useState, useTransition } from "react";
import { toggleBookmark } from "@/app/actions/workspace";
import { Icon } from "@/components/shell/icons";
import type { IndustrySettings } from "@/lib/industry";
import type { Brand } from "@/lib/studio/types";
import { Composer } from "./Composer";

export interface FeedEntry {
  id: string;
  title: string;
  summary: string;
  url: string;
  publishedAt: string;
  sourceName: string;
  sourceTier: "official" | "news";
  tags: string[];
  saved: boolean;
  draftId: string | null;
}

interface Props {
  groups: { key: string; label: string; items: FeedEntry[] }[];
  topics: { slug: string; label: string }[];
  lane?: string;
  now: string;
  brand: Brand;
  industry: IndustrySettings;
  aiEnabled: boolean;
}

const FRESH_MS = 6 * 3_600_000;
const DRAG_TYPE = "application/x-syntra-update";

function ago(iso: string, now: number): string {
  const minutes = Math.max(0, Math.round((now - new Date(iso).getTime()) / 60_000));
  if (minutes < 1) return "now";
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.round(hours / 24);
  return `${days}d ago`;
}

const exact = (iso: string) =>
  new Date(iso).toLocaleString("en-US", { month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" });

function SaveToggle({ item }: { item: FeedEntry }) {
  const [saved, setSaved] = useOptimistic(item.saved);
  const [, start] = useTransition();
  return (
    <button
      type="button"
      className="s-icon-btn"
      aria-pressed={saved}
      title={saved ? "Saved to Library" : "Save to Library"}
      onClick={() =>
        start(async () => {
          setSaved(!saved);
          const form = new FormData();
          form.set("updateId", item.id);
          form.set("save", saved ? "0" : "1");
          await toggleBookmark(form);
        })
      }
    >
      <Icon name={saved ? "bookmark-filled" : "bookmark"} size={18} />
      <span className="visually-hidden">{saved ? `Remove from saved: ${item.title}` : `Save: ${item.title}`}</span>
    </button>
  );
}

/** The Today timeline: tap a card to open it in place; Make turns it into a post or infographic. */
export function TodayFeed({ groups, topics, lane, now, brand, industry, aiEnabled }: Props) {
  const router = useRouter();
  const [open, setOpen] = useState<string | null>(null);
  const [menu, setMenu] = useState<string | null>(null);
  const [composing, setComposing] = useState<FeedEntry | null>(null);
  const [dragging, setDragging] = useState<string | null>(null);
  const [over, setOver] = useState<"post" | "infographic" | null>(null);
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const nowMs = new Date(now).getTime();
  const all = groups.flatMap((g) => g.items);
  const laneQuery = lane ? `&lane=${lane}` : "";
  const topicLabel = (slug: string) => topics.find((t) => t.slug === slug)?.label;
  const listRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!menu) return;
    const onClick = (e: MouseEvent) => {
      if (!(e.target as HTMLElement).closest(".f-make")) setMenu(null);
    };
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setMenu(null);
    document.addEventListener("click", onClick);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("click", onClick);
      document.removeEventListener("keydown", onKey);
    };
  }, [menu]);

  // A link from elsewhere (Jump to, the Library) can open one update: #u-<id>.
  useEffect(() => {
    const id = window.location.hash.startsWith("#u-") ? window.location.hash.slice(3) : null;
    if (!id || !all.some((i) => i.id === id)) return;
    const frame = requestAnimationFrame(() => {
      setOpen(id);
      document.getElementById(`u-${id}`)?.scrollIntoView({ block: "center" });
    });
    return () => cancelAnimationFrame(frame);
    // Only on first load.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const withDraft = (item: FeedEntry): FeedEntry => ({ ...item, draftId: drafts[item.id] ?? item.draftId });

  function make(kind: "post" | "graphic" | "infographic", item: FeedEntry) {
    setMenu(null);
    if (kind === "post") setComposing(withDraft(item));
    else if (kind === "graphic") {
      const draft = withDraft(item).draftId;
      router.push(draft ? `/studio?draft=${draft}` : `/studio?update=${item.id}${laneQuery}`);
    } else router.push(`/infographic?update=${item.id}${laneQuery}`);
  }

  function onDrop(kind: "post" | "infographic", e: React.DragEvent) {
    e.preventDefault();
    const id = e.dataTransfer.getData(DRAG_TYPE);
    setOver(null);
    setDragging(null);
    const item = all.find((i) => i.id === id);
    if (item) make(kind, item);
  }

  const dropProps = (kind: "post" | "infographic") => ({
    onDragOver: (e: React.DragEvent) => {
      if (!e.dataTransfer.types.includes(DRAG_TYPE)) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = "copy";
      setOver(kind);
    },
    onDragLeave: () => setOver((o) => (o === kind ? null : o)),
    onDrop: (e: React.DragEvent) => onDrop(kind, e),
  });

  return (
    <>
      <div className="f-layout">
        <div className="f-list" ref={listRef}>
          {groups.map((g) => (
            <section key={g.key} className="f-day" aria-labelledby={`d-${g.key}`}>
              <h2 id={`d-${g.key}`} className="f-day-label s-eyebrow">
                {g.label} <span className="s-count">{g.items.length}</span>
              </h2>
              <ol className="f-timeline">
                {g.items.map((raw) => {
                  const item = withDraft(raw);
                  const isOpen = open === item.id;
                  const fresh = nowMs - new Date(item.publishedAt).getTime() < FRESH_MS;
                  const official = item.sourceTier === "official";
                  const tags = item.tags.filter((t) => t !== "general").map(topicLabel).filter(Boolean).slice(0, 3);
                  return (
                    <li key={item.id} id={`u-${item.id}`} className={`f-item${fresh ? " fresh" : ""}${dragging === item.id ? " dragging" : ""}`}>
                      <span className="f-dot" aria-hidden />
                      <article
                        className={`f-card${isOpen ? " open" : ""}`}
                        draggable={!isOpen}
                        onDragStart={(e) => {
                          e.dataTransfer.setData(DRAG_TYPE, item.id);
                          e.dataTransfer.setData("text/uri-list", item.url);
                          e.dataTransfer.effectAllowed = "copy";
                          setDragging(item.id);
                        }}
                        onDragEnd={() => {
                          setDragging(null);
                          setOver(null);
                        }}
                      >
                        <button
                          type="button"
                          className="f-card-toggle"
                          aria-expanded={isOpen}
                          aria-controls={`p-${item.id}`}
                          onClick={() => setOpen(isOpen ? null : item.id)}
                        >
                          <span className="f-meta">
                            <span className={`s-tag ${official ? "official" : "reported"}`}>{official ? "Official" : "Reported"}</span>
                            <span className="f-source s-mono">{item.sourceName.split(" · ")[0]}</span>
                            {item.draftId ? <span className="s-tag draft">Draft</span> : null}
                            <time className="s-mono" dateTime={item.publishedAt} title={exact(item.publishedAt)}>
                              {ago(item.publishedAt, nowMs)}
                            </time>
                          </span>
                          <span className="f-title">{item.title}</span>
                        </button>
                        <span className="f-grip" aria-hidden title="Drag to Make">
                          <Icon name="drag" size={16} />
                        </span>
                        <div className="f-peel" id={`p-${item.id}`} hidden={!isOpen}>
                          {item.summary ? <p className="f-summary">{item.summary}</p> : null}
                          {tags.length ? (
                            <p className="f-tags">
                              {tags.map((t) => (
                                <span key={t}>{t}</span>
                              ))}
                            </p>
                          ) : null}
                          <div className="f-actions">
                            <a className="s-btn" href={item.url} target="_blank" rel="noopener noreferrer">
                              <Icon name="external" size={16} /> Open source
                            </a>
                            <SaveToggle item={item} />
                            <div className="f-make">
                              <button
                                type="button"
                                className="s-btn primary"
                                aria-haspopup="menu"
                                aria-expanded={menu === item.id}
                                onClick={() => setMenu(menu === item.id ? null : item.id)}
                              >
                                {item.draftId ? "Continue" : "Make"} <Icon name="chevron-down" size={14} />
                              </button>
                              {menu === item.id ? (
                                <div className="f-make-menu" role="menu">
                                  <button type="button" role="menuitem" onClick={() => make("post", item)}>
                                    <Icon name="post" size={18} />
                                    <span>
                                      <strong>Post</strong>
                                      <small>Headline and caption to share</small>
                                    </span>
                                  </button>
                                  <button type="button" role="menuitem" onClick={() => make("graphic", item)}>
                                    <Icon name="image" size={18} />
                                    <span>
                                      <strong>Graphic</strong>
                                      <small>A branded image in the Studio</small>
                                    </span>
                                  </button>
                                  <button type="button" role="menuitem" onClick={() => make("infographic", item)}>
                                    <Icon name="chart" size={18} />
                                    <span>
                                      <strong>Infographic</strong>
                                      <small>Stat, comparison, timeline or list</small>
                                    </span>
                                  </button>
                                </div>
                              ) : null}
                            </div>
                          </div>
                        </div>
                      </article>
                    </li>
                  );
                })}
              </ol>
            </section>
          ))}
        </div>

        <aside className={`f-tray${dragging ? " ready" : ""}`} aria-label="Make">
          <p className="f-tray-label">Make</p>
          <button
            type="button"
            className={`f-drop${over === "post" ? " over" : ""}`}
            title="Drop an update here to write a post"
            onClick={() => open && make("post", all.find((i) => i.id === open)!)}
            disabled={!open && !dragging}
            {...dropProps("post")}
          >
            <Icon name="post" />
            <span>Post</span>
          </button>
          <button
            type="button"
            className={`f-drop${over === "infographic" ? " over" : ""}`}
            title="Drop an update here to make an infographic"
            onClick={() => open && make("infographic", all.find((i) => i.id === open)!)}
            disabled={!open && !dragging}
            {...dropProps("infographic")}
          >
            <Icon name="chart" />
            <span>Infographic</span>
          </button>
          <p className="f-tray-hint">{dragging ? "Drop to start" : open ? "Make from the open update" : "Drag an update here"}</p>
        </aside>
      </div>

      {composing ? (
        <Composer
          item={composing}
          brand={brand}
          industry={industry}
          lane={lane}
          aiEnabled={aiEnabled}
          onClose={(draftId) => {
            if (draftId) setDrafts((d) => ({ ...d, [composing.id]: draftId }));
            setComposing(null);
            if (draftId) router.refresh();
          }}
        />
      ) : null}
    </>
  );
}

