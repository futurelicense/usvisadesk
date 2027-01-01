"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { buzz, toast } from "@/components/shell/celebrate";
import { Icon } from "@/components/shell/icons";
import { channelLabel, GROUP_LABEL, groupOf, postUrl, type Plan, type PlanGroup } from "@/lib/schedule";
import { PushToggle } from "./PushToggle";
import { ScheduleSheet } from "./ScheduleSheet";

const ORDER: PlanGroup[] = ["due", "today", "tomorrow", "week", "later"];
const time = (iso: string) => new Date(iso).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
const day = (iso: string) => new Date(iso).toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" });

/** The Library's Planned view: what's due, what's coming, and what was posted this week. */
export function Planner({ initial }: { initial: Plan[] }) {
  const [plans, setPlans] = useState(initial);
  const [editing, setEditing] = useState<Plan | null>(null);
  const [now, setNow] = useState(() => new Date());

  // Plans move into "Due now" as their time comes.
  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 30_000);
    return () => clearInterval(t);
  }, []);

  const open = plans.filter((p) => !p.doneAt);
  const done = plans.filter((p) => p.doneAt).sort((a, b) => b.doneAt!.localeCompare(a.doneAt!));
  const groups = useMemo(() => {
    const map = new Map<PlanGroup, Plan[]>();
    for (const p of [...open].sort((a, b) => a.dueAt.localeCompare(b.dueAt))) {
      const g = groupOf(new Date(p.dueAt), now);
      map.set(g, [...(map.get(g) ?? []), p]);
    }
    return ORDER.filter((g) => map.has(g)).map((g) => ({ group: g, plans: map.get(g)! }));
  }, [open, now]);

  async function patch(plan: Plan, body: Record<string, unknown>, message: string) {
    const res = await fetch(`/api/schedule/${plan.id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }).catch(() => null);
    const data = res?.ok ? ((await res.json()) as { plan: Plan }) : null;
    if (!data) return toast("That didn't work", "Try again in a moment.");
    buzz(8);
    setPlans((all) => all.map((p) => (p.id === plan.id ? data.plan : p)));
    toast(message);
  }

  async function snooze(plan: Plan) {
    const from = Math.max(new Date().getTime(), new Date(plan.dueAt).getTime());
    await patch(plan, { dueAt: new Date(from + 60 * 60_000).toISOString(), channel: plan.channel, note: plan.note }, "Moved an hour later");
  }

  return (
    <div className="planner">
      <PushToggle />
      {groups.length ? (
        groups.map(({ group, plans: list }) => (
          <section key={group} className={`planner-group ${group}`}>
            <h2>
              {GROUP_LABEL[group]} <span className="s-count">{list.length}</span>
            </h2>
            <ul>
              {list.map((p) => (
                <li key={p.id} className="planner-row">
                  <div className="planner-time">
                    <strong>{time(p.dueAt)}</strong>
                    <span>{group === "due" || group === "week" || group === "later" ? day(p.dueAt) : ""}</span>
                  </div>
                  <div className="planner-main">
                    <Link href={postUrl(p)} className="planner-title">
                      {p.title}
                    </Link>
                    <span className="planner-meta">
                      <span className={`s-tag ${p.kind === "draft" ? "draft" : "saved"}`}>{p.kind === "draft" ? "Post" : "Infographic"}</span>
                      {channelLabel(p.channel) ? <span>{channelLabel(p.channel)}</span> : null}
                      {p.note ? <span className="planner-note">{p.note}</span> : null}
                    </span>
                  </div>
                  <div className="planner-actions">
                    {group === "due" ? (
                      <>
                        <Link href={postUrl(p)} className="s-btn primary">
                          <Icon name="share" size={16} /> Post now
                        </Link>
                        <button type="button" className="s-btn" onClick={() => void snooze(p)}>
                          +1 hour
                        </button>
                        <button type="button" className="s-icon-btn" title="Mark as posted" onClick={() => void patch(p, { done: true }, "Marked as posted")}>
                          <Icon name="check" size={18} />
                          <span className="visually-hidden">Mark {p.title} as posted</span>
                        </button>
                      </>
                    ) : (
                      <>
                        <a className="s-icon-btn" href={`/api/schedule/${p.id}/calendar`} download title="Add to calendar">
                          <Icon name="calendar" size={18} />
                          <span className="visually-hidden">Add {p.title} to calendar</span>
                        </a>
                        <button type="button" className="s-btn" onClick={() => setEditing(p)}>
                          Move
                        </button>
                      </>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          </section>
        ))
      ) : (
        <div className="l-empty">
          <span className="s-empty-icon">
            <Icon name="clock" />
          </span>
          <h2>Nothing planned yet.</h2>
          <p>Open a post or infographic, go to Share, and pick “Schedule for later”. We&apos;ll remind you when it&apos;s time.</p>
          <Link href="/library?show=drafts" className="s-btn primary">
            Pick a draft
          </Link>
        </div>
      )}
      {done.length ? (
        <section className="planner-group done">
          <h2>
            Posted this week <span className="s-count">{done.length}</span>
          </h2>
          <ul>
            {done.map((p) => (
              <li key={p.id} className="planner-row">
                <div className="planner-time">
                  <Icon name="check" size={18} />
                </div>
                <div className="planner-main">
                  <span className="planner-title">{p.title}</span>
                  <span className="planner-meta">
                    {channelLabel(p.channel) ? <span>{channelLabel(p.channel)}</span> : null}
                    <span>Planned {day(p.dueAt)}</span>
                  </span>
                </div>
                <div className="planner-actions">
                  <button type="button" className="s-btn" onClick={() => void patch(p, { done: false }, "Back on the plan")}>
                    Undo
                  </button>
                </div>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
      {editing ? (
        <ScheduleSheet
          kind={editing.kind}
          itemId={editing.itemId}
          plan={editing}
          onClose={() => setEditing(null)}
          onSaved={(p) => setPlans((all) => all.map((x) => (x.id === p.id ? p : x)))}
          onRemoved={(id) => setPlans((all) => all.filter((x) => x.id !== id))}
        />
      ) : null}
    </div>
  );
}
