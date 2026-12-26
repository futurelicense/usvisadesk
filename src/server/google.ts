import { createHash, randomBytes } from "node:crypto";
import { sql } from "./db";

/** Google sign-in (OpenID Connect, authorization code with PKCE). Off until both keys are set. */

export const OAUTH_COOKIE = "usd_oauth";

export function googleEnabled(): boolean {
  return Boolean(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET);
}

export interface OAuthState {
  state: string;
  verifier: string;
  next: string;
}

export function newOAuthState(next: string): OAuthState {
  return { state: randomBytes(24).toString("base64url"), verifier: randomBytes(48).toString("base64url"), next };
}

export function authorizeUrl(origin: string, s: OAuthState): string {
  const params = new URLSearchParams({
    client_id: process.env.GOOGLE_CLIENT_ID!,
    redirect_uri: `${origin}/api/auth/google/callback`,
    response_type: "code",
    scope: "openid email profile",
    state: s.state,
    code_challenge: createHash("sha256").update(s.verifier).digest("base64url"),
    code_challenge_method: "S256",
    prompt: "select_account",
  });
  return `https://accounts.google.com/o/oauth2/v2/auth?${params}`;
}

export interface GoogleProfile {
  sub: string;
  email: string;
  name: string;
}

/**
 * Exchanges the code for an ID token. The token comes straight from Google's token endpoint
 * over TLS, so its claims are checked but its signature needn't be (OpenID Connect 3.1.3.7).
 */
export async function exchangeCode(origin: string, code: string, verifier: string): Promise<GoogleProfile> {
  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      code,
      client_id: process.env.GOOGLE_CLIENT_ID!,
      client_secret: process.env.GOOGLE_CLIENT_SECRET!,
      redirect_uri: `${origin}/api/auth/google/callback`,
      grant_type: "authorization_code",
      code_verifier: verifier,
    }),
    signal: AbortSignal.timeout(15_000),
  });
  const data = (await res.json().catch(() => null)) as { id_token?: string } | null;
  if (!res.ok || !data?.id_token) throw new Error("Google didn't confirm the sign-in.");
  return profileFromIdToken(data.id_token, process.env.GOOGLE_CLIENT_ID!);
}

export function profileFromIdToken(idToken: string, clientId: string, now = Date.now()): GoogleProfile {
  const payload = JSON.parse(Buffer.from(idToken.split(".")[1] ?? "", "base64url").toString("utf8")) as Record<string, unknown>;
  const issuer = payload.iss === "https://accounts.google.com" || payload.iss === "accounts.google.com";
  const audience = payload.aud === clientId;
  const fresh = typeof payload.exp === "number" && payload.exp * 1000 > now;
  if (!issuer || !audience || !fresh) throw new Error("That Google sign-in isn't valid.");
  if (payload.email_verified !== true || typeof payload.email !== "string" || typeof payload.sub !== "string") {
    throw new Error("Your Google account's email address isn't verified.");
  }
  return { sub: payload.sub, email: payload.email.toLowerCase(), name: typeof payload.name === "string" ? payload.name.slice(0, 120) : "" };
}

/**
 * Finds or creates the account for a Google profile. An account that was registered with a
 * password never proved it owned the address, so when its real owner arrives through Google
 * the password is switched off and its other sessions end: whoever made it can't stay in.
 */
export async function userForGoogle(profile: GoogleProfile): Promise<string> {
  return sql.begin(async (tx) => {
    const [linked] = await tx<{ id: string }[]>`select id from users where google_sub = ${profile.sub}`;
    if (linked) return linked.id;
    const [existing] = await tx<{ id: string; email_verified: boolean }[]>`
      select id, email_verified from users where email = ${profile.email} for update`;
    if (existing) {
      if (!existing.email_verified) {
        await tx`update users set password_hash = '' where id = ${existing.id}`;
        await tx`delete from sessions where user_id = ${existing.id}`;
      }
      await tx`update users set google_sub = ${profile.sub}, email_verified = true where id = ${existing.id}`;
      return existing.id;
    }
    const [created] = await tx<{ id: string }[]>`
      insert into users (email, name, password_hash, email_verified, google_sub)
      values (${profile.email}, ${profile.name}, '', true, ${profile.sub})
      returning id`;
    return created.id;
  });
}
