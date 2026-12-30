import type { Metadata } from "next";
import Link from "next/link";
import { Icon } from "@/components/shell/icons";
import { InfoCanvas } from "@/components/infographic/InfoCanvas";
import { HeroDemo } from "@/components/landing/HeroDemo";
import { Logo } from "@/components/shell/Logo";
import { specFromUpdate } from "@/lib/infographic";
import { cleanBody } from "@/lib/studio/draft";
import { PLAN_LABEL, TRIAL_DAYS } from "@/lib/billing";
import { timeAgo } from "@/lib/feed-view";
import { getCurrentUser } from "@/server/auth";
import { listNiches, nicheFeed, nicheSources, platformStats } from "@/server/feed";
import "./landing.css";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: { absolute: "Syntra — Discover. Create. Share." },
  description:
    "Follow live news and official updates in the industries you care about, and turn the ones that matter into posts, infographics and WhatsApp updates.",
};

const STEPS = [
  {
    n: "01",
    title: "Discover",
    text: "Pick the industries you follow. Syntra checks official sources and trusted news all day and shows only what’s new, on one calm timeline.",
  },
  {
    n: "02",
    title: "Create",
    text: "Open an update to read the summary, then turn it into a post, a branded graphic or an infographic. AI drafts from the source, and you check it.",
  },
  {
    n: "03",
    title: "Share",
    text: "Download a PNG or share straight to WhatsApp, LinkedIn and X, with the source link and disclaimer kept on every post.",
  },
];

const FEATURES = [
  { icon: "today" as const, title: "Live lanes", text: "Each industry you follow is a lane. Switch in one tap, filter by topic or source, and jump anywhere with ⌘K." },
  { icon: "post" as const, title: "Posts in seconds", text: "A caption from the update, rewritten plain, friendly or sharp, with hashtags and a source check before it goes out." },
  { icon: "chart" as const, title: "Infographics", text: "Stat, comparison, timeline and list templates in your colors, ready as a 1080px PNG." },
  { icon: "image" as const, title: "Branded graphics", text: "Your logo, palette and handle on every image, with photo backgrounds and one-click background removal." },
  { icon: "whatsapp" as const, title: "WhatsApp ready", text: "Share posts and images to WhatsApp, LinkedIn, X and Facebook straight from the app." },
  { icon: "admin" as const, title: "Source first", text: "Official notices are marked as official. Every post carries its source, so readers can check it." },
];

const PLAN_FEATURES = [
  "Every industry lane and source",
  "Posts, graphics and infographics",
  "AI drafts from the source",
  "Share to WhatsApp, LinkedIn and X",
  "Your logo and brand colors",
];

