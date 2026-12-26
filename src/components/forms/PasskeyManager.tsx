"use client";

import { browserSupportsWebAuthn, startRegistration } from "@simplewebauthn/browser";
import { useState } from "react";
import { Icon } from "@/components/shell/icons";
import { useClientValue } from "@/components/shell/useClient";

interface Passkey {
  id: string;
  name: string;
  createdAt: string;
  lastUsedAt: string | null;
}

const date = (iso: string) => new Date(iso).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });

/** Add, list and remove passkeys for signing in without a password. */
export function PasskeyManager({ initial }: { initial: Passkey[] }) {
  const [keys, setKeys] = useState(initial);
  const supported = useClientValue(browserSupportsWebAuthn, true);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ kind: "ok" | "error"; text: string } | null>(null);

  async function add() {
    setBusy(true);
    setMessage(null);
    try {
      const optionsRes = await fetch("/api/passkeys/register/options", { method: "POST" });
      if (!optionsRes.ok) throw new Error("Couldn't start adding a passkey.");
      const response = await startRegistration({ optionsJSON: await optionsRes.json() });
      const name = navigator.platform ? `Passkey on ${navigator.platform}` : "Passkey";
      const res = await fetch("/api/passkeys/register/verify", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ response, name }),
      });
      const data = (await res.json().catch(() => null)) as { passkey?: Passkey; error?: string } | null;
      if (!res.ok || !data?.passkey) throw new Error(data?.error ?? "That passkey couldn't be saved.");
      setKeys((k) => [data.passkey!, ...k]);
      setMessage({ kind: "ok", text: "Passkey added. Next time, choose “Continue with Passkey” on the sign-in page." });
    } catch (err) {
      const e = err as Error;
      setMessage({
        kind: "error",
        text: e?.name === "NotAllowedError" ? "Adding the passkey was cancelled." : e?.name === "InvalidStateError" ? "This device already has a passkey for your account." : e?.message || "That didn't work.",
      });
    } finally {
      setBusy(false);
    }
  }

  async function remove(id: string) {
    if (!window.confirm("Remove this passkey? You won't be able to sign in with it any more.")) return;
    const res = await fetch(`/api/passkeys/${id}`, { method: "DELETE" });
    if (res.ok) setKeys((k) => k.filter((x) => x.id !== id));
    else setMessage({ kind: "error", text: "Couldn't remove that passkey." });
  }

  return (
    <section className="panel" id="passkeys" aria-labelledby="passkeys-title">
      <h2 id="passkeys-title">Passkeys</h2>
      <p className="muted">Sign in with your fingerprint, face or device PIN instead of a password.</p>
      {keys.length ? (
        <ul className="passkey-list">
          {keys.map((k) => (
            <li key={k.id}>
              <Icon name="passkey" size={20} />
              <span>
                <strong>{k.name}</strong>
                <small className="muted">
                  Added {date(k.createdAt)}
                  {k.lastUsedAt ? ` · last used ${date(k.lastUsedAt)}` : ""}
                </small>
              </span>
              <button type="button" className="s-btn ghost danger" onClick={() => void remove(k.id)}>
                Remove
              </button>
            </li>
          ))}
        </ul>
      ) : null}
      {message ? (
        <p className={message.kind === "ok" ? "s-success" : "s-error"} role={message.kind === "ok" ? "status" : "alert"}>
          {message.text}
        </p>
      ) : null}
      {supported ? (
        <button type="button" className="s-btn" onClick={() => void add()} disabled={busy}>
          <Icon name="plus" size={16} /> {busy ? "Waiting for your device…" : "Add a passkey"}
        </button>
      ) : (
        <p className="muted small">This browser doesn&apos;t support passkeys.</p>
      )}
    </section>
  );
}
