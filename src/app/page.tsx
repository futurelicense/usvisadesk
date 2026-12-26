import type { Metadata } from "next";
import Link from "next/link";
import { Icon } from "@/components/shell/icons";
import { Logo } from "@/components/shell/Logo";
import { PLAN_LABEL, TRIAL_DAYS } from "@/lib/billing";
import { timeAgo } from "@/lib/feed-view";
import { getCurrentUser } from "@/server/auth";
import { listNiches, nicheFeed, nicheSources } from "@/server/feed";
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
  const [user, niches] = await Promise.all([getCurrentUser(), listNiches()]);
  const sample = niches.find((n) => n.slug === "immigration") ?? niches[0];
  let items: { id: string; title: string; sourceName: string; sourceTier: "official" | "news"; publishedAt: string }[] = [];
  if (sample) {
    const sources = (await nicheSources(sample.id)).filter((s) => s.isDefault);
    items = (await nicheFeed(sample, { sourceIds: sources.map((s) => s.id), limit: 40, days: 30 })).slice(0, 3);
  }
  const now = new Date();
  if (!items.length) {
    items = [
      { id: "a", title: "Your first official update appears here as soon as it’s published", sourceName: "Official source", sourceTier: "official", publishedAt: now.toISOString() },
      { id: "b", title: "Reported news from trusted outlets sits right next to it", sourceName: "Trusted outlet", sourceTier: "news", publishedAt: now.toISOString() },
    ];
  }
  const start = user ? "/updates" : "/signup";

  return (
    <div className="lp">
      <header className="lp-nav">
        <Logo />
        <nav aria-label="Site">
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
              <a href="#how" className="s-btn lg">
                See how it works
              </a>
            </div>
            <p className="lp-fine s-mono">
              {TRIAL_DAYS}-day free trial · every feature unlocked · then {PLAN_LABEL}
            </p>
          </div>

          <div className="lp-demo" aria-label="A sample of the desk">
            <div className="lp-demo-head s-mono">
              <span>
                <span className="lp-live" aria-hidden /> {sample?.name ?? "Your industry"}
              </span>
              <span>Updated {timeAgo(items[0].publishedAt, now)}</span>
            </div>
            <ol className="lp-demo-list">
              {items.map((item, i) => (
                <li key={item.id} className={i === 1 ? "lifted" : undefined}>
                  <span className="lp-demo-meta">
                    <span className={`s-tag ${item.sourceTier === "official" ? "official" : "reported"}`}>
                      {item.sourceTier === "official" ? "Official" : "Reported"}
                    </span>
                    <span className="s-mono">
                      {item.sourceName.split(" · ")[0]} · {timeAgo(item.publishedAt, now)}
                    </span>
                    {i === 1 ? <span className="lp-drag s-mono">↘ Dragging</span> : <Icon name="drag" size={16} className="lp-grip" />}
                  </span>
                  <span className="lp-demo-title">{item.title}</span>
                </li>
              ))}
            </ol>
            <div className="lp-tray">
              <div className="lp-tray-head s-mono">
                <span>Make tray</span>
                <span className="lp-tray-drop">Drop to start</span>
              </div>
              <div className="lp-tray-row">
                <span>
                  <Icon name="post" size={18} /> Post
                </span>
                <span className="active">
                  <Icon name="chart" size={18} /> Infographic
                </span>
              </div>
            </div>
          </div>
        </section>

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
          <Link href={start} className="s-btn lg">
            Start free
          </Link>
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
