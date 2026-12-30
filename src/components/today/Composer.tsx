"use client";

import Link from "next/link";
import { useCallback, useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Icon } from "@/components/shell/icons";
import type { IndustrySettings } from "@/lib/industry";
import { contentFingerprint } from "@/lib/studio/design";
import { createDraft, shareText } from "@/lib/studio/draft";
import type { Brand, Design } from "@/lib/studio/types";
import type { UpdateItem } from "@/lib/types";
import { useIsClient } from "@/components/shell/useClient";
import { celebrateResponse } from "@/components/shell/celebrate";

const TONES = [
  { id: "plain", label: "Plain" },
  { id: "friendly", label: "Friendly" },
  { id: "sharp", label: "Sharp" },
] as const;
type Tone = (typeof TONES)[number]["id"];

const SAVE_DELAY_MS = 800;
const backupKey = (itemId: string) => `syntra-post-${itemId}`;

type SaveState = "idle" | "saving" | "saved" | "error";

interface Props {
  item: UpdateItem & { draftId: string | null };
  brand: Brand;
  industry: IndustrySettings;
  lane?: string;
  aiEnabled: boolean;
  onClose: (draftId: string | null) => void;
}

async function readJson<T>(res: Response): Promise<T | null> {
  try {
    return (await res.json()) as T;
  } catch {
    return null;
  }
}

