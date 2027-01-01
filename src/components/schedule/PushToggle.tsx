"use client";

import { useEffect, useState } from "react";
import { Icon } from "@/components/shell/icons";
import { disablePush, enablePush, pushState, sendTestPush, type PushState } from "./push-client";

const NOTE: Record<PushState, string> = {
  unsupported: "This browser can't show reminders. Use “Add to calendar” on a plan instead.",
  "ios-install": "On iPhone, add Syntra to your Home Screen (Share → Add to Home Screen), open it from there, then turn reminders on.",
  off: "Phone reminders aren't switched on for this site yet. You'll still see due posts in the app, and can add any plan to your calendar.",
  blocked: "Notifications are blocked for this site. Allow them in your browser's site settings, then come back.",
  ready: "Get a notification on this device when a planned post is due.",
  on: "Reminders are on for this device.",
};

/** Turns push reminders on or off for this device. */
export function PushToggle({ compact = false }: { compact?: boolean }) {
  const [state, setState] = useState<PushState | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    pushState()
      .then((s) => live && setState(s))
      .catch(() => live && setState("unsupported"));
    return () => {
      live = false;
    };
  }, []);

  if (!state) return <div className={`push-toggle${compact ? " compact" : ""} loading`} aria-hidden="true" />;

  async function toggle() {
    setBusy(true);
    setMessage(null);
    try {
      if (state === "on") {
        await disablePush();
        setState("ready");
      } else {
        await enablePush();
        setState("on");
        setMessage("Done. You'll get a nudge when a post is due.");
      }
    } catch (err) {
      setMessage((err as Error).message);
      setState(await pushState().catch(() => "unsupported" as const));
    } finally {
      setBusy(false);
    }
  }

  async function test() {
    setBusy(true);
    try {
      setMessage(await sendTestPush());
    } catch (err) {
      setMessage((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const canToggle = state === "ready" || state === "on";
  return (
    <div className={`push-toggle${compact ? " compact" : ""}`}>
      <span className={`push-icon${state === "on" ? " on" : ""}`}>
        <Icon name="bell" size={18} />
      </span>
      <div className="push-text">
        <strong>{state === "on" ? "Phone reminders on" : "Phone reminders"}</strong>
        <span>{message ?? NOTE[state]}</span>
      </div>
      {canToggle ? (
        <div className="push-actions">
          {state === "on" && !compact ? (
            <button type="button" className="s-btn" disabled={busy} onClick={() => void test()}>
              Send a test
            </button>
          ) : null}
          <button type="button" className={`s-btn${state === "on" ? "" : " primary"}`} disabled={busy} onClick={() => void toggle()}>
            {state === "on" ? "Turn off" : "Turn on"}
          </button>
        </div>
      ) : null}
    </div>
  );
}
