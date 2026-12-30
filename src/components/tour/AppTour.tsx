"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Icon } from "@/components/shell/icons";

export const TOUR_KEY = "syntra-tour-v1";
export const TOUR_EVENT = "syntra:tour";

interface Step {
  /** A `data-tour` value; the first visible match is highlighted. Without one, the step is centered. */
  target?: string;
  title: string;
  text: string;
}

const STEPS: Step[] = [
  {
    title: "Welcome to your desk",
    text: "Here’s a 30-second look around. Everything new in the industries you follow lands here, checked against official sources and trusted news.",
  },
  { target: "lanes", title: "Your industries", text: "Each industry you follow is a lane. Tap one to switch, or + to follow another." },
  { target: "filters", title: "Official or reported", text: "Official notices come straight from the source. Reported is news coverage. Filter by topic, source or date when it gets busy." },
  {
    target: "card",
    title: "Open any update",
    text: "Tap a card to read the summary in place. On a phone, swipe right to save it and swipe left to start a post.",
  },
  { target: "make", title: "Make something of it", text: "Turn any update into a post, a branded graphic or an infographic. AI drafts from the source; you check it before sharing." },
  { target: "library", title: "Your Library", text: "Saved updates, drafts and everything you’ve shared live here." },
  { target: "me", title: "Your weekly rhythm", text: "Set a weekly sharing goal and watch the ring fill. Posting a few times a week is what grows trust." },
];

function visible(el: Element): boolean {
  const r = el.getBoundingClientRect();
  const s = getComputedStyle(el);
  return r.width > 0 && r.height > 0 && s.visibility !== "hidden" && s.display !== "none";
}

function findTarget(name?: string): HTMLElement | null {
  if (!name) return null;
  for (const el of document.querySelectorAll<HTMLElement>(`[data-tour~="${name}"]`)) if (visible(el)) return el;
  return null;
}

export function startTour() {
  window.dispatchEvent(new Event(TOUR_EVENT));
}

/** A short spotlight tour of the app. Starts once on first visit, or whenever startTour() is called. */
export function AppTour({ autoStart = true }: { autoStart?: boolean }) {
  const [step, setStep] = useState<number | null>(null);
  const [box, setBox] = useState<DOMRect | null>(null);
  const card = useRef<HTMLDivElement>(null);
  const [steps, setSteps] = useState<Step[]>(STEPS);

  const finish = useCallback(() => {
    setStep(null);
    try {
      window.localStorage.setItem(TOUR_KEY, "done");
    } catch {
      /* Private mode. */
    }
  }, []);

  useEffect(() => {
    const begin = () => {
      // Skip steps whose target isn't on this screen (for example, no cards yet).
      setSteps(STEPS.filter((s) => !s.target || findTarget(s.target)));
      setStep(0);
    };
    window.addEventListener(TOUR_EVENT, begin);
    let timer: ReturnType<typeof setTimeout> | undefined;
    const params = new URLSearchParams(window.location.search);
    let seen = "done";
    try {
      seen = window.localStorage.getItem(TOUR_KEY) ?? "";
    } catch {
      /* Private mode: don't nag. */
    }
    if (params.get("tour") === "1" || (autoStart && !seen)) timer = setTimeout(begin, 700);
    return () => {
      window.removeEventListener(TOUR_EVENT, begin);
      clearTimeout(timer);
    };
  }, [autoStart]);

  const current = step === null ? null : steps[step];

  // Follow the highlighted element as it scrolls or the window resizes.
  useLayoutEffect(() => {
    if (!current) return;
    const el = findTarget(current.target);
    if (el) {
      const r = el.getBoundingClientRect();
      if (r.top < 80 || r.bottom > window.innerHeight - 200) el.scrollIntoView({ block: "center", behavior: "instant" as ScrollBehavior });
    }
    let frame = 0;
    const measure = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => setBox(el ? el.getBoundingClientRect() : null));
    };
    measure();
    window.addEventListener("scroll", measure, { passive: true });
    window.addEventListener("resize", measure);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("scroll", measure);
      window.removeEventListener("resize", measure);
    };
  }, [current]);

  useEffect(() => {
    if (step === null) return;
    card.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") finish();
      else if (e.key === "ArrowRight") setStep((s) => (s === null ? s : Math.min(steps.length - 1, s + 1)));
      else if (e.key === "ArrowLeft") setStep((s) => (s === null ? s : Math.max(0, s - 1)));
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [step, finish, steps.length]);

  if (step === null || !current) return null;
  const last = step === steps.length - 1;
  const pad = 8;
  const hole = current.target && box ? { top: box.top - pad, left: box.left - pad, width: box.width + pad * 2, height: box.height + pad * 2 } : null;

  // Place the card below the target when there's room, otherwise above; centered without a target.
  let pos: React.CSSProperties = { top: "50%", left: "50%", transform: "translate(-50%, -50%)" };
  if (hole) {
    const width = Math.min(340, window.innerWidth - 24);
    const left = Math.max(12, Math.min(window.innerWidth - width - 12, hole.left + hole.width / 2 - width / 2));
    const below = hole.top + hole.height + 14;
    pos = below + 220 < window.innerHeight ? { top: below, left, width } : { bottom: window.innerHeight - hole.top + 14, left, width };
  }

  return createPortal(
    <div className="tour" role="presentation">
      <div className="tour-shade" onClick={finish} />
      {hole ? <div className="tour-hole" style={hole} aria-hidden /> : null}
      <div
        className={`tour-card${hole ? "" : " center"}`}
        style={pos}
        ref={card}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-labelledby="tour-title"
        aria-describedby="tour-text"
        key={step}
      >
        <div className="tour-progress" aria-hidden>
          {steps.map((_, i) => (
            <span key={i} className={i <= step ? "on" : undefined} />
          ))}
        </div>
        {!hole ? (
          <span className="tour-badge" aria-hidden>
            <Icon name="sparkle" />
          </span>
        ) : null}
        <h2 id="tour-title">{current.title}</h2>
        <p id="tour-text">{current.text}</p>
        <div className="tour-foot">
          <span className="s-mono">
            {step + 1} of {steps.length}
          </span>
          <div>
            {step === 0 ? (
              <button type="button" className="s-btn ghost" onClick={finish}>
                Skip
              </button>
            ) : (
              <button type="button" className="s-btn ghost" onClick={() => setStep(step - 1)}>
                Back
              </button>
            )}
            <button type="button" className="s-btn primary" onClick={() => (last ? finish() : setStep(step + 1))}>
              {last ? "Start exploring" : step === 0 ? "Show me" : "Next"}
            </button>
          </div>
        </div>
      </div>
    </div>,
    document.body,
  );
}
