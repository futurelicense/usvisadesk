"use client";

import { useEffect, useId, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { buzz, toast } from "@/components/shell/celebrate";
import { Icon } from "@/components/shell/icons";
import { useIsClient } from "@/components/shell/useClient";
import { CHANNELS, MAX_NOTE, quickTimes, toLocalInput, type Channel, type Plan, type PlanKind } from "@/lib/schedule";
import { PushToggle } from "./PushToggle";

export const whenLabel = (iso: string) =>
  new Date(iso).toLocaleString(undefined, { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });

interface Props {
  kind: PlanKind;
  /** The saved item, or a function that saves it first and returns its id. */
  itemId: string | null;
  ensureItem?: () => Promise<string | null>;
  plan?: Plan | null;
  onClose: () => void;
  onSaved: (plan: Plan) => void;
  onRemoved?: (id: string) => void;
}

/** Pick when and where to post. The reminder fires at that time. */
export function ScheduleSheet({ kind, itemId, ensureItem, plan, onClose, onSaved, onRemoved }: Props) {
  const mounted = useIsClient();
  const titleId = useId();
  const [now] = useState(() => new Date());
  const picks = useMemo(() => quickTimes(now), [now]);
  const [when, setWhen] = useState(() => toLocalInput(plan ? new Date(plan.dueAt) : picks[Math.min(1, picks.length - 1)].at));
  const [channel, setChannel] = useState<Channel>(plan?.channel ?? "");
  const [note, setNote] = useState(plan?.note ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState<Plan | null>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose]);

  async function save() {
    setBusy(true);
    setError(null);
    try {
      const dueAt = new Date(when);
      if (Number.isNaN(dueAt.getTime())) throw new Error("Pick a date and time.");
      const id = itemId ?? (await ensureItem?.()) ?? null;
      if (!id) throw new Error("Save the post first, then plan it.");
      const res = await fetch(plan ? `/api/schedule/${plan.id}` : "/api/schedule", {
        method: plan ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ kind, itemId: id, dueAt: dueAt.toISOString(), channel, note }),
      });
      const data = (await res.json().catch(() => null)) as { plan?: Plan; error?: string } | null;
      if (!res.ok || !data?.plan) throw new Error(data?.error ?? "Couldn't save the plan. Try again.");
      buzz(10);
      setSaved(data.plan);
      onSaved(data.plan);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    if (!plan) return;
    setBusy(true);
    const res = await fetch(`/api/schedule/${plan.id}`, { method: "DELETE" }).catch(() => null);
    setBusy(false);
    if (res?.ok) {
      toast("Plan removed");
      onRemoved?.(plan.id);
      onClose();
    } else setError("Couldn't remove it. Try again.");
  }

  if (!mounted) return null;
  return createPortal(
    <div className="s-sheet-layer" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div className="s-sheet plan-sheet" role="dialog" aria-modal="true" aria-labelledby={titleId}>
        <div className="s-sheet-head">
          <h2 id={titleId}>{saved ? "Planned" : plan ? "Move this post" : "Schedule this post"}</h2>
          <button type="button" className="s-icon-btn" onClick={onClose}>
            <Icon name="close" title="Close" />
          </button>
        </div>

        {saved ? (
          <div className="plan-done">
            <div className="plan-done-when">
              <Icon name="clock" size={22} />
              <div>
                <strong>{whenLabel(saved.dueAt)}</strong>
                <span>
                  {CHANNELS.find((c) => c.id === saved.channel)?.label ?? "Any channel"} · we&apos;ll remind you then, and it&apos;s one tap to post.
                </span>
              </div>
            </div>
            <PushToggle compact />
            <div className="plan-done-actions">
              <a className="s-btn" href={`/api/schedule/${saved.id}/calendar`} download>
                <Icon name="calendar" size={16} /> Add to calendar
              </a>
              <button type="button" className="s-btn primary" onClick={onClose} autoFocus>
                Done
              </button>
            </div>
          </div>
        ) : (
          <form
            className="plan-form"
            onSubmit={(e) => {
              e.preventDefault();
              void save();
            }}
          >
            <fieldset>
              <legend>When</legend>
              <div className="plan-picks">
                {picks.map((p) => {
                  const value = toLocalInput(p.at);
                  return (
                    <button key={p.label} type="button" className={`s-chip${when === value ? " active" : ""}`} aria-pressed={when === value} onClick={() => setWhen(value)}>
                      {p.label}
                    </button>
                  );
                })}
              </div>
              <label className="plan-when">
                <span className="visually-hidden">Date and time</span>
                <input type="datetime-local" value={when} min={toLocalInput(now)} onChange={(e) => setWhen(e.target.value)} required />
              </label>
            </fieldset>
            <fieldset>
              <legend>Where (optional)</legend>
              <div className="plan-picks">
                {CHANNELS.map((c) => (
                  <button
                    key={c.id}
                    type="button"
                    className={`s-chip${channel === c.id ? " active" : ""}`}
                    aria-pressed={channel === c.id}
                    onClick={() => setChannel(channel === c.id ? "" : c.id)}
                  >
                    {c.label}
                  </button>
                ))}
              </div>
            </fieldset>
            <label className="plan-note">
              <span>Note to self (optional)</span>
              <textarea rows={2} maxLength={MAX_NOTE} value={note} placeholder="e.g. Tag the client, use the short caption" onChange={(e) => setNote(e.target.value)} />
            </label>
            {error ? (
              <p className="plan-error" role="alert">
                {error}
              </p>
            ) : null}
            <div className="plan-form-actions">
              {plan ? (
                <button type="button" className="s-btn danger" disabled={busy} onClick={() => void remove()}>
                  Remove
                </button>
              ) : null}
              <button type="submit" className="s-btn primary" disabled={busy}>
                <Icon name="clock" size={16} /> {busy ? "Saving…" : plan ? "Move it" : "Schedule"}
              </button>
            </div>
            <p className="plan-fine">Nothing posts by itself: at that time you get a reminder and post it with one tap.</p>
          </form>
        )}
      </div>
    </div>,
    document.body,
  );
}
