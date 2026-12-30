"use client";

import { useEffect, useState } from "react";
import { Icon } from "@/components/shell/icons";
import { useClientValue } from "@/components/shell/useClient";

export interface DemoItem {
  id: string;
  title: string;
  summary: string;
  sourceName: string;
  sourceTier: "official" | "news";
  when: string;
}

const STAGES = [
  { label: "Discover", note: "A new update lands" },
  { label: "Read", note: "Open it in place" },
  { label: "Create", note: "A post drafts itself" },
  { label: "Share", note: "Sent, with the source" },
] as const;

const HOLD = 3200;

/** The landing hero: a short loop of one update becoming a shared post. */
export function HeroDemo({ items, lane }: { items: DemoItem[]; lane: string }) {
  const calm = useClientValue(() => window.matchMedia("(prefers-reduced-motion: reduce)").matches, false);
  const [stage, setStage] = useState(0);
  const [paused, setPaused] = useState(false);
  const [typed, setTyped] = useState(0);
  const lead = items[0];
  const caption = `Heads up 👋 ${lead.title}`;

  useEffect(() => {
    if (paused || calm) return;
    const t = setTimeout(() => {
      setStage((s) => (s + 1) % STAGES.length);
      setTyped(0);
    }, HOLD);
    return () => clearTimeout(t);
  }, [stage, paused, calm]);

  // Type the caption out during the Create stage.
  useEffect(() => {
    if (stage !== 2 || calm) return;
    if (typed >= caption.length) return;
    const t = setTimeout(() => setTyped((n) => Math.min(caption.length, n + 3)), 28);
    return () => clearTimeout(t);
  }, [stage, typed, caption.length, calm]);

  const shown = calm || stage !== 2 ? caption : caption.slice(0, typed);

  return (
    <div
      className={`hd stage-${stage}`}
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      onFocus={() => setPaused(true)}
      onBlur={() => setPaused(false)}
    >
      <div className="hd-window" aria-hidden>
        <div className="hd-head s-mono">
          <span>
            <span className="lp-live" /> {lane}
          </span>
          <span>{stage === 0 ? "1 new" : "Updated just now"}</span>
        </div>

        <ol className="hd-list">
          {items.map((item, i) => (
            <li key={item.id} className={`hd-card${i === 0 ? " lead" : ""}${i === 0 && stage >= 1 ? " open" : ""}`}>
              <span className="hd-meta">
                <span className={`s-tag ${item.sourceTier === "official" ? "official" : "reported"}`}>
                  {item.sourceTier === "official" ? "Official" : "Reported"}
                </span>
                <span className="s-mono">
                  {item.sourceName} · {item.when}
                </span>
                {i === 0 && stage === 0 ? <span className="hd-new">New</span> : null}
              </span>
              <span className="hd-title">{item.title}</span>
              {i === 0 ? <span className="hd-sum">{item.summary}</span> : null}
            </li>
          ))}
        </ol>

        <div className="hd-post">
          <div className="hd-post-head">
            <span className="hd-avatar">Y</span>
            <span>
              <strong>Your brand</strong>
              <small>Draft · Friendly</small>
            </span>
            <span className="hd-ai s-mono">
              <Icon name="sparkle" size={12} /> Drafted from source
            </span>
          </div>
          <p className="hd-caption">
            {shown}
            {stage === 2 && !calm && typed < caption.length ? <i className="hd-cursor" /> : null}
          </p>
          <div className="hd-post-foot">
            <span className="s-mono">Source: {lead.sourceName}</span>
            <span className="hd-share">
              <Icon name="whatsapp" size={16} /> {stage === 3 ? "Shared ✓" : "Share"}
            </span>
          </div>
        </div>

        <div className="hd-toast">
          <svg viewBox="0 0 36 36" width="34" height="34">
            <circle cx="18" cy="18" r="14" fill="none" stroke="rgba(255,255,255,.2)" strokeWidth="4" />
            <circle className="hd-toast-arc" cx="18" cy="18" r="14" fill="none" stroke="#5eead4" strokeWidth="4" strokeLinecap="round" strokeDasharray="88" transform="rotate(-90 18 18)" />
          </svg>
          <span>
            <strong>Shared</strong>
            <small>1 of 3 this week</small>
          </span>
        </div>
      </div>

      <ol className="hd-stages" aria-label="How it works">
        {STAGES.map((s, i) => (
          <li key={s.label}>
            <button
              type="button"
              className={i === stage ? "on" : undefined}
              aria-current={i === stage ? "step" : undefined}
              onClick={() => {
                setStage(i);
                setTyped(0);
              }}
            >
              <strong>{s.label}</strong>
              <small>{s.note}</small>
              {i === stage && !paused && !calm ? <i className="hd-timer" style={{ animationDuration: `${HOLD}ms` }} /> : null}
            </button>
          </li>
        ))}
      </ol>
    </div>
  );
}
