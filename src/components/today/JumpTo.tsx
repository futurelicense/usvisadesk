"use client";

import { useRouter } from "next/navigation";
import { useEffect, useId, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Icon } from "@/components/shell/icons";
import { useClientValue } from "@/components/shell/useClient";

interface Props {
  lane?: string;
  items: { id: string; title: string; sourceName: string; publishedAt: string }[];
  topics: { slug: string; label: string }[];
  lanes: { slug: string; name: string }[];
}

type Result =
  | { kind: "update"; id: string; label: string; detail: string }
  | { kind: "topic"; slug: string; label: string }
  | { kind: "lane"; slug: string; label: string }
  | { kind: "search"; label: string }
  | { kind: "go"; href: string; label: string };

const fold = (s: string) => s.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

/** "Jump to…": search this lane's updates, switch lanes, filter by topic, or open a page. Ctrl/⌘ K. */
export function JumpTo({ lane, items, topics, lanes }: Props) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const [index, setIndex] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const listId = useId();
  const mac = useClientValue(() => /Mac|iPhone|iPad/.test(navigator.platform), false);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setOpen((o) => {
          if (!o) {
            setQ("");
            setIndex(0);
          }
          return !o;
        });
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);

  useEffect(() => {
    if (open) requestAnimationFrame(() => input.current?.focus());
  }, [open]);

  const results = useMemo<Result[]>(() => {
    const words = fold(q).split(/\s+/).filter(Boolean);
    const match = (text: string) => words.every((w) => fold(text).includes(w));
    if (!words.length) {
      return [
        ...lanes.filter((l) => l.slug !== (lane ?? "")).map((l) => ({ kind: "lane" as const, slug: l.slug, label: l.name })),
        { kind: "go", href: "/library", label: "Library" },
        { kind: "go", href: "/studio?new=1", label: "New post in the Studio" },
        { kind: "go", href: "/infographic?new=1", label: "New infographic" },
        ...items.slice(0, 5).map((i) => ({ kind: "update" as const, id: i.id, label: i.title, detail: i.sourceName.split(" · ")[0] })),
      ];
    }
    return [
      { kind: "search", label: q.trim() },
      ...lanes.filter((l) => match(l.name)).map((l) => ({ kind: "lane" as const, slug: l.slug, label: l.name })),
      ...topics.filter((t) => match(t.label)).map((t) => ({ kind: "topic" as const, slug: t.slug, label: t.label })),
      ...items
        .filter((i) => match(`${i.title} ${i.sourceName}`))
        .slice(0, 8)
        .map((i) => ({ kind: "update" as const, id: i.id, label: i.title, detail: i.sourceName.split(" · ")[0] })),
    ];
  }, [q, items, topics, lanes, lane]);

  const base = lane ? `/updates?lane=${lane}` : "/updates";
  const join = (path: string, query: string) => `${path}${path.includes("?") ? "&" : "?"}${query}`;

  function choose(r: Result) {
    setOpen(false);
    if (r.kind === "update") {
      router.push(`${base}#u-${r.id}`);
      // Same page: open the card directly.
      requestAnimationFrame(() => {
        const card = document.getElementById(`u-${r.id}`);
        card?.scrollIntoView({ block: "center" });
        card?.querySelector<HTMLButtonElement>(".f-card-toggle[aria-expanded='false']")?.click();
      });
    } else if (r.kind === "topic") router.push(join(base, `topic=${encodeURIComponent(r.slug)}`));
    else if (r.kind === "lane") router.push(r.slug ? `/updates?lane=${r.slug}` : "/updates");
    else if (r.kind === "search") router.push(join(base, `q=${encodeURIComponent(r.label)}`));
    else router.push(r.href);
  }

  function close() {
    setOpen(false);
    trigger.current?.focus();
  }

  return (
    <>
      <button type="button" ref={trigger} className="t-jump" onClick={() => {
          setQ("");
          setIndex(0);
          setOpen(true);
        }} aria-haspopup="dialog">
        <Icon name="search" size={18} />
        <span className="t-jump-label">Jump to…</span>
        <kbd>{mac ? "⌘K" : "Ctrl K"}</kbd>
      </button>
      {open
        ? createPortal(
            <div className="j-layer" onMouseDown={(e) => e.target === e.currentTarget && close()}>
              <div className="j-box" role="dialog" aria-modal="true" aria-label="Jump to">
                <div className="j-input">
                  <Icon name="search" />
                  <input
                    ref={input}
                    value={q}
                    onChange={(e) => {
                      setQ(e.target.value);
                      setIndex(0);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === "Escape") close();
                      else if (e.key === "ArrowDown") {
                        e.preventDefault();
                        setIndex((i) => Math.min(i + 1, results.length - 1));
                      } else if (e.key === "ArrowUp") {
                        e.preventDefault();
                        setIndex((i) => Math.max(i - 1, 0));
                      } else if (e.key === "Enter" && results[index]) {
                        e.preventDefault();
                        choose(results[index]);
                      }
                    }}
                    placeholder="Search updates, topics and lanes"
                    role="combobox"
                    aria-expanded
                    aria-controls={listId}
                    aria-activedescendant={results[index] ? `${listId}-${index}` : undefined}
                  />
                  <kbd>Esc</kbd>
                </div>
                <ul className="j-list" id={listId} role="listbox">
                  {results.map((r, i) => (
                    <li
                      key={`${r.kind}-${"id" in r ? r.id : "slug" in r ? r.slug : r.label}`}
                      id={`${listId}-${i}`}
                      role="option"
                      aria-selected={i === index}
                      className={i === index ? "active" : undefined}
                      onMouseEnter={() => setIndex(i)}
                      onClick={() => choose(r)}
                    >
                      <span className="j-kind s-mono">
                        {r.kind === "update" ? "Update" : r.kind === "topic" ? "Topic" : r.kind === "lane" ? "Lane" : r.kind === "search" ? "Search" : "Go to"}
                      </span>
                      <span className="j-label">{r.kind === "search" ? `Search for “${r.label}”` : r.label}</span>
                      {r.kind === "update" ? <span className="j-detail s-mono">{r.detail}</span> : null}
                    </li>
                  ))}
                </ul>
              </div>
            </div>,
            document.body,
          )
        : null}
    </>
  );
}
