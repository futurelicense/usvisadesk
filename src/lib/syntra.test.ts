import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { test } from "node:test";
import { billingState, TRIAL_DAYS } from "./billing";
import { amountOf, blankSpec, normalizeSpec, specFromUpdate, MAX_ROWS } from "./infographic";
import { validWebhookSignature } from "../server/billing";
import { profileFromIdToken } from "../server/google";

const now = new Date("2026-12-26T12:00:00Z");
const days = (n: number) => new Date(now.getTime() + n * 86_400_000);

test("billing: everyone has access while payments are off", () => {
  const state = billingState({ status: "trialing", trialEndsAt: days(-30), currentPeriodEnd: null }, false, now);
  assert.equal(state.hasAccess, true);
  assert.equal(state.enabled, false);
});

test("billing: a trial gives access until it ends, with days left rounded up", () => {
  const live = billingState({ status: "trialing", trialEndsAt: days(3.5), currentPeriodEnd: null }, true, now);
  assert.equal(live.hasAccess, true);
  assert.equal(live.daysLeft, 4);
  const over = billingState({ status: "trialing", trialEndsAt: days(-1), currentPeriodEnd: null }, true, now);
  assert.equal(over.hasAccess, false);
  assert.equal(over.daysLeft, 0);
});

test("billing: a paid month keeps access after the trial, even once cancelled", () => {
  assert.equal(billingState({ status: "active", trialEndsAt: days(-20), currentPeriodEnd: days(10) }, true, now).hasAccess, true);
  assert.equal(billingState({ status: "canceled", trialEndsAt: days(-20), currentPeriodEnd: days(10) }, true, now).hasAccess, true);
  assert.equal(billingState({ status: "active", trialEndsAt: days(-20), currentPeriodEnd: days(-1) }, true, now).hasAccess, false);
  assert.equal(billingState({ status: "past_due", trialEndsAt: days(-20), currentPeriodEnd: days(-1) }, true, now).hasAccess, false);
});

test("billing: a workspace with no row yet starts a full trial", () => {
  const state = billingState(null, true, now);
  assert.equal(state.hasAccess, true);
  assert.equal(state.daysLeft, TRIAL_DAYS);
});

test("billing: Paystack webhook signatures are checked with the secret key", () => {
  const body = JSON.stringify({ event: "charge.success", data: { reference: "r1" } });
  const good = createHmac("sha512", "sk_test_x").update(body).digest("hex");
  assert.equal(validWebhookSignature(body, good, "sk_test_x"), true);
  assert.equal(validWebhookSignature(body + " ", good, "sk_test_x"), false);
  assert.equal(validWebhookSignature(body, good, "sk_test_other"), false);
  assert.equal(validWebhookSignature(body, null, "sk_test_x"), false);
  assert.equal(validWebhookSignature(body, good, undefined), false);
  assert.equal(validWebhookSignature(body, "short", "sk_test_x"), false);
});

const token = (claims: Record<string, unknown>) =>
  `e30.${Buffer.from(JSON.stringify(claims)).toString("base64url")}.sig`;
const claims = {
  iss: "https://accounts.google.com",
  aud: "client-1",
  exp: Math.floor(now.getTime() / 1000) + 600,
  sub: "1234",
  email: "Ada@Example.com",
  email_verified: true,
  name: "Ada",
};

test("google: a valid ID token gives a lower-cased, verified profile", () => {
  assert.deepEqual(profileFromIdToken(token(claims), "client-1", now.getTime()), { sub: "1234", email: "ada@example.com", name: "Ada" });
});

test("google: tokens for another app, expired, from another issuer or unverified are refused", () => {
  assert.throws(() => profileFromIdToken(token(claims), "client-2", now.getTime()));
  assert.throws(() => profileFromIdToken(token({ ...claims, exp: Math.floor(now.getTime() / 1000) - 1 }), "client-1", now.getTime()));
  assert.throws(() => profileFromIdToken(token({ ...claims, iss: "https://evil.example" }), "client-1", now.getTime()));
  assert.throws(() => profileFromIdToken(token({ ...claims, email_verified: false }), "client-1", now.getTime()), /verified/);
});

test("infographic: amounts come from the number in a value", () => {
  assert.equal(amountOf("€7"), 7);
  assert.equal(amountOf("$1,200"), 1200);
  assert.equal(amountOf("45 days"), 45);
  assert.equal(amountOf("-3.5%"), 3.5);
  assert.equal(amountOf("none"), 0);
});

test("infographic: specs are cleaned of unknown values and capped", () => {
  const spec = normalizeSpec({
    template: "nope",
    color: "hotpink",
    size: "xl",
    title: "x".repeat(500),
    rows: Array.from({ length: 10 }, (_, i) => ({ label: `R${i}`, value: `$${i}00` })),
    items: [1, "ok"],
  });
  assert.equal(spec.template, "stat");
  assert.equal(spec.color, "blue");
  assert.equal(spec.size, "l");
  assert.equal(spec.title.length, 160);
  assert.equal(spec.rows.length, MAX_ROWS);
  assert.equal(spec.rows[3].amount, 300);
  assert.deepEqual(spec.items, ["", "ok"]);
  assert.deepEqual(normalizeSpec(null), blankSpec(""));
});

test("infographic: an update's figure becomes the stat, with the source credited", () => {
  const spec = specFromUpdate(
    { title: "ETIAS travel fee rises to €20 next year", sourceName: "European Commission · Press", publishedAt: "2026-12-01T00:00:00Z" },
    "Hopper Law",
  );
  assert.equal(spec.template, "stat");
  assert.equal(spec.stat.value, "€20");
  assert.equal(spec.source, "Source: European Commission · Reported Dec 2026");
  assert.equal(spec.credit, "Hopper Law");
});

test("infographic: an update without a figure starts as a list from its summary", () => {
  const spec = specFromUpdate(
    {
      title: "Agency updates its interview guidance",
      summary: "Applicants must bring original documents. Interviews may now be held by video. Short.",
      sourceName: "USCIS",
      publishedAt: "2026-12-01T00:00:00Z",
    },
    "",
  );
  assert.equal(spec.template, "list");
  assert.deepEqual(spec.items, ["Applicants must bring original documents.", "Interviews may now be held by video."]);
});
