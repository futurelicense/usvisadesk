"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";

export function RefreshButton() {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);

  async function onRefresh() {
    setError(null);
    try {
      const res = await fetch("/api/refresh", { method: "POST" });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        throw new Error(data.error || "Refresh failed");
      }
      startTransition(() => router.refresh());
    } catch (err) {
      setError(err instanceof Error ? err.message : "Refresh failed");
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
