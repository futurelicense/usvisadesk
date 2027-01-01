/** Scheduled posts and push reminders. Run with: npm run test:db */
import assert from "node:assert/strict";
import { createPublicKey, generateKeyPairSync, verify } from "node:crypto";
import { after, before, describe, test } from "node:test";
import { createOriginalDraft, DEFAULT_BRAND } from "../src/lib/studio/draft";
import { sql } from "../src/server/db";
import { isPushEndpoint, pushToUsers, saveSubscription } from "../src/server/push";
import {
  completePlanOnShare,
  createPlan,
  duePlans,
  listPlans,
  PlanError,
  recentRemindersFor,
  runDueReminders,
  updatePlan,
} from "../src/server/schedule";
import { createDraft } from "../src/server/workspace";
import { makeMember, resetDatabase } from "./helpers";

const inMinutes = (m: number) => new Date(Date.now() + m * 60_000).toISOString();

before(resetDatabase);
after(() => sql.end({ timeout: 5 }));

async function memberWithDraft(email: string) {
  const ctx = await makeMember(email);
  const draft = await createDraft(ctx, createOriginalDraft(DEFAULT_BRAND));
  return { ctx, draft };
}

describe("scheduled posts", () => {
  test("a plan can only point at the workspace's own post", async () => {
    const { ctx, draft } = await memberWithDraft("plan-owner@example.com");
    const other = await makeMember("plan-other@example.com");
    await assert.rejects(createPlan(other, { kind: "draft", itemId: draft.id, dueAt: inMinutes(60) }), PlanError);
    const plan = await createPlan(ctx, { kind: "draft", itemId: draft.id, dueAt: inMinutes(60), channel: "instagram", note: "Tag the client" });
    assert.equal(plan.itemId, draft.id);
    assert.equal(plan.channel, "instagram");
    assert.equal((await listPlans(other.workspace.id)).length, 0);
    assert.equal(await updatePlan(other, plan.id, { done: true }), null, "another workspace can't touch it");
  });

  test("times in the past and unknown channels are refused or dropped", async () => {
    const { ctx, draft } = await memberWithDraft("plan-times@example.com");
    await assert.rejects(createPlan(ctx, { kind: "draft", itemId: draft.id, dueAt: inMinutes(-30) }), /already passed/);
    await assert.rejects(createPlan(ctx, { kind: "draft", itemId: draft.id, dueAt: "soon" }), /Pick a date/);
    const plan = await createPlan(ctx, { kind: "draft", itemId: draft.id, dueAt: inMinutes(5), channel: "myspace", note: "x".repeat(500) });
    assert.equal(plan.channel, "");
    assert.equal(plan.note.length, 280);
  });

  test("a reminder goes out once, however many passes run", async () => {
    const { ctx, draft } = await memberWithDraft("plan-remind@example.com");
    const plan = await createPlan(ctx, { kind: "draft", itemId: draft.id, dueAt: inMinutes(1) });
    await sql`update scheduled_posts set due_at = now() - interval '1 minute' where id = ${plan.id}`;
    const [a, b] = await Promise.all([runDueReminders(), runDueReminders()]);
    assert.equal(a.reminded + b.reminded, 1);
    assert.equal((await runDueReminders()).reminded, 0);
    assert.equal((await duePlans(ctx.workspace.id)).length, 1, "still shown in the app until it's posted");
    assert.equal((await recentRemindersFor(ctx.user.id)).length, 1);

    // Moving it clears the reminder, so it fires again at the new time.
    const moved = await updatePlan(ctx, plan.id, { dueAt: inMinutes(30) });
    assert.equal(moved?.remindedAt, null);
    assert.equal((await duePlans(ctx.workspace.id)).length, 0);
  });

  test("sharing finishes the plan it was reminded for, not later ones", async () => {
    const { ctx, draft } = await memberWithDraft("plan-share@example.com");
    const now = await createPlan(ctx, { kind: "draft", itemId: draft.id, dueAt: inMinutes(10), channel: "instagram" });
    const later = await createPlan(ctx, { kind: "draft", itemId: draft.id, dueAt: inMinutes(60 * 24), channel: "linkedin" });
    assert.equal(await completePlanOnShare(ctx, "draft", draft.id), now.id);
    assert.equal(await completePlanOnShare(ctx, "draft", draft.id), null, "tomorrow's plan stays open");
    // Opened from tomorrow's reminder link: that one finishes.
    assert.equal(await completePlanOnShare(ctx, "draft", draft.id, later.id), later.id);
    const plans = await listPlans(ctx.workspace.id);
    assert.ok(plans.every((p) => p.doneAt));
  });

  test("deleting the post deletes its plans", async () => {
    const { ctx, draft } = await memberWithDraft("plan-delete@example.com");
    await createPlan(ctx, { kind: "draft", itemId: draft.id, dueAt: inMinutes(60) });
    await sql`delete from drafts where id = ${draft.id}`;
    assert.equal((await listPlans(ctx.workspace.id)).length, 0);
  });
});

