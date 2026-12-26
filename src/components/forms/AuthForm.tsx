"use client";

import { browserSupportsWebAuthn, startAuthentication } from "@simplewebauthn/browser";
import Link from "next/link";
import { useActionState, useState } from "react";
import { signIn, signUp, type AuthState } from "@/app/actions/auth";
import { Icon } from "@/components/shell/icons";
import { useClientValue } from "@/components/shell/useClient";

interface Props {
  mode: "login" | "signup";
  next?: string;
  googleEnabled: boolean;
  /** An error passed back in the address, e.g. from Google sign-in. */
  error?: string;
}

export function AuthForm({ mode, next, googleEnabled, error }: Props) {
  const [state, action, pending] = useActionState<AuthState, FormData>(mode === "login" ? signIn : signUp, {});
  const [show, setShow] = useState(false);
  const passkeys = useClientValue(browserSupportsWebAuthn, false);
  const [passkeyError, setPasskeyError] = useState<string | null>(null);
  const [passkeyBusy, setPasskeyBusy] = useState(false);
  const query = next ? `?next=${encodeURIComponent(next)}` : "";
  const login = mode === "login";

  async function passkey() {
    setPasskeyError(null);
    setPasskeyBusy(true);
    try {
      const options = await (await fetch("/api/passkeys/login/options", { method: "POST" })).json();
      const response = await startAuthentication({ optionsJSON: options });
      const res = await fetch("/api/passkeys/login/verify", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ response, next }),
      });
      const data = (await res.json().catch(() => null)) as { next?: string; error?: string } | null;
      if (!res.ok) throw new Error(data?.error ?? "That passkey wasn't recognized.");
      window.location.assign(data?.next ?? "/updates");
    } catch (err) {
      const name = (err as Error)?.name;
      setPasskeyError(name === "NotAllowedError" ? "Passkey sign-in was cancelled." : (err as Error)?.message || "Passkey sign-in didn't work.");
      setPasskeyBusy(false);
    }
  }

  const message = state.error ?? error;

  return (
    <div className="a-card">
      <div className="a-tabs" role="tablist" aria-label="Account">
        <Link href={`/login${query}`} role="tab" aria-selected={login} className={login ? "active" : undefined}>
          Sign in
        </Link>
        <Link href={`/signup${query}`} role="tab" aria-selected={!login} className={!login ? "active" : undefined}>
          Create account
        </Link>
      </div>

      <h1>{login ? "Welcome back." : "Start your desk."}</h1>
      <p className="a-lede">
        {login ? "Pick up your lanes, drafts and infographics where you left them." : "14 days free with every feature unlocked. No card needed."}
      </p>

      <form action={action} className="a-form">
        <input type="hidden" name="next" value={next ?? ""} />
        {!login ? (
          <label className="s-field">
            <span>Your name</span>
            <input name="name" type="text" autoComplete="name" placeholder="Ada Okafor" />
          </label>
        ) : null}
        <label className="s-field">
          <span>Email</span>
          <input
            name="email"
            type="email"
            autoComplete={login ? "username webauthn" : "email"}
            required
            defaultValue={state.email}
            placeholder="you@studio.com"
          />
        </label>
        <label className="s-field">
          <span>Password</span>
          <span className="a-password">
            <input
              name="password"
              type={show ? "text" : "password"}
              required
              minLength={login ? undefined : 10}
              autoComplete={login ? "current-password" : "new-password"}
              placeholder={login ? "Enter your password" : "At least 10 characters"}
            />
            <button type="button" onClick={() => setShow((s) => !s)} aria-pressed={show} title={show ? "Hide password" : "Show password"}>
              <Icon name={show ? "eye-off" : "eye"} size={18} />
              <span className="visually-hidden">{show ? "Hide password" : "Show password"}</span>
            </button>
          </span>
        </label>
        {message ? (
          <p className="s-error" role="alert">
            {message}
          </p>
        ) : null}
        <button type="submit" className="s-btn primary lg block" disabled={pending}>
          {pending ? "One moment…" : login ? "Sign in" : "Create account"}
        </button>
      </form>

      {(passkeys && login) || googleEnabled ? (
        <>
          <div className="a-or s-mono">
            <span>or</span>
          </div>
          <div className="a-alt">
            {passkeys && login ? (
              <button type="button" className="s-btn block" onClick={() => void passkey()} disabled={passkeyBusy}>
                <Icon name="passkey" size={18} /> {passkeyBusy ? "Waiting for your passkey…" : "Continue with Passkey"}
              </button>
            ) : null}
            {googleEnabled ? (
              <a className="s-btn block" href={`/api/auth/google${query}`}>
                <Icon name="google" size={18} /> Continue with Google
              </a>
            ) : null}
            {passkeyError ? (
              <p className="s-error" role="alert">
                {passkeyError}
              </p>
            ) : null}
          </div>
        </>
      ) : null}
      {!login ? <p className="a-hint">After signing up you can add a passkey in Settings, for sign-in without a password.</p> : null}
    </div>
  );
}