/** The public landing page, with a live sample of what's on the desk right now. */
export default async function Home() {
  const [user, niches, stats] = await Promise.all([getCurrentUser(), listNiches(), platformStats().catch(() => null)]);
  const sample = niches.find((n) => n.slug === "immigration") ?? niches[0];
  let items: { id: string; title: string; summary: string; sourceName: string; sourceTier: "official" | "news"; publishedAt: string }[] = [];
  if (sample) {
    const sources = (await nicheSources(sample.id)).filter((s) => s.isDefault);
    const feed = await nicheFeed(sample, { sourceIds: sources.map((s) => s.id), limit: 40, days: 30 });
    // Lead with an update that has a real summary, so the demo has something to show.
    const lead = feed.find((i) => (i.summary ?? "").length > 80) ?? feed[0];
    items = lead ? [lead, ...feed.filter((i) => i.id !== lead.id)].slice(0, 3) : [];
  }
  const now = new Date();
  if (!items.length) {
    items = [
      { id: "a", title: "Agency raises the annual filing fee to $715 from March 1", summary: "The new fee applies to filings postmarked on or after March 1. Requests sent before then keep the old fee.", sourceName: "Official source", sourceTier: "official", publishedAt: now.toISOString() },
      { id: "b", title: "Processing times fall to 4.2 months as backlog clears", summary: "", sourceName: "Trusted outlet", sourceTier: "news", publishedAt: now.toISOString() },
      { id: "c", title: "New online portal opens for renewals", summary: "", sourceName: "Official source", sourceTier: "official", publishedAt: now.toISOString() },
    ];
  }
  const demo = items.map((i) => ({
    id: i.id,
    title: i.title,
    summary: cleanBody(i.summary ?? "").slice(0, 180),
    sourceName: i.sourceName.split(" · ")[0],
    sourceTier: i.sourceTier,
    when: timeAgo(i.publishedAt, now),
  }));
  const spec = specFromUpdate(items[0], "Your brand");
  const start = user ? "/updates" : "/signup";

  return (
    <div className="lp">
      <header className="lp-nav">
        <Logo />
        <nav aria-label="Site">
          <Link href="/tour">Tour</Link>
          <a href="#how">How it works</a>
          <a href="#pricing">Pricing</a>
          {user ? (
            <Link href="/updates" className="s-btn primary">
              Open Syntra
            </Link>
          ) : (
            <>
              <Link href="/login">Sign in</Link>
              <Link href="/signup" className="s-btn primary">
                Start free
              </Link>
            </>
          )}
        </nav>
      </header>

      <main>
        <section className="lp-hero">
          <div className="lp-hero-copy">
            <p className="s-eyebrow">Discover. Create. Share.</p>
            <h1>
              Follow anything.
              <br />
              Make something of it.
            </h1>
            <p className="lp-lede">
              A calm workbench for tracking updates in the industries you follow, and turning the few that matter into posts,
              infographics and WhatsApp updates your audience can trust.
            </p>
            <div className="lp-actions">
              <Link href={start} className="s-btn primary lg">
                {user ? "Open your desk" : "Start free"}
              </Link>
              <Link href="/tour" className="s-btn lg lp-tour-btn">
                <span className="lp-play" aria-hidden>
                  ▶
                </span>{" "}
                Take the 60-second tour
              </Link>
            </div>
            <p className="lp-fine s-mono">
              {TRIAL_DAYS}-day free trial · every feature unlocked · then {PLAN_LABEL}
            </p>
          </div>

          <HeroDemo items={demo} lane={sample?.name ?? "Your industry"} />
        </section>

        {stats && stats.week > 0 ? (
          <section className="lp-stats" aria-label="Syntra right now">
            <div>
              <strong>{stats.week.toLocaleString()}</strong>
              <span>updates tracked this week</span>
            </div>
            <div>
              <strong>{stats.sources}</strong>
              <span>live sources checked all day</span>
            </div>
            <div>
              <strong>{stats.official}</strong>
              <span>official sources, straight from the source</span>
            </div>
            <div>
              <strong>{niches.length}</strong>
              <span>industries ready to follow</span>
            </div>
          </section>
        ) : null}

        <section className="lp-steps" id="how" aria-labelledby="how-title">
          <h2 id="how-title" className="visually-hidden">
            How it works
          </h2>
          {STEPS.map((s) => (
            <div key={s.n}>
              <p className="s-mono">{s.n}</p>
              <h3>{s.title}</h3>
              <p>{s.text}</p>
            </div>
          ))}
        </section>

        <section className="lp-section" aria-labelledby="features-title">
          <div className="lp-section-head">
            <p className="s-eyebrow">What you get</p>
            <h2 id="features-title">Everything between the news and the post.</h2>
          </div>
          <div className="lp-features">
            {FEATURES.map((f) => (
              <div key={f.title} className="lp-feature">
                <span className="lp-feature-icon">
                  <Icon name={f.icon} />
                </span>
                <h3>{f.title}</h3>
                <p>{f.text}</p>
              </div>
            ))}
          </div>
        </section>

        <section className="lp-section" aria-labelledby="make-title">
          <div className="lp-section-head">
            <p className="s-eyebrow">What you’ll make</p>
            <h2 id="make-title">One update. Three ways to share it.</h2>
          </div>
          <div className="lp-make">
            <figure className="lp-make-card">
              <div className="lp-make-post">
                <span className="lp-make-who">
                  <i>Y</i> <strong>Your brand</strong>
                </span>
                <p>
                  Heads up 👋 {items[0].title}
                  <br />
                  <br />
                  <span className="s-mono">Source: {demo[0].sourceName}</span>
                </p>
              </div>
              <figcaption>
                <Icon name="post" size={18} /> <strong>Post</strong> A caption drafted from the source
              </figcaption>
            </figure>
            <figure className="lp-make-card">
              <div className="lp-make-info" aria-hidden>
                <div>
                  <InfoCanvas spec={spec} clean />
                </div>
              </div>
              <figcaption>
                <Icon name="chart" size={18} /> <strong>Infographic</strong> A 1080px PNG in your colors
              </figcaption>
            </figure>
            <figure className="lp-make-card">
              <div className="lp-make-chat">
                <div>
                  <strong>{items[0].title}</strong>
                  <small>Source: {demo[0].sourceName}</small>
                  <em className="s-mono">✓✓</em>
                </div>
              </div>
              <figcaption>
                <Icon name="whatsapp" size={18} /> <strong>WhatsApp</strong> Straight to your groups and status
              </figcaption>
            </figure>
          </div>
          <p className="lp-make-cta">
            <Link href="/tour" className="s-btn primary lg">
              Try it in the tour
            </Link>
          </p>
        </section>

        {niches.length ? (
          <section className="lp-section" aria-labelledby="niches-title">
            <div className="lp-section-head">
              <p className="s-eyebrow">Industries</p>
              <h2 id="niches-title">Start with the lanes you care about.</h2>
            </div>
            <ul className="lp-niches">
              {niches.map((n) => (
                <li key={n.id}>
                  <strong>{n.name}</strong>
                  {n.description ? <span>{n.description}</span> : null}
                </li>
              ))}
            </ul>
          </section>
        ) : null}

        <section className="lp-section" id="pricing" aria-labelledby="pricing-title">
          <div className="lp-section-head">
            <p className="s-eyebrow">Pricing</p>
            <h2 id="pricing-title">One plan. Everything included.</h2>
          </div>
          <div className="lp-price">
            <div>
              <p className="lp-price-amount">
                ₦3,500 <span>/ month</span>
              </p>
              <p>Start with {TRIAL_DAYS} days free, with every feature unlocked. No card needed to try it.</p>
            </div>
            <ul>
              {PLAN_FEATURES.map((f) => (
                <li key={f}>
                  <Icon name="check" size={18} /> {f}
                </li>
              ))}
            </ul>
            <Link href={start} className="s-btn primary lg">
              {user ? "Open your desk" : "Start your free trial"}
            </Link>
          </div>
        </section>

        <section className="lp-cta">
          <div>
            <h2>Your desk, without the noise.</h2>
            <p>Pick your industries and make your first post in under a minute.</p>
          </div>
          <div className="lp-cta-actions">
            <Link href={start} className="s-btn lg">
              Start free
            </Link>
            <Link href="/tour" className="lp-cta-tour">
              Or take the tour first →
            </Link>
          </div>
        </section>
      </main>

      <footer className="lp-foot">
        <span className="s-mono">Syntra · Discover. Create. Share.</span>
        <span className="lp-foot-note">
          Syntra collects public sources for awareness. It isn’t legal, tax or financial advice. Check the original source before acting.
        </span>
      </footer>
    </div>
  );
}
