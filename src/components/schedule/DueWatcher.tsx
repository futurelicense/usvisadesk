"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { buzz } from "@/components/shell/celebrate";
import { Icon } from "@/components/shell/icons";
import { channelLabel, postUrl, type Plan } from "@/lib/schedule";

const SEEN_KEY = "syntra.plans.dismissed";
const readSeen = (): string[] => {
  try {
    return JSON.parse(sessionStorage.getItem(SEEN_KEY) ?? "[]");
  } catch {
    return [];
  }
};

/**
 * While the app is open, shows a card when a planned post falls due. Works with no push
 * setup at all; push covers the times the app is closed.
 */
export function DueWatcher() {
  const pathname = usePathname();
  const [due, setDue] = useState<Plan | null>(null);
  const [count, setCount] = useState(0);

  const check = useCallback(async () => {
    if (document.visibilityState !== "visible") return;
    const res = await fetch("/api/schedule/due", { cache: "no-store" }).catch(() => null);
    if (!res?.ok) return;
    const { plans } = (await res.json()) as { plans: Plan[] };
    const seen = readSeen();
    const fresh = plans.filter((p) => !seen.includes(p.id));
    setCount(fresh.length);
    setDue((current) => {
      const next = fresh[0] ?? null;
      if (next && next.id !== current?.id) buzz([10, 40, 10]);
      return next;
    });
  }, []);

  useEffect(() => {
    const first = setTimeout(() => void check(), 1200);
    const t = setInterval(() => void check(), 60_000);
    const onVisible = () => void check();
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      clearTimeout(first);
      clearInterval(t);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [check]);

  const dismiss = () => {
    if (!due) return;
    sessionStorage.setItem(SEEN_KEY, JSON.stringify([...readSeen(), due.id].slice(-50)));
    setDue(null);
    void check();
  };

  // The planner already lists what's due.
  if (!due || pathname === "/library") return null;
  const where = channelLabel(due.channel);
  return (
    <div className="due-card" role="status">
      <span className="due-icon">
        <Icon name="bell" size={18} />
      </span>
      <div className="due-text">
        <strong>Time to post{where ? ` on ${where}` : ""}</strong>
        <span>{due.title}</span>
        {count > 1 ? <small>+{count - 1} more due</small> : null}
      </div>
      <Link href={postUrl(due)} className="s-btn primary" onClick={dismiss}>
        Post now
      </Link>
      <button type="button" className="s-icon-btn" onClick={dismiss}>
        <Icon name="close" title="Dismiss" size={18} />
      </button>
    </div>
  );
}
