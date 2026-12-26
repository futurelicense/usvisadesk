import {
  generateAuthenticationOptions,
  generateRegistrationOptions,
  verifyAuthenticationResponse,
  verifyRegistrationResponse,
} from "@simplewebauthn/server";
import type { AuthenticationResponseJSON, RegistrationResponseJSON } from "@simplewebauthn/server";
import { cookies } from "next/headers";
import { sql } from "./db";
import type { User } from "./auth";

/** Passkeys (WebAuthn). Each ceremony's challenge is stored once and used once. */

const CHALLENGE_COOKIE = "usd_webauthn";
const CHALLENGE_MINUTES = 5;
const RP_NAME = "Syntra";

export interface PasskeySummary {
  id: string;
  name: string;
  createdAt: string;
  lastUsedAt: string | null;
}

function rp(origin: string) {
  return { origin, rpID: new URL(origin).hostname };
}

async function saveChallenge(challenge: string, purpose: "register" | "login", userId: string | null): Promise<void> {
  await sql`delete from auth_challenges where expires_at < now()`;
  const [row] = await sql<{ id: string }[]>`
    insert into auth_challenges (challenge, user_id, purpose, expires_at)
    values (${challenge}, ${userId}, ${purpose}, now() + make_interval(mins => ${CHALLENGE_MINUTES}))
    returning id`;
  (await cookies()).set(CHALLENGE_COOKIE, row.id, {
    httpOnly: true,
    sameSite: "strict",
    secure: process.env.NODE_ENV === "production" && process.env.INSECURE_COOKIES !== "1",
    path: "/api/passkeys",
    maxAge: CHALLENGE_MINUTES * 60,
  });
}

/** Takes the pending challenge, so it can't be replayed. */
async function takeChallenge(purpose: "register" | "login", userId: string | null): Promise<string | null> {
  const store = await cookies();
  const id = store.get(CHALLENGE_COOKIE)?.value;
  store.delete({ name: CHALLENGE_COOKIE, path: "/api/passkeys" });
  if (!id || !/^[0-9a-f-]{36}$/i.test(id)) return null;
  const [row] = await sql<{ challenge: string; user_id: string | null }[]>`
    delete from auth_challenges where id = ${id} and purpose = ${purpose} and expires_at > now()
    returning challenge, user_id`;
  if (!row || row.user_id !== userId) return null;
  return row.challenge;
}

export async function listPasskeys(userId: string): Promise<PasskeySummary[]> {
  const rows = await sql<{ id: string; name: string; created_at: Date; last_used_at: Date | null }[]>`
    select id, name, created_at, last_used_at from passkeys where user_id = ${userId} order by created_at desc`;
  return rows.map((r) => ({ id: r.id, name: r.name, createdAt: r.created_at.toISOString(), lastUsedAt: r.last_used_at?.toISOString() ?? null }));
}

export async function registrationOptions(user: User, origin: string) {
  const existing = await sql<{ id: string; transports: string[] }[]>`select id, transports from passkeys where user_id = ${user.id}`;
  const options = await generateRegistrationOptions({
    rpName: RP_NAME,
    rpID: rp(origin).rpID,
    userName: user.email,
    userDisplayName: user.name || user.email,
    userID: new TextEncoder().encode(user.id),
    attestationType: "none",
    excludeCredentials: existing.map((p) => ({ id: p.id, transports: p.transports })),
    authenticatorSelection: { residentKey: "required", userVerification: "preferred" },
  });
  await saveChallenge(options.challenge, "register", user.id);
  return options;
}

export async function finishRegistration(user: User, origin: string, response: RegistrationResponseJSON, name: string): Promise<boolean> {
  const challenge = await takeChallenge("register", user.id);
  if (!challenge) return false;
  const { verified, registrationInfo } = await verifyRegistrationResponse({
    response,
    expectedChallenge: challenge,
    expectedOrigin: rp(origin).origin,
    expectedRPID: rp(origin).rpID,
    requireUserVerification: false,
  });
  if (!verified) return false;
  const { credential } = registrationInfo;
  await sql`
    insert into passkeys (id, user_id, public_key, counter, transports, name)
    values (${credential.id}, ${user.id}, ${Buffer.from(credential.publicKey)}, ${credential.counter},
            ${credential.transports ?? []}, ${name.trim().slice(0, 60) || "Passkey"})
    on conflict (id) do nothing`;
  return true;
}

export async function authenticationOptions(origin: string) {
  const options = await generateAuthenticationOptions({ rpID: rp(origin).rpID, userVerification: "preferred" });
  await saveChallenge(options.challenge, "login", null);
  return options;
}

/** Returns the user id the passkey belongs to, or null. */
export async function finishAuthentication(origin: string, response: AuthenticationResponseJSON): Promise<string | null> {
  const challenge = await takeChallenge("login", null);
  if (!challenge || typeof response?.id !== "string") return null;
  const [key] = await sql<{ id: string; user_id: string; public_key: Buffer; counter: string; transports: string[] }[]>`
    select id, user_id, public_key, counter, transports from passkeys where id = ${response.id}`;
  if (!key) return null;
  const { verified, authenticationInfo } = await verifyAuthenticationResponse({
    response,
    expectedChallenge: challenge,
    expectedOrigin: rp(origin).origin,
    expectedRPID: rp(origin).rpID,
    credential: {
      id: key.id,
      publicKey: new Uint8Array(key.public_key),
      counter: Number(key.counter),
      transports: key.transports as never,
    },
    requireUserVerification: false,
  });
  if (!verified) return null;
  await sql`update passkeys set counter = ${authenticationInfo.newCounter}, last_used_at = now() where id = ${key.id}`;
  return key.user_id;
}

export async function deletePasskey(userId: string, id: string): Promise<boolean> {
  const rows = await sql`delete from passkeys where id = ${id} and user_id = ${userId} returning id`;
  return rows.length > 0;
}
