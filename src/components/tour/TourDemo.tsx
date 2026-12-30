"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { InfoCanvas } from "@/components/infographic/InfoCanvas";
import { buzz } from "@/components/shell/celebrate";
import { Icon } from "@/components/shell/icons";
import { Logo } from "@/components/shell/Logo";
import { specFromUpdate } from "@/lib/infographic";
import { cleanBody } from "@/lib/studio/draft";

export interface TourItem {
  id: string;
  title: string;
  summary: string;
  sourceName: string;
  sourceTier: "official" | "news";
  publishedAt: string;
  url: string;
}

const STEPS = [
  { id: "follow", label: "Follow" },
  { id: "discover", label: "Discover" },
  { id: "post", label: "Post" },
  { id: "infographic", label: "Infographic" },
  { id: "share", label: "Share" },
] as const;

const TONES = {
  plain: { label: "Plain", lead: (t: string) => t },
  friendly: { label: "Friendly", lead: (t: string) => `Heads up 👋 ${t}` },
  sharp: { label: "Sharp", lead: (t: string) => `Just in: ${t}` },
} as const;
type Tone = keyof typeof TONES;

const ago = (iso: string) => {
  const h = Math.max(1, Math.round((Date.now() - new Date(iso).getTime()) / 3600000));
  return h < 24 ? `${h}h ago` : `${Math.round(h / 24)}d ago`;
};

