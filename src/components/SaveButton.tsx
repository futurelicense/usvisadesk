"use client";

import { useOptimistic, useTransition } from "react";
import { toggleBookmark } from "@/app/actions/workspace";

/** Save toggle that responds instantly and confirms with the server in the background. */
export function SaveButton({ updateId, saved, title }: { updateId: string; saved: boolean; title: string }) {
  const [optimistic, setOptimistic] = useOptimistic(saved);
  const [, startTransition] = useTransition();

  function toggle() {
    const next = !optimistic;
    startTransition(async () => {
      setOptimistic(next);
      const form = new FormData();
      form.set("updateId", updateId);
      form.set("save", next ? "1" : "0");
      await toggleBookmark(form);
    });
  }

  return (
    <button
      type="button"
      className={`uc-save${optimistic ? " on" : ""}`}
      aria-pressed={optimistic}
      aria-label={optimistic ? `Remove from saved: ${title}` : `Save: ${title}`}
      onClick={toggle}
    >
      <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden>
        <path
          d="M6 3h12a1 1 0 0 1 1 1v17l-7-4-7 4V4a1 1 0 0 1 1-1z"
          fill={optimistic ? "currentColor" : "none"}
          stroke="currentColor"
          strokeWidth="2"
          strokeLinejoin="round"
        />
      </svg>
      {optimistic ? "Saved" : "Save"}
    </button>
  );
}
