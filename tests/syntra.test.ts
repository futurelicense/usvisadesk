/** Lanes, payments, Google sign-in and infographics against a real database. Run with: npm run test:db */
import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";
import { getActivity } from "../src/server/activity";
import { applyCharge, getBilling } from "../src/server/billing";
import { sql } from "../src/server/db";
import { getNicheBySlug, nicheSources } from "../src/server/feed";
import { userForGoogle } from "../src/server/google";
import { createInfographic, deleteInfographic, getInfographic, listInfographics, markPublished, saveInfographic } from "../src/server/infographics";
import { DraftError, followedSourceIds, setFollows, setLanes, workspaceForUser, workspaceNiches } from "../src/server/workspace";
import { makeMember, resetDatabase } from "./helpers";

before(async () => {
  await resetDatabase();
});

after(async () => {
  await sql.end({ timeout: 5 });
});

describe("lanes", () => {
  test("a workspace can follow several industries, keeping the main one first", async () => {
    const ctx = await makeMember("lanes@example.com");
    const tech = (await getNicheBySlug("technology"))!;
    await setLanes(ctx, [ctx.niche.id, tech.id]);
    const lanes = await workspaceNiches(ctx.workspace);
    assert.deepEqual(lanes.map((n) => n.slug), ["immigration", "technology"]);

    // The new lane follows its recommended sources.
    const followed = new Set(await followedSourceIds(ctx.workspace.id));
    const techDefaults = (await nicheSources(tech.id)).filter((s) => s.isDefault && s.connector !== "reference");
    assert.ok(techDefaults.length > 0);
    assert.ok(techDefaults.every((s) => followed.has(s.id)));

    // Making technology the main lane moves it first.
    await setLanes(ctx, [tech.id, ctx.niche.id]);
    const fresh = (await workspaceForUser(ctx.user.id))!;
    assert.equal(fresh.nicheId, tech.id);
    assert.deepEqual((await workspaceNiches(fresh)).map((n) => n.slug), ["technology", "immigration"]);
    const [ws] = await sql<{ niche_id: string }[]>`select niche_id from workspaces where id = ${ctx.workspace.id}`;
    assert.equal(ws.niche_id, tech.id);
  });

  test("dropping a lane unfollows its sources, and the last lane can't be removed", async () => {
    const ctx = await makeMember("drop@example.com");
    const tech = (await getNicheBySlug("technology"))!;
    await setLanes(ctx, [ctx.niche.id, tech.id]);
    await setLanes(ctx, [ctx.niche.id]);
    const techIds = new Set((await nicheSources(tech.id)).map((s) => s.id));
    const immigrationIds = new Set((await nicheSources(ctx.niche.id)).map((s) => s.id));
    const followed = await followedSourceIds(ctx.workspace.id);
    assert.ok(followed.every((id) => immigrationIds.has(id) || !techIds.has(id)));
    await assert.rejects(setLanes(ctx, []), DraftError);
  });

  test("a workspace can't follow a source from an industry it doesn't follow", async () => {
    const ctx = await makeMember("follow@example.com");
    const fashion = (await getNicheBySlug("fashion"))!;
    const [outside] = await nicheSources(fashion.id);
    await setFollows(ctx, [outside.id]);
    assert.ok(!(await followedSourceIds(ctx.workspace.id)).includes(outside.id));
  });
});

