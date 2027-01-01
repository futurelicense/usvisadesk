/** Admin dashboard: figures, search, and the logged admin actions. Run with: npm run test:db */
import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";
import { planStatus } from "../src/components/admin/plan-status";
import { sql } from "../src/server/db";
import {
  AdminActionError,
  extendTrial,
  listUsers,
  listWorkspaces,
  overview,
  postingHealth,
  recentActions,
  restoreUser,
  signOutEverywhere,
  suspendUser,
  workspaceDetail,
} from "../src/server/admin-dashboard";
import { makeMember, resetDatabase } from "./helpers";

let adminId = "";

before(async () => {
  await resetDatabase();
  const admin = await makeMember("admin-dash@example.com");
  await sql`update users set is_platform_admin = true where id = ${admin.user.id}`;
  adminId = admin.user.id;
});
after(() => sql.end({ timeout: 5 }));

describe("admin dashboard", () => {
  test("overview counts people, plans and shares", async () => {
    const a = await makeMember("dash-a@example.com");
    await sql`update subscriptions set status = 'active', current_period_end = now() + interval '20 days' where workspace_id = ${a.workspace.id}`;
    const o = await overview();
    assert.ok(o.users.total >= 2);
    assert.equal(o.billing.paying, 1);
    assert.equal(o.billing.mrrKobo, 350_000);
    assert.equal(o.signups.length, 14);
    assert.equal(o.shares.length, 14);
    assert.ok(o.signups.at(-1)!.n >= 2, "today's sign-ups are on the last bar");
    const h = await postingHealth();
    assert.deepEqual(h.failures, []);
  });

  test("search matches name, email or workspace and treats % literally", async () => {
    await makeMember("findme-100%@example.com");
    assert.equal((await listUsers("FINDME")).length, 1);
    assert.equal((await listUsers("100%")).length, 1);
    assert.equal((await listUsers("%")).length, 1, "a lone % is not a wildcard");
    assert.ok((await listWorkspaces("findme")).length === 1);
  });

  test("suspending signs someone out everywhere and blocks sign-in; restoring undoes it", async () => {
    const m = await makeMember("dash-suspend@example.com");
    await sql`insert into sessions (token_hash, user_id, expires_at) values ('h1', ${m.user.id}, now() + interval '1 day'), ('h2', ${m.user.id}, now() + interval '1 day')`;
    await assert.rejects(suspendUser(adminId, adminId, "x"), AdminActionError, "not yourself");
    await suspendUser(adminId, m.user.id, "Spam posts");
    const [u] = await sql<{ suspended_at: Date | null }[]>`select suspended_at from users where id = ${m.user.id}`;
    assert.ok(u.suspended_at);
    const [{ n }] = await sql<{ n: number }[]>`select count(*)::int as n from sessions where user_id = ${m.user.id}`;
    assert.equal(n, 0);
    // The sign-in path refuses suspended accounts.
    const { startSession, SuspendedError } = await import("../src/server/auth");
    await assert.rejects(startSession(m.user.id), SuspendedError);

    await restoreUser(adminId, m.user.id);
    const [back] = await sql<{ suspended_at: Date | null }[]>`select suspended_at from users where id = ${m.user.id}`;
    assert.equal(back.suspended_at, null);

    const log = await recentActions(5);
    assert.deepEqual(log.slice(0, 2).map((l) => l.action), ["restore_user", "suspend_user"]);
    assert.equal(log[1].detail.reason, "Spam posts");
  });

  test("admins can't be suspended from the dashboard", async () => {
    const other = await makeMember("dash-admin2@example.com");
    await sql`update users set is_platform_admin = true where id = ${other.user.id}`;
    await assert.rejects(suspendUser(adminId, other.user.id, "x"), /Admins can't/);
  });

  test("sign out everywhere counts and removes sessions", async () => {
    const m = await makeMember("dash-signout@example.com");
    await sql`insert into sessions (token_hash, user_id, expires_at) values ('h3', ${m.user.id}, now() + interval '1 day')`;
    assert.equal(await signOutEverywhere(adminId, m.user.id), 1);
    assert.equal(await signOutEverywhere(adminId, m.user.id), 0);
  });

  test("extending a trial adds days from its end, or from today once it has ended", async () => {
    const m = await makeMember("dash-trial@example.com");
    const [{ trial_ends_at: before }] = await sql<{ trial_ends_at: Date }[]>`select trial_ends_at from subscriptions where workspace_id = ${m.workspace.id}`;
    const until = new Date(await extendTrial(adminId, m.workspace.id, 7));
    assert.ok(Math.abs(until.getTime() - before.getTime() - 7 * 86_400_000) < 5000);

    await sql`update subscriptions set trial_ends_at = now() - interval '10 days' where workspace_id = ${m.workspace.id}`;
    const fresh = new Date(await extendTrial(adminId, m.workspace.id, 3));
    assert.ok(Math.abs(fresh.getTime() - Date.now() - 3 * 86_400_000) < 60_000, "counts from today");
    await assert.rejects(extendTrial(adminId, m.workspace.id, 0), /1 to 90/);
    await assert.rejects(extendTrial(adminId, m.workspace.id, 91), /1 to 90/);
    await assert.rejects(extendTrial(adminId, "00000000-0000-0000-0000-000000000000", 3), /Unknown workspace/);

    const d = await workspaceDetail(m.workspace.id);
    assert.equal(d?.members_.length, 1);
    assert.equal(planStatus(d!).key, "trialing");
    assert.equal(await workspaceDetail("not-a-uuid"), null);
  });

  test("plan status matches access rules", () => {
    const now = Date.parse("2027-01-10T00:00:00Z");
    assert.equal(planStatus({ status: "trialing", trialEndsAt: "2027-01-12T00:00:00Z", periodEnd: null }, now).label, "Trial · 2 days left");
    assert.equal(planStatus({ status: "trialing", trialEndsAt: "2027-01-01T00:00:00Z", periodEnd: null }, now).key, "ended");
    assert.equal(planStatus({ status: "active", trialEndsAt: "2027-01-01T00:00:00Z", periodEnd: "2027-02-01T00:00:00Z" }, now).key, "active");
    assert.equal(planStatus({ status: "canceled", trialEndsAt: "2027-01-01T00:00:00Z", periodEnd: "2027-02-01T00:00:00Z" }, now).label, "Paid, cancelling");
    assert.equal(planStatus({ status: "past_due", trialEndsAt: "2027-01-01T00:00:00Z", periodEnd: null }, now).key, "past_due");
  });
});
