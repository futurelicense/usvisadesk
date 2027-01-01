import { createPrivateKey, createPublicKey, sign, type KeyObject } from "node:crypto";
import { sql } from "./db";

/**
 * Web Push reminders with VAPID, and no message body: the service worker fetches what's due
 * with the person's own session. With no body there's nothing to encrypt, so no extra
 * library is needed, and the push service never sees post titles.
 */

const b64url = (buf: Buffer) => buf.toString("base64url");

interface Vapid {
  publicKey: string;
  key: KeyObject;
  subject: string;
}

let cached: { raw: string; vapid: Vapid | null } | null = null;

function vapid(): Vapid | null {
  const pub = process.env.VAPID_PUBLIC_KEY?.trim();
  const priv = process.env.VAPID_PRIVATE_KEY?.trim();
  const raw = `${pub}|${priv}|${process.env.VAPID_SUBJECT}|${process.env.APP_URL}`;
  if (cached?.raw === raw) return cached.vapid;
  let result: Vapid | null = null;
  if (pub && priv) {
    try {
      const point = Buffer.from(pub, "base64url");
      if (point.length !== 65 || point[0] !== 4) throw new Error("bad public key");
      const key = createPrivateKey({
        key: { kty: "EC", crv: "P-256", d: priv, x: b64url(point.subarray(1, 33)), y: b64url(point.subarray(33)) },
        format: "jwk",
      });
      // Fails when the two keys aren't a pair.
      const derived = createPublicKey(key).export({ format: "jwk" });
      if (derived.x !== b64url(point.subarray(1, 33))) throw new Error("keys don't match");
      const subject = process.env.VAPID_SUBJECT?.trim() || process.env.APP_URL?.trim() || "";
      if (!/^(mailto:|https:\/\/)/.test(subject)) throw new Error("VAPID_SUBJECT must be a mailto: or https:// address");
      result = { publicKey: pub, key, subject };
    } catch (err) {
      console.warn(`[push] reminders off: ${(err as Error).message}`);
    }
  }
  cached = { raw, vapid: result };
  return result;
}

export const isPushConfigured = () => vapid() !== null;
export const pushPublicKey = () => vapid()?.publicKey ?? null;

/**
 * Push services browsers use. Subscriptions elsewhere are refused, so the server only ever
 * posts to these hosts.
 */
const PUSH_HOSTS = [/^fcm\.googleapis\.com$/, /^updates\.push\.services\.mozilla\.com$/, /(^|\.)push\.apple\.com$/, /(^|\.)notify\.windows\.com$/];

export function isPushEndpoint(value: unknown): value is string {
  if (typeof value !== "string" || value.length > 1000) return false;
  try {
    const u = new URL(value);
    return u.protocol === "https:" && !u.port && !u.username && !u.password && PUSH_HOSTS.some((h) => h.test(u.hostname));
  } catch {
    return false;
  }
}

function jwt(v: Vapid, audience: string): string {
  const header = b64url(Buffer.from(JSON.stringify({ typ: "JWT", alg: "ES256" })));
  const claims = b64url(Buffer.from(JSON.stringify({ aud: audience, exp: Math.floor(Date.now() / 1000) + 12 * 3600, sub: v.subject })));
  const signature = sign("sha256", Buffer.from(`${header}.${claims}`), { key: v.key, dsaEncoding: "ieee-p1363" });
  return `${header}.${claims}.${b64url(signature)}`;
}

export type PushResult = "sent" | "gone" | "failed";

/** Sends one empty push. "gone" means the browser dropped the subscription. */
export async function sendPush(endpoint: string): Promise<PushResult> {
  const v = vapid();
  if (!v || !isPushEndpoint(endpoint)) return "failed";
  try {
    const res = await fetch(endpoint, {
      method: "POST",
      headers: {
        Authorization: `vapid t=${jwt(v, new URL(endpoint).origin)}, k=${v.publicKey}`,
        TTL: String(6 * 3600),
        Urgency: "high",
        "Content-Length": "0",
      },
      redirect: "error",
      signal: AbortSignal.timeout(10_000),
    });
    if (res.status === 404 || res.status === 410) return "gone";
    return res.ok ? "sent" : "failed";
  } catch {
    return "failed";
  }
}

export async function saveSubscription(userId: string, endpoint: string): Promise<void> {
  // An endpoint belongs to one browser; if someone else signs in there, it moves to them.
  await sql`
    insert into push_subscriptions (user_id, endpoint) values (${userId}, ${endpoint})
    on conflict (endpoint) do update set user_id = excluded.user_id, failures = 0`;
  // Keep each person to a sensible number of devices.
  await sql`
    delete from push_subscriptions where user_id = ${userId} and id not in (
      select id from push_subscriptions where user_id = ${userId} order by created_at desc limit 10)`;
}

export async function removeSubscription(userId: string, endpoint: string): Promise<void> {
  await sql`delete from push_subscriptions where user_id = ${userId} and endpoint = ${endpoint}`;
}

export async function hasSubscription(userId: string, endpoint: string): Promise<boolean> {
  const rows = await sql`select 1 from push_subscriptions where user_id = ${userId} and endpoint = ${endpoint}`;
  return rows.length > 0;
}

/** Pushes to every device of these people. Drops dead subscriptions. */
export async function pushToUsers(userIds: string[]): Promise<{ sent: number; failed: number }> {
  if (!userIds.length || !isPushConfigured()) return { sent: 0, failed: 0 };
  const subs = await sql<{ id: string; endpoint: string }[]>`
    select id, endpoint from push_subscriptions where user_id = any(${userIds}::uuid[])`;
  let sent = 0;
  let failed = 0;
  for (const s of subs) {
    const r = await sendPush(s.endpoint);
    if (r === "sent") {
      sent++;
      await sql`update push_subscriptions set failures = 0, last_ok_at = now() where id = ${s.id}`;
    } else {
      failed++;
      if (r === "gone") await sql`delete from push_subscriptions where id = ${s.id}`;
      else await sql`update push_subscriptions set failures = failures + 1 where id = ${s.id}`;
    }
  }
  // A subscription that keeps failing is as good as gone.
  await sql`delete from push_subscriptions where failures >= 20`;
  return { sent, failed };
}