describe("billing", () => {
  test("new workspaces start a 14-day trial", async () => {
    const ctx = await makeMember("trial@example.com");
    const state = await getBilling(ctx.workspace.id);
    assert.equal(state.status, "trialing");
    assert.ok(state.daysLeft === 14 || state.daysLeft === 15);
  });

  test("a charge buys one month, and the same charge reported twice counts once", async () => {
    const ctx = await makeMember("pay@example.com");
    const charge = { reference: "ref-1", status: "success", amount: 350_000, currency: "NGN", metadata: { workspace_id: ctx.workspace.id }, customer: { customer_code: "CUS_1" } };
    assert.equal(await applyCharge(charge), true);
    const first = await sql<{ current_period_end: Date; status: string }[]>`select current_period_end, status from subscriptions where workspace_id = ${ctx.workspace.id}`;
    assert.equal(first[0].status, "active");
    assert.equal(await applyCharge(charge), true);
    const second = await sql<{ current_period_end: Date }[]>`select current_period_end from subscriptions where workspace_id = ${ctx.workspace.id}`;
    assert.equal(second[0].current_period_end.getTime(), first[0].current_period_end.getTime());

    // A renewal without metadata is matched by the customer code and adds another month.
    assert.equal(await applyCharge({ ...charge, reference: "ref-2", metadata: null }), true);
    const third = await sql<{ current_period_end: Date }[]>`select current_period_end from subscriptions where workspace_id = ${ctx.workspace.id}`;
    assert.ok(third[0].current_period_end.getTime() - first[0].current_period_end.getTime() > 27 * 86_400_000);
  });

  test("underpaid, failed, foreign-currency or other workspaces' charges are ignored", async () => {
    const ctx = await makeMember("ignored@example.com");
    const other = await makeMember("other-pay@example.com");
    const base = { status: "success", amount: 350_000, currency: "NGN", metadata: { workspace_id: ctx.workspace.id } };
    assert.equal(await applyCharge({ ...base, reference: "x1", amount: 100 }), false);
    assert.equal(await applyCharge({ ...base, reference: "x2", status: "failed" }), false);
    assert.equal(await applyCharge({ ...base, reference: "x3", currency: "USD" }), false);
    // The checkout return only credits the signed-in workspace.
    assert.equal(await applyCharge({ ...base, reference: "x4" }, other.workspace.id), false);
    assert.equal((await getBilling(ctx.workspace.id)).status, "trialing");
  });
});

describe("google sign-in", () => {
  test("Google takes over an unverified password account with its email and ends its sessions", async () => {
    const ctx = await makeMember("squat@example.com");
    await sql`insert into sessions (token_hash, user_id, expires_at) values ('h-squat', ${ctx.user.id}, now() + interval '1 day')`;
    const id = await userForGoogle({ sub: "g-1", email: "squat@example.com", name: "Real Owner" });
    assert.equal(id, ctx.user.id);
    const [user] = await sql<{ password_hash: string; google_sub: string; email_verified: boolean }[]>`
      select password_hash, google_sub, email_verified from users where id = ${id}`;
    assert.equal(user.password_hash, "");
    assert.equal(user.google_sub, "g-1");
    assert.equal(user.email_verified, true);
    assert.equal((await sql`select 1 from sessions where user_id = ${id}`).length, 0);
    // Signing in again finds the same account.
    assert.equal(await userForGoogle({ sub: "g-1", email: "squat@example.com", name: "" }), id);
  });

  test("a new Google user gets a new account with no password", async () => {
    const id = await userForGoogle({ sub: "g-2", email: "fresh@example.com", name: "Fresh" });
    const [user] = await sql<{ password_hash: string; email: string }[]>`select password_hash, email from users where id = ${id}`;
    assert.equal(user.password_hash, "");
    assert.equal(user.email, "fresh@example.com");
  });
});

describe("infographics", () => {
  test("only the owning workspace can read, change, publish or delete an infographic", async () => {
    const owner = await makeMember("info-owner@example.com");
    const stranger = await makeMember("info-stranger@example.com");
    const made = await createInfographic(owner, { spec: { template: "stat", stat: { value: "€7", label: "New fee" } } });
    assert.equal(made.spec.stat.value, "€7");

    assert.equal(await getInfographic(stranger.workspace.id, made.id), null);
    assert.equal(await saveInfographic(stranger, made.id, { title: "hijacked" }), null);
    assert.equal(await markPublished(stranger, "infographic", made.id), null);
    assert.equal(await deleteInfographic(stranger, made.id), false);
    assert.equal((await listInfographics(stranger.workspace.id)).length, 0);

    const saved = await saveInfographic(owner, made.id, { ...made.spec, stat: { ...made.spec.stat, label: "Fees" } });
    assert.equal(saved?.title, "Fees");
    const list = await saveInfographic(owner, made.id, { ...made.spec, template: "list", title: "Three changes" });
    assert.equal(list?.title, "Three changes");
    assert.deepEqual(await markPublished(owner, "infographic", made.id), { first: true });
    assert.deepEqual(await markPublished(owner, "infographic", made.id), { first: false });
    const activity = await getActivity(owner.workspace.id);
    assert.equal(activity.weeks.at(-1), 1);
    assert.equal(activity.published, 1);
    assert.ok((await getInfographic(owner.workspace.id, made.id))?.publishedAt);
    assert.equal(await deleteInfographic(owner, made.id), true);
    assert.equal(await getInfographic(owner.workspace.id, made.id), null);
  });
});
