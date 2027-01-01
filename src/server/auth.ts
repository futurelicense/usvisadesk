import { createHash, randomBytes, scrypt, timingSafeEqual } from "node:crypto";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { cache } from "react";
import { promisify } from "node:util";
import { sql } from "./db";

const scryptAsync = promisify(scrypt) as (password: string, salt: Buffer, keylen: number, options: object) => Promise<Buffer>;

export const SESSION_COOKIE = "usd_session";
const SESSION_DAYS = 30;
const KEY_LENGTH = 64;
const SCRYPT = { N: 16384, r: 8, p: 1, maxmem: 64 * 1024 * 1024 };
export const MIN_PASSWORD_LENGTH = 10;

export interface User {
  id: string;
  email: string;
  name: string;
  isPlatformAdmin: boolean;
}

// Passwords ----------------------------------------------------------------

export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  const key = await scryptAsync(password, salt, KEY_LENGTH, SCRYPT);
  return `scrypt$${salt.toString("base64")}$${key.toString("base64")}`;
}

export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const [scheme, salt, key] = stored.split("$");
  if (scheme !== "scrypt" || !salt || !key) return false;
  const expected = Buffer.from(key, "base64");
  const actual = await scryptAsync(password, Buffer.from(salt, "base64"), expected.length, SCRYPT);
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

// Sessions -----------------------------------------------------------------

const hashToken = (token: string) => createHash("sha256").update(token).digest("hex");

export class SuspendedError extends Error {
  constructor() {
    super("This account is suspended. Contact support if you think this is a mistake.");
  }
}

/** Starts a session. Call only from a Server Action or Route Handler, where cookies can be set. */
export async function startSession(userId: string): Promise<void> {
  const [u] = await sql<{ suspended_at: Date | null }[]>`select suspended_at from users where id = ${userId}`;
  if (u?.suspended_at) throw new SuspendedError();
  const token = randomBytes(32).toString("base64url");
  const expires = new Date(Date.now() + SESSION_DAYS * 86_400_000);
  await sql`insert into sessions (token_hash, user_id, expires_at) values (${hashToken(token)}, ${userId}, ${expires})`;
  (await cookies()).set(SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production" && process.env.INSECURE_COOKIES !== "1",
    path: "/",
    expires,
  });
}

export async function endSession(): Promise<void> {
  const store = await cookies();
  const token = store.get(SESSION_COOKIE)?.value;
  if (token) await sql`delete from sessions where token_hash = ${hashToken(token)}`;
  store.delete(SESSION_COOKIE);
}

export function reservedAdminEmails(): Set<string> {
  return new Set((process.env.PLATFORM_ADMIN_EMAILS ?? "").split(",").map((e) => e.trim().toLowerCase()).filter(Boolean));
}

/** The signed-in user, or null. Cached per request. */
export const getCurrentUser = cache(async (): Promise<User | null> => {
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  if (!token) return null;
  const [row] = await sql<{ id: string; email: string; name: string; is_platform_admin: boolean }[]>`
    select u.id, u.email, u.name, u.is_platform_admin
      from sessions s join users u on u.id = s.user_id
     where s.token_hash = ${hashToken(token)} and s.expires_at > now() and u.suspended_at is null`;
  if (!row) return null;
  // For the admin dashboard; written at most once an hour per person.
  void sql`update users set last_seen_at = now() where id = ${row.id} and (last_seen_at is null or last_seen_at < now() - interval '1 hour')`.catch(() => null);
  return {
    id: row.id,
    email: row.email,
    name: row.name,
    isPlatformAdmin: row.is_platform_admin,
  };
});

/** For pages: sends visitors to sign in, then back to where they were going. */
export async function requireUser(next?: string): Promise<User> {
  const user = await getCurrentUser();
  if (!user) redirect(next ? `/login?next=${encodeURIComponent(next)}` : "/login");
  return user;
}

export async function requireAdmin(): Promise<User> {
  const user = await requireUser("/admin");
  if (!user.isPlatformAdmin) redirect("/updates");
  return user;
}

// Sign-in throttling ---------------------------------------------------------

const attempts = ((globalThis as typeof globalThis & { __usvisaLogin?: Map<string, number[]> }).__usvisaLogin ??= new Map<string, number[]>());
const WINDOW_MS = 15 * 60 * 1000;
const MAX_ATTEMPTS = 10;

/** Slows password guessing: at most 10 failed tries per email every 15 minutes. */
export function tooManyAttempts(email: string): boolean {
  const now = Date.now();
  const recent = (attempts.get(email) ?? []).filter((t) => now - t < WINDOW_MS);
  attempts.set(email, recent);
  return recent.length >= MAX_ATTEMPTS;
}

export function recordFailedAttempt(email: string): void {
  attempts.set(email, [...(attempts.get(email) ?? []), Date.now()]);
}

export function clearAttempts(email: string): void {
  attempts.delete(email);
}
