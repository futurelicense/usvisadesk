"use server";

import { redirect } from "next/navigation";
import {
  clearAttempts,
  endSession,
  hashPassword,
  MIN_PASSWORD_LENGTH,
  recordFailedAttempt,
  reservedAdminEmails,
  startSession,
  SuspendedError,
  tooManyAttempts,
  verifyPassword,
} from "@/server/auth";
import { sql } from "@/server/db";

export interface AuthState {
  error?: string;
  email?: string;
}

/** Only local paths, so a crafted link can't send people to another site after sign-in. */
function safeNext(value: FormDataEntryValue | null): string {
  const next = String(value ?? "");
  return next.startsWith("/") && !next.startsWith("//") ? next : "/updates";
}

const readEmail = (form: FormData) => String(form.get("email") ?? "").trim().toLowerCase();

export async function signUp(_prev: AuthState, form: FormData): Promise<AuthState> {
  const email = readEmail(form);
  const name = String(form.get("name") ?? "").trim().slice(0, 120);
  const password = String(form.get("password") ?? "");
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return { error: "Enter a valid email address.", email };
  if (password.length < MIN_PASSWORD_LENGTH) {
    return { error: `Use a password of at least ${MIN_PASSWORD_LENGTH} characters.`, email };
  }

  if (reservedAdminEmails().has(email)) {
    return { error: "This address is reserved. Ask your platform administrator to create the account.", email };
  }

  const passwordHash = await hashPassword(password);
  const [user] = await sql<{ id: string }[]>`
    insert into users (email, name, password_hash) values (${email}, ${name}, ${passwordHash})
    on conflict (email) do nothing
    returning id`;
  if (!user) return { error: "An account with that email already exists. Sign in instead.", email };

  await startSession(user.id);
  redirect(`/onboarding?next=${encodeURIComponent(safeNext(form.get("next")))}`);
}

export async function signIn(_prev: AuthState, form: FormData): Promise<AuthState> {
  const email = readEmail(form);
  const password = String(form.get("password") ?? "");
  if (tooManyAttempts(email)) return { error: "Too many attempts. Try again in 15 minutes.", email };

  const [user] = await sql<{ id: string; password_hash: string }[]>`
    select id, password_hash from users where email = ${email}`;
  // Hash even when there's no account, so response times don't reveal which emails exist.
  const valid = user
    ? await verifyPassword(password, user.password_hash)
    : (await hashPassword(password), false);
  if (!user || !valid) {
    recordFailedAttempt(email);
    return { error: "That email and password don't match.", email };
  }

  clearAttempts(email);
  try {
    await startSession(user.id);
  } catch (err) {
    if (err instanceof SuspendedError) return { error: err.message, email };
    throw err;
  }
  redirect(safeNext(form.get("next")));
}

export async function signOut(): Promise<void> {
  await endSession();
  redirect("/login");
}
