"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { PushToggle } from "@/components/schedule/PushToggle";
import { Icon } from "@/components/shell/icons";
import { buzz, readGoal } from "@/components/shell/celebrate";
import { useClientValue } from "@/components/shell/useClient";
import { clampGoal, GOAL_KEY, streak, type Activity } from "@/lib/activity";

interface InstallPrompt extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

function Ring({ value, goal }: { value: number; goal: number }) {
  const r = 52;
  const c = 2 * Math.PI * r;
  const done = Math.min(1, value / goal);
  return (
    <svg className="me-ring" viewBox="0 0 120 120" width="132" height="132" role="img" aria-label={`${value} of ${goal} shared this week`}>
      <defs>
        <linearGradient id="me-ring-g" x1="0" x2="1" y1="0" y2="1">
          <stop offset="0" stopColor="#2563eb" />
          <stop offset="1" stopColor="#0ea5e9" />
        </linearGradient>
      </defs>
      <circle cx="60" cy="60" r={r} fill="none" stroke="var(--line)" strokeWidth="10" />
      <circle
        className="me-ring-done"
        cx="60"
        cy="60"
        r={r}
        fill="none"
        stroke="url(#me-ring-g)"
        strokeWidth="10"
        strokeLinecap="round"
        strokeDasharray={c}
        strokeDashoffset={c * (1 - done)}
        transform="rotate(-90 60 60)"
      />
      <text x="60" y="58" textAnchor="middle" className="me-ring-n">
        {value}
      </text>
      <text x="60" y="78" textAnchor="middle" className="me-ring-of">
        of {goal}
      </text>
    </svg>
  );
}

/** The phone "Me" tab: the week's progress, streak, totals, install, and account links. */
export function MeHub({ activity, name, email, workspace }: { activity: Activity; name: string; email: string; workspace: string }) {
  const storedGoal = useClientValue(readGoal, 3);
  const [goal, setGoal] = useState<number | null>(null);
  const current = goal ?? storedGoal;
  const [install, setInstall] = useState<InstallPrompt | null>(null);
  const standalone = useClientValue(() => window.matchMedia("(display-mode: standalone)").matches, false);
  const ios = useClientValue(() => /iPhone|iPad|iPod/.test(navigator.userAgent), false);

  useEffect(() => {
    const onPrompt = (e: Event) => {
      e.preventDefault();
      setInstall(e as InstallPrompt);
    };
    window.addEventListener("beforeinstallprompt", onPrompt);
    return () => window.removeEventListener("beforeinstallprompt", onPrompt);
  }, []);

  function changeGoal(delta: number) {
    const next = clampGoal(current + delta);
    setGoal(next);
    buzz(8);
    try {
      window.localStorage.setItem(GOAL_KEY, String(next));
    } catch {
      /* Private mode. */
    }
  }

  const week = activity.weeks.at(-1) ?? 0;
  const run = streak(activity.weeks, current);
  const recent = activity.weeks.slice(-8);
  const max = Math.max(current, ...recent);
  const left = Math.max(0, current - week);

  return (
    <div className="me">
      <header className="me-head">
        <span className="me-avatar" aria-hidden>
          {(name || email).slice(0, 1).toUpperCase()}
        </span>
        <div>
          <h1>{name || email.split("@")[0]}</h1>
          <p>{workspace}</p>
        </div>
      </header>

      <section className="me-week" aria-labelledby="me-week-title">
        <div className="me-week-top">
          <Ring value={week} goal={current} />
          <div className="me-week-copy">
            <p className="s-eyebrow" id="me-week-title">
              This week
            </p>
            <h2>{week >= current ? "Goal reached" : left === 1 ? "1 more to go" : `${left} more to go`}</h2>
            <p>
              {run > 0 ? (
                <>
                  <span className="me-streak">
                    <Icon name="sparkle" size={14} /> {run}-week streak
                  </span>{" "}
                </>
              ) : null}
              Posts and infographics you share count.
            </p>
            <Link href="/updates" className="s-btn primary">
              Find something to post
            </Link>
          </div>
        </div>
        <div className="me-bars" role="img" aria-label={`Shared in the last 8 weeks: ${recent.join(", ")}`}>
          {recent.map((n, i) => (
            <span key={i} className={`${n >= current ? "met" : ""}${i === recent.length - 1 ? " now" : ""}`}>
              <i style={{ height: `${Math.max(6, (n / max) * 100)}%` }} />
            </span>
          ))}
        </div>
        <div className="me-goal">
          <span>Weekly goal</span>
          <div className="me-stepper">
            <button type="button" onClick={() => changeGoal(-1)} disabled={current <= 1} aria-label="Lower the goal">
              −
            </button>
            <strong aria-live="polite">{current}</strong>
            <button type="button" onClick={() => changeGoal(1)} disabled={current >= 14} aria-label="Raise the goal">
              +
            </button>
          </div>
        </div>
      </section>

      <section className="me-stats" aria-label="Totals">
        <Link href="/library?show=published">
          <strong>{activity.published}</strong>
          <span>Shared</span>
        </Link>
        <Link href="/library?show=drafts">
          <strong>{activity.drafts}</strong>
          <span>Drafts</span>
        </Link>
        <Link href="/library?show=saved">
          <strong>{activity.saved}</strong>
          <span>Saved</span>
        </Link>
      </section>

      {!standalone ? (
        <section className="me-install">
          <img src="/syntra-mark.png" alt="" width={40} height={40} />
          <div>
            <strong>Put Syntra on your home screen</strong>
            <span>
              {install
                ? "Opens like an app, full screen."
                : ios
                  ? "Tap Share, then “Add to Home Screen”."
                  : "In your browser menu, choose “Install app” or “Add to Home screen”."}
            </span>
          </div>
          {install ? (
            <button
              type="button"
              className="s-btn primary"
              onClick={async () => {
                await install.prompt();
                setInstall(null);
              }}
            >
              Install
            </button>
          ) : null}
        </section>
      ) : null}

      <section className="me-reminders" aria-label="Reminders">
        <PushToggle />
      </section>

      <nav className="me-links" aria-label="Account">
        <Link href="/library?show=planned">
          <Icon name="clock" /> Planned posts <Icon name="chevron-right" size={18} />
        </Link>
        <Link href="/workspace#lanes">
          <Icon name="today" /> Industries and sources <Icon name="chevron-right" size={18} />
        </Link>
        <Link href="/workspace#brand">
          <Icon name="image" /> Brand <Icon name="chevron-right" size={18} />
        </Link>
        <Link href="/workspace#passkeys">
          <Icon name="passkey" /> Passkeys <Icon name="chevron-right" size={18} />
        </Link>
        <Link href="/billing">
          <Icon name="card" /> Plan and billing <Icon name="chevron-right" size={18} />
        </Link>
      </nav>
    </div>
  );
}
