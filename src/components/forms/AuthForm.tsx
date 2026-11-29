"use client";

import Link from "next/link";
import { useActionState } from "react";
import { signIn, signUp, type AuthState } from "@/app/actions/auth";

export function AuthForm({ mode, next }: { mode: "login" | "signup"; next?: string }) {
  const [state, action, pending] = useActionState<AuthState, FormData>(mode === "login" ? signIn : signUp, {});
  const query = next ? `?next=${encodeURIComponent(next)}` : "";

  return (
    <form action={action} className="auth-card" noValidate={false}>
      <h1>{mode === "login" ? "Sign in" : "Create your account"}</h1>
      <p className="auth-lede">
        {mode === "login"
          ? "Follow the updates for your industry and turn them into branded posts."
          : "Set up a workspace for your firm or brand in a minute."}
      </p>
      <input type="hidden" name="next" value={next ?? ""} />
      {mode === "signup" ? (
        <label className="field">
          <span>Your name</span>
          <input name="name" type="text" autoComplete="name" />
        </label>
      ) : null}
      <label className="field">
        <span>Email</span>
        <input name="email" type="email" autoComplete="email" required defaultValue={state.email} />
      </label>
      <label className="field">
        <span>Password</span>
        <input
          name="password"
          type="password"
          required
          minLength={mode === "signup" ? 10 : undefined}
          autoComplete={mode === "login" ? "current-password" : "new-password"}
        />
        {mode === "signup" ? <small>At least 10 characters.</small> : null}
      </label>
      {state.error ? (
        <p className="form-error" role="alert">
          {state.error}
        </p>
      ) : null}
      <button type="submit" className="button-primary" disabled={pending}>
        {pending ? "One moment…" : mode === "login" ? "Sign in" : "Create account"}
      </button>
      <p className="auth-switch">
        {mode === "login" ? (
          <>
            New here? <Link href={`/signup${query}`}>Create an account</Link>
          </>
        ) : (
          <>
            Already have an account? <Link href={`/login${query}`}>Sign in</Link>
          </>
        )}
      </p>
    </form>
  );
}
