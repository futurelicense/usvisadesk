"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";
import { toggleBookmark } from "@/app/actions/workspace";
import { buzz, toast } from "@/components/shell/celebrate";
import { Icon } from "@/components/shell/icons";
import { useClientValue } from "@/components/shell/useClient";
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

function SaveToggle({ item, saved, onToggle }: { item: FeedEntry; saved: boolean; onToggle: () => void }) {
  return (
    <button type="button" className={`s-icon-btn f-save${saved ? " on" : ""}`} aria-pressed={saved} title={saved ? "Saved to Library" : "Save to Library"} onClick={onToggle}>
      <Icon name={saved ? "bookmark-filled" : "bookmark"} size={18} />
      <span className="visually-hidden">{saved ? `Remove from saved: ${item.title}` : `Save: ${item.title}`}</span>
    </button>
  );
}

const SWIPE_AT = 84;
const SWIPE_MAX = 140;
const PULL_AT = 64;
const TIP_KEY = "syntra-tip-swipe";
const seenKey = (lane?: string) => `syntra-seen:${lane ?? "main"}`;
const readNumber = (key: string) => () => {
  try {
    return Number(window.localStorage.getItem(key) ?? 0) || 0;
  } catch {
    return 0;
  }
};
const touchDevice = () => window.matchMedia("(hover: none) and (pointer: coarse)").matches;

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
  const [savedOverride, setSavedOverride] = useState<Record<string, boolean>>({});
  const [, startSave] = useTransition();
  const [refreshing, startRefresh] = useTransition();
  const [swipe, setSwipe] = useState<{ id: string; dx: number } | null>(null);
  const gesture = useRef<{ id: string; x: number; y: number; locked: "x" | "y" | null; passed: boolean } | null>(null);
  // When a swipe ended, so the click that follows it doesn't also open the card.
  const swipedAt = useRef(0);
  const [pull, setPull] = useState(0);
  const pullStart = useRef<number | null>(null);

  // What arrived since the last visit to this lane. Read once; written when leaving the page.
  const seenAt = useClientValue(readNumber(seenKey(lane)), 0);
  const touch = useClientValue(touchDevice, false);
  const tipSeen = useClientValue(readNumber(TIP_KEY), 1);
  const [tipClosed, setTipClosed] = useState(false);
  const unseen = seenAt ? all.filter((i) => new Date(i.publishedAt).getTime() > seenAt) : [];
  const lastUnseen = unseen.at(-1)?.id;
  const firstId = all[0]?.id;

  useEffect(() => {
    const key = seenKey(lane);
    const mark = () => {
      try {
        window.localStorage.setItem(key, String(Date.now()));
      } catch {
        /* Private mode. */
      }
    };
    const onHide = () => document.visibilityState === "hidden" && mark();
    document.addEventListener("visibilitychange", onHide);
    window.addEventListener("pagehide", mark);
    return () => {
      document.removeEventListener("visibilitychange", onHide);
      window.removeEventListener("pagehide", mark);
      mark();
    };
  }, [lane]);

  // Pull down at the top of the page to check for new updates.
  useEffect(() => {
    if (!touch) return;
    const onStart = (e: TouchEvent) => {
      pullStart.current = window.scrollY <= 0 && !(e.target as HTMLElement).closest("dialog, [role=dialog]") ? e.touches[0].clientY : null;
    };
    const onMove = (e: TouchEvent) => {
      if (pullStart.current === null) return;
      const dy = e.touches[0].clientY - pullStart.current;
      if (dy <= 0 || window.scrollY > 0) {
        setPull(0);
        return;
      }
      setPull((p) => {
        const next = Math.min(110, dy * 0.45);
        if (p < PULL_AT && next >= PULL_AT) buzz(10);
        return next;
      });
    };
    const onEnd = () => {
      if (pullStart.current === null) return;
      pullStart.current = null;
      setPull((p) => {
        if (p >= PULL_AT) startRefresh(() => router.refresh());
        return 0;
      });
    };
    window.addEventListener("touchstart", onStart, { passive: true });
    window.addEventListener("touchmove", onMove, { passive: true });
    window.addEventListener("touchend", onEnd);
    window.addEventListener("touchcancel", onEnd);
    return () => {
      window.removeEventListener("touchstart", onStart);
      window.removeEventListener("touchmove", onMove);
      window.removeEventListener("touchend", onEnd);
      window.removeEventListener("touchcancel", onEnd);
    };
  }, [touch, router]);

  const isSaved = (item: FeedEntry) => savedOverride[item.id] ?? item.saved;

  function toggleSave(item: FeedEntry, from: "button" | "swipe" = "button") {
    const next = !isSaved(item);
    setSavedOverride((o) => ({ ...o, [item.id]: next }));
    buzz(next ? [10, 30, 10] : 8);
    if (from === "swipe") toast(next ? "Saved to Library" : "Removed from saved");
    startSave(async () => {
      const form = new FormData();
      form.set("updateId", item.id);
      form.set("save", next ? "1" : "0");
      try {
        await toggleBookmark(form);
      } catch {
        setSavedOverride((o) => ({ ...o, [item.id]: !next }));
        toast("Couldn't save that", "Check your connection and try again.");
      }
    });
  }

  // Swipe a card: right saves it, left starts a post. Vertical movement scrolls as usual.
  const swipeProps = (item: FeedEntry, isOpen: boolean) => ({
    onPointerDown: (e: React.PointerEvent) => {
      if (e.pointerType !== "touch" || isOpen) return;
      gesture.current = { id: item.id, x: e.clientX, y: e.clientY, locked: null, passed: false };
    },
    onPointerMove: (e: React.PointerEvent) => {
      const g = gesture.current;
      if (!g || g.id !== item.id) return;
      const dx = e.clientX - g.x;
      const dy = e.clientY - g.y;
      if (!g.locked) {
        if (Math.abs(dx) > 12 && Math.abs(dx) > Math.abs(dy) * 1.3) {
          g.locked = "x";
          (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
        } else if (Math.abs(dy) > 10) g.locked = "y";
      }
      if (g.locked !== "x") return;
      const clamped = Math.max(-SWIPE_MAX, Math.min(SWIPE_MAX, dx));
      const passed = Math.abs(clamped) >= SWIPE_AT;
      if (passed !== g.passed) {
        g.passed = passed;
        if (passed) buzz(12);
      }
      setSwipe({ id: item.id, dx: clamped });
    },
    onPointerUp: (e: React.PointerEvent) => {
      const g = gesture.current;
      gesture.current = null;
      if (!g || g.locked !== "x") return;
      swipedAt.current = e.timeStamp;
      const dx = swipe?.id === item.id ? swipe.dx : 0;
      setSwipe(null);
      if (dx >= SWIPE_AT) toggleSave(item, "swipe");
      else if (dx <= -SWIPE_AT) make("post", item);
      if (!tipSeen) dismissTip();
    },
    onPointerCancel: () => {
      gesture.current = null;
      setSwipe(null);
    },
  });

  function dismissTip() {
    setTipClosed(true);
    try {
      window.localStorage.setItem(TIP_KEY, "1");
    } catch {
      /* Private mode. */
    }
  }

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
          {touch ? (
            <div className={`f-pull${refreshing ? " spinning" : ""}`} style={{ height: refreshing ? 48 : pull }} aria-hidden={!refreshing}>
              <span className={pull >= PULL_AT || refreshing ? "ready" : undefined}>
                <Icon name="undo" size={18} />
              </span>
              {refreshing ? <span className="visually-hidden" role="status">Checking for new updates</span> : null}
            </div>
          ) : null}
          {unseen.length ? (
            <button type="button" className="f-new" onClick={() => document.getElementById(`u-${unseen[0].id}`)?.scrollIntoView({ behavior: "smooth", block: "center" })}>
              <span className="f-new-dot" aria-hidden /> {unseen.length} new since your last visit
            </button>
          ) : null}
          {touch && !tipSeen && !tipClosed && all.length ? (
            <div className="f-tip" role="note">
              <span className="f-tip-hand" aria-hidden>
                ↔
              </span>
              <p>
                <strong>Swipe right</strong> to save, <strong>swipe left</strong> to write a post.
              </p>
              <button type="button" className="s-icon-btn" onClick={dismissTip}>
                <Icon name="close" size={16} title="Got it" />
              </button>
            </div>
          ) : null}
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
                  const saved = isSaved(item);
                  const isNew = seenAt > 0 && new Date(item.publishedAt).getTime() > seenAt;
                  const dx = swipe?.id === item.id ? swipe.dx : 0;
                  return (
                    <li
                      key={item.id}
                      id={`u-${item.id}`}
                      className={`f-item${fresh ? " fresh" : ""}${isNew ? " unseen" : ""}${dragging === item.id ? " dragging" : ""}${item.id === lastUnseen ? " last-unseen" : ""}`}
                    >
                      <span className="f-dot" aria-hidden />
                      {dx ? (
                        <span className={`f-swipe-bg ${dx > 0 ? "save" : "post"}${Math.abs(dx) >= SWIPE_AT ? " armed" : ""}`} aria-hidden>
                          {dx > 0 ? (
                            <>
                              <Icon name={saved ? "bookmark" : "bookmark-filled"} /> {saved ? "Unsave" : "Save"}
                            </>
                          ) : (
                            <>
                              Write a post <Icon name="post" />
                            </>
                          )}
                        </span>
                      ) : null}
                      <article
                        className={`f-card${isOpen ? " open" : ""}${dx ? " swiping" : ""}`}
                        data-tour={item.id === firstId ? "card" : undefined}
                        style={dx ? { transform: `translateX(${dx}px) rotate(${dx / 60}deg)` } : undefined}
                        {...swipeProps(item, isOpen)}
                        draggable={!isOpen && !touch}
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
                          onClick={(e) => {
                            if (swipedAt.current && e.timeStamp - swipedAt.current < 500) return;
                            setOpen(isOpen ? null : item.id);
                          }}
                        >
                          <span className="f-meta">
                            <span className={`s-tag ${official ? "official" : "reported"}`}>{official ? "Official" : "Reported"}</span>
                            <span className="f-source s-mono">{item.sourceName.split(" · ")[0]}</span>
                            {item.draftId ? <span className="s-tag draft">Draft</span> : null}
                            {saved ? <Icon name="bookmark-filled" size={14} className="f-saved-mark" title="Saved" /> : null}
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
                            <SaveToggle item={item} saved={saved} onToggle={() => toggleSave(item)} />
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
                      {item.id === lastUnseen ? (
                        <p className="f-caught s-mono">
                          <Icon name="check" size={14} /> You&apos;re all caught up
                        </p>
                      ) : null}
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

