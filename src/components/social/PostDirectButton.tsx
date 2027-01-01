"use client";

import { useEffect, useId, useState } from "react";
import { createPortal } from "react-dom";
import { Icon } from "@/components/shell/icons";
import { useIsClient } from "@/components/shell/useClient";
import { PostDirect } from "./PostDirect";

type Props = React.ComponentProps<typeof PostDirect> & { className?: string };

/** A "Post" button that opens direct posting in a sheet, for editors without a side panel. */
export function PostDirectButton({ className = "s-btn", ...props }: Props) {
  const [open, setOpen] = useState(false);
  const [available, setAvailable] = useState(false);
  const mounted = useIsClient();
  const titleId = useId();

  useEffect(() => {
    let live = true;
    fetch("/api/social/accounts", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((d: { platforms?: Record<string, boolean> } | null) => live && setAvailable(Boolean(d && Object.values(d.platforms ?? {}).some(Boolean))))
      .catch(() => null);
    return () => {
      live = false;
    };
  }, []);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open]);

  if (!available) return null;
  return (
    <>
      <button type="button" className={className} onClick={() => setOpen(true)}>
        <Icon name="external" size={16} /> Post
      </button>
      {mounted && open
        ? createPortal(
            <div className="s-sheet-layer" onClick={(e) => e.target === e.currentTarget && setOpen(false)}>
              <div className="s-sheet pd-sheet" role="dialog" aria-modal="true" aria-labelledby={titleId}>
                <div className="s-sheet-head">
                  <h2 id={titleId}>Post directly</h2>
                  <button type="button" className="s-icon-btn" onClick={() => setOpen(false)}>
                    <Icon name="close" title="Close" />
                  </button>
                </div>
                <PostDirect {...props} />
              </div>
            </div>,
            document.body,
          )
        : null}
    </>
  );
}