/** The public tour: five short, hands-on steps through what Syntra does, on real updates. */
export function TourDemo({
  items,
  niches,
  sampleLane,
  signedIn,
}: {
  items: TourItem[];
  niches: { slug: string; name: string }[];
  sampleLane: string;
  signedIn: boolean;
}) {
  const [step, setStep] = useState(0);
  const [picked, setPicked] = useState<string[]>(() => niches.slice(0, 1).map((n) => n.slug));
  const [open, setOpen] = useState<string>(items[0].id);
  const [tone, setTone] = useState<Tone>("friendly");
  const [shared, setShared] = useState(false);
  const item = items.find((i) => i.id === open) ?? items[0];
  const spec = useMemo(() => specFromUpdate(item, "Your brand"), [item]);
  const caption = `${TONES[tone].lead(item.title)}\n\n${cleanBody(item.summary)}\n\nSource: ${item.sourceName}`;
  const start = signedIn ? "/updates" : "/signup";
  const last = step === STEPS.length - 1;

  const go = (n: number) => {
    setStep(Math.max(0, Math.min(STEPS.length - 1, n)));
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement).closest("input, textarea")) return;
      if (e.key === "ArrowRight") setStep((s) => Math.min(STEPS.length - 1, s + 1));
      if (e.key === "ArrowLeft") setStep((s) => Math.max(0, s - 1));
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  return (
    <div className="tr">
      <header className="tr-nav">
        <Logo href="/" />
        <div>
          <Link href="/" className="s-btn ghost">
            Exit tour
          </Link>
          <Link href={start} className="s-btn primary">
            {signedIn ? "Open Syntra" : "Start free"}
          </Link>
        </div>
      </header>

      <nav className="tr-steps" aria-label="Tour steps">
        {STEPS.map((s, i) => (
          <button
            key={s.id}
            type="button"
            className={i === step ? "on" : i < step ? "done" : undefined}
            aria-current={i === step ? "step" : undefined}
            onClick={() => go(i)}
          >
            <span>{i < step ? <Icon name="check" size={14} /> : i + 1}</span>
            {s.label}
          </button>
        ))}
      </nav>

      <main className="tr-main" key={step}>
        {step === 0 ? (
          <section className="tr-stage">
            <div className="tr-copy">
              <p className="s-eyebrow">Step 1 · Follow</p>
              <h1>Pick the industries you care about.</h1>
              <p>
                Each one becomes a lane. Syntra checks its official sources and trusted news around the clock, so you don’t have to keep
                twenty tabs open.
              </p>
              <p className="tr-hint">Try it: tap a few.</p>
            </div>
            <div className="tr-panel">
              <div className="tr-chips">
                {niches.map((n) => {
                  const on = picked.includes(n.slug);
                  return (
                    <button
                      key={n.slug}
                      type="button"
                      className={`tr-chip${on ? " on" : ""}`}
                      aria-pressed={on}
                      onClick={() => {
                        buzz(8);
                        setPicked((p) => (on ? p.filter((x) => x !== n.slug) : [...p, n.slug]));
                      }}
                    >
                      {on ? <Icon name="check" size={16} /> : <Icon name="plus" size={16} />} {n.name}
                    </button>
                  );
                })}
              </div>
              <p className="tr-note s-mono">
                {picked.length ? `${picked.length} ${picked.length === 1 ? "lane" : "lanes"} on your desk` : "Pick at least one"}
              </p>
            </div>
          </section>
        ) : null}

        {step === 1 ? (
          <section className="tr-stage">
            <div className="tr-copy">
              <p className="s-eyebrow">Step 2 · Discover</p>
              <h1>One calm timeline. Only what’s new.</h1>
              <p>
                These are real updates from {sampleLane}. <span className="s-tag official">Official</span> means it came straight from the
                source; <span className="s-tag reported">Reported</span> is trusted news coverage.
              </p>
              <p className="tr-hint">Tap a card to read it, then pick the one you’d post about.</p>
            </div>
            <ol className="tr-feed">
              {items.map((i) => {
                const isOpen = i.id === open;
                return (
                  <li key={i.id}>
                    <button type="button" className={`tr-card${isOpen ? " open" : ""}`} aria-expanded={isOpen} onClick={() => setOpen(i.id)}>
                      <span className="tr-card-meta">
                        <span className={`s-tag ${i.sourceTier === "official" ? "official" : "reported"}`}>
                          {i.sourceTier === "official" ? "Official" : "Reported"}
                        </span>
                        <span className="s-mono">
                          {i.sourceName} · {ago(i.publishedAt)}
                        </span>
                      </span>
                      <strong>{i.title}</strong>
                      {isOpen ? <span className="tr-card-sum">{cleanBody(i.summary)}</span> : null}
                      {isOpen ? (
                        <span className="tr-card-pick">
                          <Icon name="check" size={14} /> Picked for your post
                        </span>
                      ) : null}
                    </button>
                  </li>
                );
              })}
            </ol>
          </section>
        ) : null}

        {step === 2 ? (
          <section className="tr-stage">
            <div className="tr-copy">
              <p className="s-eyebrow">Step 3 · Post</p>
              <h1>A post drafted from the source, in your voice.</h1>
              <p>
                Syntra writes the first draft straight from the update and keeps the source on it. Change the tone, edit anything, and check
                it before it goes out.
              </p>
              <div className="tr-tones" role="radiogroup" aria-label="Tone">
                {(Object.keys(TONES) as Tone[]).map((t) => (
                  <button key={t} type="button" role="radio" aria-checked={tone === t} className={tone === t ? "on" : undefined} onClick={() => setTone(t)}>
                    {TONES[t].label}
                  </button>
                ))}
              </div>
            </div>
            <article className="tr-post" aria-label="Post preview">
              <header>
                <span className="tr-avatar">Y</span>
                <span>
                  <strong>Your brand</strong>
                  <small>Just now · Public</small>
                </span>
              </header>
              <p className="tr-caption">{caption}</p>
              <footer className="s-mono">
                <Icon name="lock" size={14} /> Source and disclaimer kept on every post
              </footer>
            </article>
          </section>
        ) : null}

        {step === 3 ? (
          <section className="tr-stage">
            <div className="tr-copy">
              <p className="s-eyebrow">Step 4 · Infographic</p>
              <h1>Or turn it into an infographic.</h1>
              <p>
                Syntra picks out the key figure or points and lays them out in your colors. Choose Stat, Compare, Timeline or List, then
                download a 1080px PNG.
              </p>
            </div>
            <div className="tr-info">
              <div className="tr-info-scale">
                <InfoCanvas spec={spec} clean />
              </div>
            </div>
          </section>
        ) : null}

        {step === 4 ? (
          <section className="tr-stage">
            <div className="tr-copy">
              <p className="s-eyebrow">Step 5 · Share</p>
              <h1>Share it, and keep your rhythm.</h1>
              <p>
                Send it to WhatsApp, LinkedIn, X or Facebook in one tap. Set a weekly goal and watch your ring fill. A few trusted posts a
                week is what grows an audience.
              </p>
              {!shared ? (
                <button
                  type="button"
                  className="s-btn primary lg"
                  onClick={() => {
                    setShared(true);
                    buzz([14, 60, 22]);
                  }}
                >
                  <Icon name="whatsapp" size={18} /> Share to WhatsApp
                </button>
              ) : (
                <p className="tr-done">
                  <Icon name="check" size={18} /> Shared. That’s your first of 3 this week.
                </p>
              )}
            </div>
            <div className="tr-share">
              <div className="tr-chat">
                <div className="tr-chat-head">
                  <span className="tr-avatar g">C</span>
                  <span>
                    <strong>Clients · Updates</strong>
                    <small>WhatsApp</small>
                  </span>
                </div>
                <div className={`tr-bubble${shared ? " sent" : ""}`}>
                  <strong>{item.title}</strong>
                  <span>{cleanBody(item.summary).slice(0, 140)}…</span>
                  <small>Source: {item.sourceName}</small>
                  <em className="s-mono">{shared ? "✓✓ now" : "draft"}</em>
                </div>
              </div>
              <div className={`tr-goal${shared ? " filled" : ""}`}>
                <svg viewBox="0 0 120 120" width="120" height="120" aria-hidden>
                  <circle cx="60" cy="60" r="50" fill="none" stroke="var(--line)" strokeWidth="10" />
                  <circle
                    className="tr-goal-arc"
                    cx="60"
                    cy="60"
                    r="50"
                    fill="none"
                    stroke="var(--royal)"
                    strokeWidth="10"
                    strokeLinecap="round"
                    strokeDasharray={314}
                    strokeDashoffset={shared ? 314 * (2 / 3) : 314}
                    transform="rotate(-90 60 60)"
                  />
                  <text x="60" y="68" textAnchor="middle" fontSize="28" fontWeight="700" fill="var(--navy)">
                    {shared ? 1 : 0}/3
                  </text>
                </svg>
                <span className="s-mono">This week</span>
              </div>
            </div>
          </section>
        ) : null}
      </main>

      <footer className="tr-foot">
        <button type="button" className="s-btn" onClick={() => go(step - 1)} disabled={step === 0}>
          <Icon name="back" size={16} /> Back
        </button>
        <div className="tr-bar" aria-hidden>
          <span style={{ width: `${((step + 1) / STEPS.length) * 100}%` }} />
        </div>
        {last ? (
          <Link href={start} className="s-btn primary lg">
            {signedIn ? "Open your desk" : "Start my free trial"}
          </Link>
        ) : (
          <button type="button" className="s-btn primary lg" onClick={() => go(step + 1)} disabled={step === 0 && !picked.length}>
            Next <Icon name="chevron-right" size={16} />
          </button>
        )}
      </footer>
    </div>
  );
}