/** Write a social post about one update: headline, caption, tone, hashtags, then share it. */
export function Composer({ item, brand, industry, lane, aiEnabled, onClose }: Props) {
  const [design, setDesign] = useState<Design | null>(null);
  const [draftId, setDraftId] = useState<string | null>(item.draftId);
  const [verifiedHash, setVerifiedHash] = useState<string | null>(null);
  const [save, setSave] = useState<SaveState>("idle");
  const [error, setError] = useState<string | null>(null);
  const [tone, setTone] = useState<Tone>("plain");
  const [rewriting, setRewriting] = useState(false);
  const [sharing, setSharing] = useState(false);
  const [copied, setCopied] = useState(false);
  const mounted = useIsClient();
  const panel = useRef<HTMLDivElement>(null);
  const designRef = useRef<Design | null>(null);
  const draftRef = useRef<string | null>(item.draftId);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const inflight = useRef<Promise<boolean> | null>(null);
  const dirty = useRef(false);
  const returnFocus = useRef<HTMLElement | null>(null);
  const titleId = useId();
  // On phones the sheet can be pulled down by its header to close.
  const [drag, setDrag] = useState(0);
  const dragStart = useRef<number | null>(null);

  useEffect(() => {
    returnFocus.current = document.activeElement as HTMLElement | null;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = "";
      returnFocus.current?.focus?.();
    };
  }, []);

  // Load the saved draft, or start one from the update (not saved until something changes).
  useEffect(() => {
    let alive = true;
    (async () => {
      let start: Design | null = null;
      if (item.draftId) {
        const res = await fetch(`/api/drafts/${item.draftId}`);
        const data = await readJson<{ draft?: { design: Design; verifiedHash: string | null } }>(res);
        if (res.ok && data?.draft) {
          start = data.draft.design;
          setVerifiedHash(data.draft.verifiedHash);
          setSave("saved");
        }
      }
      if (!start) {
        const fresh = createDraft(item, brand, industry);
        start = { ...fresh, caption: [fresh.headline, fresh.body].filter(Boolean).join("\n\n") };
        // A copy kept after a failed save comes back.
        try {
          const kept = localStorage.getItem(backupKey(item.id));
          if (kept) start = { ...start, ...(JSON.parse(kept) as Partial<Design>) };
        } catch {
          /* Private mode: nothing kept. */
        }
      }
      if (alive) {
        designRef.current = start;
        setDesign(start);
      }
    })();
    return () => {
      alive = false;
    };
  }, [item, brand, industry]);

  const saveNow = useCallback(async (): Promise<boolean> => {
    if (timer.current) {
      clearTimeout(timer.current);
      timer.current = null;
    }
    if (inflight.current) await inflight.current;
    const current = designRef.current;
    if (!current || !dirty.current) return true;
    dirty.current = false;
    setSave("saving");
    const run = (async () => {
      try {
        const id = draftRef.current;
        const res = await fetch(id ? `/api/drafts/${id}` : "/api/drafts", {
          method: id ? "PATCH" : "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ design: current }),
        });
        const data = await readJson<{ draft?: { id: string }; error?: string }>(res);
        if (!res.ok || !data?.draft) throw new Error(data?.error ?? `Couldn't save (HTTP ${res.status}).`);
        draftRef.current = data.draft.id;
        setDraftId(data.draft.id);
        try {
          localStorage.removeItem(backupKey(item.id));
        } catch {
          /* ignore */
        }
        if (!dirty.current) setSave("saved");
        setError(null);
        return true;
      } catch (err) {
        dirty.current = true;
        setSave("error");
        setError(err instanceof Error ? err.message : "Couldn't save.");
        try {
          localStorage.setItem(
            backupKey(item.id),
            JSON.stringify({ headline: current.headline, caption: current.caption, hashtags: current.hashtags }),
          );
        } catch {
          /* ignore */
        }
        return false;
      }
    })();
    inflight.current = run;
    try {
      return await run;
    } finally {
      inflight.current = null;
    }
  }, [item.id]);

  const update = useCallback(
    (patch: Partial<Design>) => {
      setDesign((d) => {
        if (!d) return d;
        const next = { ...d, ...patch };
        designRef.current = next;
        return next;
      });
      dirty.current = true;
      setSave("idle");
      if (timer.current) clearTimeout(timer.current);
      timer.current = setTimeout(() => void saveNow(), SAVE_DELAY_MS);
    },
    [saveNow],
  );

  const close = useCallback(async () => {
    await saveNow();
    onClose(draftRef.current);
  }, [onClose, saveNow]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        if (sharing) setSharing(false);
        else void close();
      }
      if (e.key === "Tab" && panel.current) {
        const nodes = panel.current.querySelectorAll<HTMLElement>("a[href], button:not(:disabled), input, textarea, select, [tabindex='0']");
        if (!nodes.length) return;
        const first = nodes[0];
        const last = nodes[nodes.length - 1];
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [close, sharing]);

  useEffect(() => {
    const onHide = () => {
      if (dirty.current) void saveNow();
    };
    window.addEventListener("pagehide", onHide);
    return () => window.removeEventListener("pagehide", onHide);
  }, [saveNow]);

  async function rewrite(nextTone: Tone) {
    setTone(nextTone);
    if (!aiEnabled) return;
    setRewriting(true);
    setError(null);
    try {
      const res = await fetch("/api/studio/draft", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ itemId: item.id, niche: lane, tone: nextTone }),
      });
      const data = await readJson<{ draft?: { headline: string; caption: string; sufficient: boolean }; error?: string }>(res);
      if (!res.ok || !data?.draft) throw new Error(data?.error ?? "The AI draft didn't work this time.");
      if (!data.draft.sufficient) throw new Error("The source doesn't say enough for an AI draft. Write this one by hand.");
      update({ headline: data.draft.headline, caption: data.draft.caption });
    } catch (err) {
      setError(err instanceof Error ? err.message : "The AI draft didn't work this time.");
    } finally {
      setRewriting(false);
    }
  }

  const fingerprint = design ? contentFingerprint(design) : "";
  const verified = Boolean(verifiedHash) && verifiedHash === fingerprint;
  const mustVerify = industry.requireVerification;
  const text = design ? shareText(design, item) : "";

  async function setChecked(checked: boolean) {
    if (!(await saveNow()) || !draftRef.current || !designRef.current) return;
    const res = await fetch(`/api/drafts/${draftRef.current}/verify`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ verified: checked, fingerprint: contentFingerprint(designRef.current) }),
    });
    const data = await readJson<{ verifiedHash?: string | null; error?: string }>(res);
    if (!res.ok) setError(data?.error ?? "Couldn't record the check.");
    else setVerifiedHash(data?.verifiedHash ?? null);
  }

  async function publish(): Promise<boolean> {
    dirty.current = dirty.current || !draftRef.current;
    if (!(await saveNow()) || !draftRef.current) {
      setError("Could not publish right now. Your draft is safe on this device. Try again when you’re back online.");
      return false;
    }
    void celebrateResponse(await fetch(`/api/drafts/${draftRef.current}/publish`, { method: "POST" }).catch(() => null));
    return true;
  }

  async function share(target: "native" | "copy" | "whatsapp" | "x" | "linkedin" | "facebook") {
    // Open the window first, inside the click, so pop-up blockers allow it.
    const win = target === "native" || target === "copy" ? null : window.open("", "_blank");
    if (!(await publish())) {
      win?.close();
      return;
    }
    const encoded = encodeURIComponent(text);
    const urls = {
      whatsapp: `https://wa.me/?text=${encoded}`,
      x: `https://twitter.com/intent/tweet?text=${encodeURIComponent(text.slice(0, 270))}`,
      linkedin: `https://www.linkedin.com/feed/?shareActive=true&text=${encoded}`,
      facebook: `https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(item.url)}`,
    };
    if (target === "native") {
      try {
        await navigator.share({ text });
      } catch {
        /* Cancelled. */
      }
    } else if (target === "copy") {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } else if (win) {
      win.opener = null;
      win.location.href = urls[target];
    }
  }

  const canShareNatively = typeof navigator !== "undefined" && "share" in navigator;
  const stateLabel =
    save === "saving" ? "Saving…" : save === "saved" ? "Draft saved" : save === "error" ? "Not saved, kept on this device" : draftId ? "Draft saved" : "Not saved yet";

  if (!mounted) return null;
  return createPortal(
    <div className="c-layer" onMouseDown={(e) => e.target === e.currentTarget && void close()}>
      <div className="c-panel" ref={panel} role="dialog" aria-modal="true" aria-labelledby={titleId} style={drag ? { transform: `translateY(${drag}px)`, transition: "none" } : undefined}>
        <header
          className="c-head"
          onTouchStart={(e) => (dragStart.current = e.touches[0].clientY)}
          onTouchMove={(e) => {
            if (dragStart.current === null) return;
            const dy = e.touches[0].clientY - dragStart.current;
            setDrag(dy > 0 ? dy : 0);
          }}
          onTouchEnd={() => {
            dragStart.current = null;
            if (drag > 90) void close();
            setDrag(0);
          }}
        >
          <span className="c-grab" aria-hidden />
          <h2 id={titleId}>
            <Icon name="post" /> New post
          </h2>
          <button type="button" className="s-icon-btn" onClick={() => void close()} autoFocus>
            <Icon name="close" title="Close" />
          </button>
        </header>

        <div className="c-body">
          <div className="c-source">
            <div className="c-source-meta">
              <span className={`s-tag ${item.sourceTier === "official" ? "official" : "reported"}`}>
                {item.sourceTier === "official" ? "Official" : "Reported"}
              </span>
              <span className="s-mono">{item.sourceName.split(" · ")[0]}</span>
              <Icon name="lock" size={16} title="The source can't be edited" className="c-lock" />
            </div>
            <p>{item.title}</p>
            <a href={item.url} target="_blank" rel="noopener noreferrer" className="c-source-link">
              Open source <Icon name="external" size={14} />
            </a>
          </div>

          {design ? (
            <>
              <label className="visually-hidden" htmlFor={`${titleId}-h`}>
                Headline
              </label>
              <input
                id={`${titleId}-h`}
                className="c-headline"
                value={design.headline}
                onChange={(e) => update({ headline: e.target.value })}
                placeholder="Headline"
              />
              <label className="visually-hidden" htmlFor={`${titleId}-c`}>
                Caption
              </label>
              <textarea
                id={`${titleId}-c`}
                className="c-caption"
                value={design.caption ?? ""}
                onChange={(e) => update({ caption: e.target.value })}
                placeholder="What should people know?"
                rows={8}
              />
              <div className="c-status s-mono">
                <span aria-live="polite">{stateLabel}</span>
                <span>{(design.caption ?? "").length} chars</span>
              </div>

              {aiEnabled ? (
                <fieldset className="c-box c-tone" disabled={rewriting}>
                  <legend>
                    Tone <span className="s-mono">{rewriting ? "Rewriting…" : TONES.find((t) => t.id === tone)!.label}</span>
                  </legend>
                  <input
                    type="range"
                    min={0}
                    max={2}
                    step={1}
                    value={TONES.findIndex((t) => t.id === tone)}
                    aria-valuetext={TONES.find((t) => t.id === tone)!.label}
                    aria-label="Tone"
                    onChange={(e) => setTone(TONES[Number(e.target.value)].id)}
                    onPointerUp={(e) => void rewrite(TONES[Number((e.target as HTMLInputElement).value)].id)}
                    onKeyUp={(e) => ["ArrowLeft", "ArrowRight", "Home", "End"].includes(e.key) && void rewrite(tone)}
                  />
                  <div className="c-tone-labels s-mono">
                    {TONES.map((t) => (
                      <span key={t.id}>{t.label}</span>
                    ))}
                  </div>
                  <button type="button" className="s-btn ghost c-rewrite" onClick={() => void rewrite(tone)}>
                    <Icon name="sparkle" size={16} /> Draft with AI in this tone
                  </button>
                </fieldset>
              ) : null}

              <details className="c-box c-more">
                <summary>
                  <span>More</span>
                  <span className="s-mono">Hashtags, graphic, check</span>
                </summary>
                <label className="s-field">
                  <span>Hashtags</span>
                  <input value={design.hashtags ?? ""} onChange={(e) => update({ hashtags: e.target.value })} placeholder="visa, immigration, eb2" />
                  <small>Added after the caption when you share.</small>
                </label>
                <p className="c-more-row">
                  Want an image with this post?{" "}
                  <Link
                    href={draftId ? `/studio?draft=${draftId}` : `/studio?update=${item.id}${lane ? `&lane=${lane}` : ""}`}
                    onClick={() => void saveNow()}
                  >
                    Design a graphic
                  </Link>{" "}
                  or{" "}
                  <Link href={`/infographic?update=${item.id}${lane ? `&lane=${lane}` : ""}`}>make an infographic</Link>.
                </p>
              </details>

              {mustVerify ? (
                <label className={`c-check${verified ? " on" : ""}`}>
                  <input type="checkbox" checked={verified} onChange={(e) => void setChecked(e.target.checked)} />
                  <span>I checked the headline and caption against the source.</span>
                </label>
              ) : null}

              {error ? (
                <div className="c-error" role="alert">
                  <Icon name="cloud-off" />
                  <div>
                    <strong>{save === "error" ? "Could not save right now. Your draft is safe." : "Something went wrong."}</strong>
                    <p>{error}</p>
                  </div>
                  {save === "error" ? (
                    <button type="button" className="s-btn" onClick={() => void saveNow()}>
                      Retry
                    </button>
                  ) : null}
                </div>
              ) : null}
            </>
          ) : (
            <p className="c-loading">Loading…</p>
          )}
        </div>

        <footer className="c-foot">
          <button type="button" className="s-btn" onClick={() => void close()}>
            Save draft
          </button>
          <div className="c-publish">
            <button
              type="button"
              className="s-btn primary"
              disabled={!design || (mustVerify && !verified)}
              aria-expanded={sharing}
              onClick={() => setSharing((s) => !s)}
              title={mustVerify && !verified ? "Check the post against the source first" : undefined}
            >
              <Icon name="share" size={16} /> Publish
            </button>
            {sharing ? (
              <div className="c-share" role="menu">
                <p className="s-eyebrow">Share to</p>
                {canShareNatively ? (
                  <button type="button" role="menuitem" onClick={() => void share("native")}>
                    <Icon name="share" size={18} /> Share…
                  </button>
                ) : null}
                <button type="button" role="menuitem" onClick={() => void share("whatsapp")}>
                  <Icon name="whatsapp" size={18} /> WhatsApp
                </button>
                <button type="button" role="menuitem" onClick={() => void share("linkedin")}>
                  <span className="c-share-mark">in</span> LinkedIn
                </button>
                <button type="button" role="menuitem" onClick={() => void share("x")}>
                  <span className="c-share-mark">X</span> X (Twitter)
                </button>
                <button type="button" role="menuitem" onClick={() => void share("facebook")}>
                  <span className="c-share-mark">f</span> Facebook
                </button>
                <button type="button" role="menuitem" onClick={() => void share("copy")}>
                  <Icon name={copied ? "check" : "copy"} size={18} /> {copied ? "Copied" : "Copy text"}
                </button>
              </div>
            ) : null}
          </div>
        </footer>
      </div>
    </div>,
    document.body,
  );
}
