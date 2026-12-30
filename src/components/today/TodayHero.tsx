"use client";

import Link from "next/link";
import { readGoal } from "@/components/shell/celebrate";
import { Icon } from "@/components/shell/icons";
import { useClientValue } from "@/components/shell/useClient";
import { startTour } from "@/components/tour/AppTour";
import { streak } from "@/lib/activity";

function greeting(hour: number) {
  return hour < 12 ? "Good morning" : hour < 17 ? "Good afternoon" : "Good evening";
}

/** The welcome strip at the top of Today: what's new, the week's progress, and a way into the tour. */
export function TodayHero({
  name,
  lane,
  today,
  official,
  weeks,
}: {
  name: string;
  lane: string;
  today: number;
  official: number;
  weeks: number[];
}) {
  const hello = useClientValue(() => greeting(new Date().getHours()), "Hello");
  const goal = useClientValue(readGoal, 3);
  const week = weeks.at(-1) ?? 0;
  const run = streak(weeks, goal);
  const r = 22;
  const c = 2 * Math.PI * r;
  const first = name.split(" ")[0];

  return (
    <section className="th" aria-label="Today at a glance">
      <div className="th-copy">
        <p className="th-hello">
          {hello}
          {first ? `, ${first}` : ""}
        </p>
        <h1>
          {today ? (
            <>
              <strong>{today}</strong> new in {lane} today
            </>
          ) : (
            <>All caught up in {lane}</>
          )}
        </h1>
        <p className="th-sub">
          {official ? (
            <>
              <span className="th-dot" aria-hidden /> {official} official {official === 1 ? "notice" : "notices"} this week
            </>
          ) : (
            "Pick a card below and make something of it."
          )}
        </p>
      </div>
      <Link href="/me" className="th-ring" aria-label={`${week} of ${goal} shared this week. Open your progress.`}>
        <svg viewBox="0 0 56 56" width="56" height="56" aria-hidden>
          <circle cx="28" cy="28" r={r} fill="none" stroke="rgba(255,255,255,.22)" strokeWidth="6" />
          <circle
            cx="28"
            cy="28"
            r={r}
            fill="none"
            stroke="#fff"
            strokeWidth="6"
            strokeLinecap="round"
            strokeDasharray={c}
            strokeDashoffset={c * (1 - Math.min(1, week / goal))}
            transform="rotate(-90 28 28)"
          />
          <text x="28" y="33" textAnchor="middle" fill="#fff" fontSize="15" fontWeight="700">
            {week}
          </text>
        </svg>
        <span>
          <strong>
            {week} of {goal}
          </strong>
          <small>{run > 0 ? `${run}-week streak` : "shared this week"}</small>
        </span>
      </Link>
      <button type="button" className="th-tour" onClick={startTour}>
        <Icon name="sparkle" size={16} /> Take the tour
      </button>
    </section>
  );
}
