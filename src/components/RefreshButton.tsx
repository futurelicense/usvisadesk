"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";

export function RefreshButton() {
  const router = useRouter();
  const [fetching, setFetching] = useState(false);
  const [transitioning, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const pending = fetching || transitioning;

  async function onRefresh() {
    setError(null);
    setFetching(true);
    try {
      const res = await fetch("/api/refresh", { method: "POST" });
      // A gateway timeout returns an HTML page, not JSON.
      const data = await res.json().catch(() => null);
      if (!data) throw new Error(`Refresh failed (HTTP ${res.status})`);
      if (!res.ok || !data.ok) throw new Error(data.error || "Refresh failed");
      if (data.errors?.length) {
        setError(`Some feeds failed: ${data.errors.join("; ")}`);
      }
      startTransition(() => router.refresh());
    } catch (err) {
      setError(err instanceof Error ? err.message : "Refresh failed");
    } finally {
      setFetching(false);
    }
  }

  return (
    <div className="refresh-wrap">
      <button
        type="button"
        className="refresh-btn"
        onClick={onRefresh}
        disabled={pending}
      >
        <span className={pending ? "spin" : undefined} aria-hidden>
          ↻
        </span>
        {pending ? "Refreshing…" : "Refresh feeds"}
      </button>
      {error ? <p className="refresh-error">{error}</p> : null}
    </div>
  );
}