describe("push reminders", () => {
  test("only real push services are accepted", () => {
    assert.ok(isPushEndpoint("https://fcm.googleapis.com/fcm/send/abc"));
    assert.ok(isPushEndpoint("https://updates.push.services.mozilla.com/wpush/v2/abc"));
    assert.ok(isPushEndpoint("https://web.push.apple.com/QAbc"));
    assert.ok(isPushEndpoint("https://wns2-par02p.notify.windows.com/w/?token=abc"));
    assert.ok(!isPushEndpoint("http://fcm.googleapis.com/fcm/send/abc"), "https only");
    assert.ok(!isPushEndpoint("https://fcm.googleapis.com.evil.example/x"));
    assert.ok(!isPushEndpoint("https://169.254.169.254/latest"));
    assert.ok(!isPushEndpoint("https://fcm.googleapis.com:8443/x"));
    assert.ok(!isPushEndpoint(42));
  });

  test("pushes are signed with the server's key and carry no content", async () => {
    const ctx = await makeMember("push-sign@example.com");
    const { publicKey, privateKey } = generateKeyPairSync("ec", { namedCurve: "P-256" });
    const jwk = publicKey.export({ format: "jwk" });
    const point = Buffer.concat([Buffer.from([4]), Buffer.from(jwk.x!, "base64url"), Buffer.from(jwk.y!, "base64url")]).toString("base64url");
    process.env.VAPID_PUBLIC_KEY = point;
    process.env.VAPID_PRIVATE_KEY = privateKey.export({ format: "jwk" }).d;
    process.env.VAPID_SUBJECT = "mailto:reminders@example.com";

    const endpoint = "https://fcm.googleapis.com/fcm/send/test-device";
    const gone = "https://updates.push.services.mozilla.com/wpush/v2/gone-device";
    await saveSubscription(ctx.user.id, endpoint);
    await saveSubscription(ctx.user.id, gone);

    const seen: { url: string; headers: Headers; body: unknown }[] = [];
    const realFetch = globalThis.fetch;
    globalThis.fetch = (async (url: string | URL, init?: RequestInit) => {
      seen.push({ url: String(url), headers: new Headers(init?.headers), body: init?.body });
      return new Response(null, { status: String(url) === gone ? 410 : 201 });
    }) as typeof fetch;
    try {
      const result = await pushToUsers([ctx.user.id]);
      assert.deepEqual(result, { sent: 1, failed: 1 });
    } finally {
      globalThis.fetch = realFetch;
    }

    const sent = seen.find((s) => s.url === endpoint)!;
    assert.equal(sent.body, undefined, "no message body");
    assert.equal(sent.headers.get("content-length"), "0");
    const auth = sent.headers.get("authorization")!;
    const [, token, key] = /^vapid t=([^,]+), k=(.+)$/.exec(auth)!;
    assert.equal(key, point);
    const [h, c, s] = token.split(".");
    const claims = JSON.parse(Buffer.from(c, "base64url").toString());
    assert.equal(claims.aud, "https://fcm.googleapis.com");
    assert.equal(claims.sub, "mailto:reminders@example.com");
    assert.ok(claims.exp > Date.now() / 1000 && claims.exp <= Date.now() / 1000 + 24 * 3600);
    const ok = verify("sha256", Buffer.from(`${h}.${c}`), { key: createPublicKey({ key: jwk, format: "jwk" }), dsaEncoding: "ieee-p1363" }, Buffer.from(s, "base64url"));
    assert.ok(ok, "the signature checks out with the public key");

    const left = await sql<{ endpoint: string }[]>`select endpoint from push_subscriptions where user_id = ${ctx.user.id}`;
    assert.deepEqual(left.map((r) => r.endpoint), [endpoint], "a subscription the browser dropped is removed");
  });

  test("mismatched keys turn push off instead of sending bad pushes", async () => {
    const other = generateKeyPairSync("ec", { namedCurve: "P-256" });
    process.env.VAPID_PRIVATE_KEY = other.privateKey.export({ format: "jwk" }).d;
    const ctx = await makeMember("push-mismatch@example.com");
    const warn = console.warn;
    console.warn = () => {};
    try {
      assert.deepEqual(await pushToUsers([ctx.user.id]), { sent: 0, failed: 0 });
    } finally {
      console.warn = warn;
      delete process.env.VAPID_PUBLIC_KEY;
      delete process.env.VAPID_PRIVATE_KEY;
    }
  });
});
