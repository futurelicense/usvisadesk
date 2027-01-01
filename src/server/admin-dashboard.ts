import { billingEnabled } from "./billing";
import { jsonb, sql } from "./db";
import { PLAN_AMOUNT_KOBO } from "@/lib/billing";
import type { Platform } from "@/lib/social";

/** Numbers and lists for the platform admin. Read-mostly; every change is logged. */

export class AdminActionError extends Error {}

const isId = (id: unknown): id is string => typeof id === "string" && /^[0-9a-f-]{36}$/i.test(id);

export interface Overview {
  users: { total: number; new7: number; active7: number; suspended: number };
  workspaces: { total: number; new7: number };
  billing: { enabled: boolean; trialing: number; paying: number; pastDue: number; ended: number; mrrKobo: number; revenue30Kobo: number };
  content: { shared7: number; drafts7: number; infographics7: number; planned: number; dueUnposted: number };
  posting: { published7: number; failed7: number; waiting: number; youtubeToday: number; youtubeCap: number; expiredAccounts: number; accounts: number };
  usage: { aiToday: number; voiceCharsToday: number; voiceCap: number };
  sources: { active: number; failing: number; stale: number };
  signups: { day: string; n: number }[];
  shares: { day: string; n: number }[];
}

export async function overview(): Promise<Overview> {
  const [[u], [w], [b], [c], [p], [usage], [s], signups, shares, [rev]] = await Promise.all([
    sql<{ total: number; new7: number; active7: number; suspended: number }[]>`
      select count(*)::int as total,
             count(*) filter (where created_at > now() - interval '7 days')::int as new7,
             count(*) filter (where last_seen_at > now() - interval '7 days')::int as active7,
             count(*) filter (where suspended_at is not null)::int as suspended
        from users`,
    sql<{ total: number; new7: number }[]>`
      select count(*)::int as total, count(*) filter (where created_at > now() - interval '7 days')::int as new7 from workspaces`,
    sql<{ trialing: number; paying: number; past_due: number; ended: number }[]>`
      select count(*) filter (where status = 'trialing' and trial_ends_at > now())::int as trialing,
             count(*) filter (where status = 'active' and current_period_end > now())::int as paying,
             count(*) filter (where status = 'past_due')::int as past_due,
             count(*) filter (where (status = 'trialing' and trial_ends_at <= now())
                                 or (status in ('active', 'canceled') and coalesce(current_period_end, trial_ends_at) <= now()))::int as ended
        from subscriptions`,
    sql<{ shared7: number; drafts7: number; infographics7: number; planned: number; due: number }[]>`
      select (select count(*) from drafts where published_at > now() - interval '7 days')::int
               + (select count(*) from infographics where published_at > now() - interval '7 days')::int as shared7,
             (select count(*) from drafts where created_at > now() - interval '7 days')::int as drafts7,
             (select count(*) from infographics where created_at > now() - interval '7 days')::int as infographics7,
             (select count(*) from scheduled_posts where done_at is null and due_at > now())::int as planned,
             (select count(*) from scheduled_posts where done_at is null and due_at <= now() and due_at > now() - interval '7 days')::int as due`,
    sql<{ published7: number; failed7: number; waiting: number; yt: number; expired: number; accounts: number }[]>`
      select count(*) filter (where status = 'published' and created_at > now() - interval '7 days')::int as published7,
             count(*) filter (where status = 'failed' and created_at > now() - interval '7 days')::int as failed7,
             count(*) filter (where status in ('queued', 'processing'))::int as waiting,
             count(*) filter (where platform = 'youtube' and status <> 'failed' and created_at > now() - interval '1 day')::int as yt,
             (select count(*) from social_accounts where status = 'expired')::int as expired,
             (select count(*) from social_accounts)::int as accounts
        from social_posts`,
    sql<{ ai: number; voice: number }[]>`
      select (select count(*) from ai_usage where created_at > now() - interval '1 day')::int as ai,
             (select coalesce(sum(chars), 0) from voice_usage where created_at > now() - interval '1 day')::int as voice`,
    sql<{ active: number; failing: number; stale: number }[]>`
      select count(*) filter (where status = 'active' and connector <> 'reference')::int as active,
             count(*) filter (where status = 'active' and connector <> 'reference' and last_error is not null)::int as failing,
             count(*) filter (where status = 'active' and connector <> 'reference' and last_error is null
                                and (last_success_at is null or last_success_at < now() - make_interval(mins => refresh_minutes * 3)))::int as stale
        from sources`,
    sql<{ day: string; n: number }[]>`
      select to_char(d, 'YYYY-MM-DD') as day, count(u.id)::int as n
        from generate_series(date_trunc('day', now()) - interval '13 days', date_trunc('day', now()), interval '1 day') d
        left join users u on date_trunc('day', u.created_at) = d
       group by d order by d`,
    sql<{ day: string; n: number }[]>`
      with shared as (
        select published_at from drafts where published_at > now() - interval '14 days'
        union all select published_at from infographics where published_at > now() - interval '14 days')
      select to_char(d, 'YYYY-MM-DD') as day, count(s.published_at)::int as n
        from generate_series(date_trunc('day', now()) - interval '13 days', date_trunc('day', now()), interval '1 day') d
        left join shared s on date_trunc('day', s.published_at) = d
       group by d order by d`,
    sql<{ kobo: number }[]>`
      select coalesce(sum(amount), 0)::bigint::float8 as kobo from billing_events
       where received_at > now() - interval '30 days' and amount is not null and kind in ('charge.success', 'charge')`,
  ]);
  return {
    users: u,
    workspaces: w,
    billing: {
      enabled: billingEnabled(),
      trialing: b.trialing,
      paying: b.paying,
      pastDue: b.past_due,
      ended: b.ended,
      mrrKobo: b.paying * PLAN_AMOUNT_KOBO,
      revenue30Kobo: Number(rev.kobo),
    },
    content: { shared7: c.shared7, drafts7: c.drafts7, infographics7: c.infographics7, planned: c.planned, dueUnposted: c.due },
    posting: {
      published7: p.published7,
      failed7: p.failed7,
      waiting: p.waiting,
      youtubeToday: p.yt,
      youtubeCap: Number(process.env.YOUTUBE_UPLOADS_PER_DAY) || 95,
      expiredAccounts: p.expired,
      accounts: p.accounts,
    },
    usage: { aiToday: usage.ai, voiceCharsToday: usage.voice, voiceCap: Number(process.env.VOICE_CHARS_PER_HOUR) || 200_000 },
    sources: s,
    signups,
    shares,
  };
}

// Users -------------------------------------------------------------------------------

export interface AdminUser {
  id: string;
  email: string;
  name: string;
  isAdmin: boolean;
  suspended: boolean;
  createdAt: string;
  lastSeenAt: string | null;
  sessions: number;
  workspace: { id: string; name: string; status: string | null } | null;
}

export async function listUsers(q = "", limit = 100): Promise<AdminUser[]> {
  const like = `%${q.trim().toLowerCase().replace(/[%_\\]/g, (m) => `\\${m}`)}%`;
  const rows = await sql<
    {
      id: string;
      email: string;
      name: string;
      is_platform_admin: boolean;
      suspended_at: Date | null;
      created_at: Date;
      last_seen_at: Date | null;
      sessions: number;
      workspace_id: string | null;
      workspace_name: string | null;
      sub_status: string | null;
    }[]
  >`
    select u.id, u.email, u.name, u.is_platform_admin, u.suspended_at, u.created_at, u.last_seen_at,
           (select count(*)::int from sessions s where s.user_id = u.id and s.expires_at > now()) as sessions,
           w.id as workspace_id, w.name as workspace_name, sub.status as sub_status
      from users u
      left join lateral (select workspace_id from workspace_members m where m.user_id = u.id order by m.created_at limit 1) m on true
      left join workspaces w on w.id = m.workspace_id
      left join subscriptions sub on sub.workspace_id = w.id
     where ${q.trim() ? sql`(lower(u.email) like ${like} or lower(u.name) like ${like} or lower(w.name) like ${like})` : sql`true`}
     order by u.created_at desc
     limit ${limit}`;
  return rows.map((r) => ({
    id: r.id,
    email: r.email,
    name: r.name,
    isAdmin: r.is_platform_admin,
    suspended: Boolean(r.suspended_at),
    createdAt: r.created_at.toISOString(),
    lastSeenAt: r.last_seen_at?.toISOString() ?? null,
    sessions: r.sessions,
    workspace: r.workspace_id ? { id: r.workspace_id, name: r.workspace_name ?? "", status: r.sub_status } : null,
  }));
}

// Workspaces ----------------------------------------------------------------------------

export interface AdminWorkspaceRow {
  id: string;
  name: string;
  createdAt: string;
  members: number;
  industries: string[];
  status: string | null;
  trialEndsAt: string | null;
  periodEnd: string | null;
  shared30: number;
  lastActivity: string | null;
}

export async function listWorkspaces(q = "", limit = 100): Promise<AdminWorkspaceRow[]> {
  const like = `%${q.trim().toLowerCase().replace(/[%_\\]/g, (m) => `\\${m}`)}%`;
  const rows = await sql<
    {
      id: string;
      name: string;
      created_at: Date;
      members: number;
      industries: string[] | null;
      status: string | null;
      trial_ends_at: Date | null;
      current_period_end: Date | null;
      shared30: number;
      last_activity: Date | null;
    }[]
  >`
    select w.id, w.name, w.created_at,
           (select count(*)::int from workspace_members m where m.workspace_id = w.id) as members,
           (select array_agg(n.name order by wn.position) from workspace_niches wn join niches n on n.id = wn.niche_id where wn.workspace_id = w.id) as industries,
           s.status, s.trial_ends_at, s.current_period_end,
           ((select count(*) from drafts d where d.workspace_id = w.id and d.published_at > now() - interval '30 days')
             + (select count(*) from infographics i where i.workspace_id = w.id and i.published_at > now() - interval '30 days'))::int as shared30,
           (select max(u.last_seen_at) from workspace_members m join users u on u.id = m.user_id where m.workspace_id = w.id) as last_activity
      from workspaces w
      left join subscriptions s on s.workspace_id = w.id
     where ${q.trim() ? sql`lower(w.name) like ${like}` : sql`true`}
     order by w.created_at desc
     limit ${limit}`;
  return rows.map((r) => ({
    id: r.id,
    name: r.name,
    createdAt: r.created_at.toISOString(),
    members: r.members,
    industries: r.industries ?? [],
    status: r.status,
    trialEndsAt: r.trial_ends_at?.toISOString() ?? null,
    periodEnd: r.current_period_end?.toISOString() ?? null,
    shared30: r.shared30,
    lastActivity: r.last_activity?.toISOString() ?? null,
  }));
}

export interface AdminWorkspaceDetail extends AdminWorkspaceRow {
  members_: { id: string; email: string; name: string; role: string; suspended: boolean; lastSeenAt: string | null }[];
  counts: { drafts: number; infographics: number; saved: number; plans: number; aiToday: number; voiceToday: number };
  accounts: { id: string; platform: Platform; name: string; handle: string; status: string; lastError: string | null; createdAt: string }[];
  posts: { id: string; platform: Platform; status: string; error: string | null; remoteUrl: string | null; createdAt: string }[];
  payments: { id: string; kind: string; amount: number | null; receivedAt: string }[];
}

export async function workspaceDetail(id: string): Promise<AdminWorkspaceDetail | null> {
  if (!isId(id)) return null;
  const [row] = await listWorkspacesFiltered(sql`w.id = ${id}`);
  if (!row) return null;
  const [members, [counts], accounts, posts, payments] = await Promise.all([
    sql<{ id: string; email: string; name: string; role: string; suspended_at: Date | null; last_seen_at: Date | null }[]>`
      select u.id, u.email, u.name, m.role, u.suspended_at, u.last_seen_at
        from workspace_members m join users u on u.id = m.user_id where m.workspace_id = ${id} order by m.created_at`,
    sql<{ drafts: number; infographics: number; saved: number; plans: number; ai: number; voice: number }[]>`
      select (select count(*) from drafts where workspace_id = ${id})::int as drafts,
             (select count(*) from infographics where workspace_id = ${id})::int as infographics,
             (select count(*) from bookmarks where workspace_id = ${id})::int as saved,
             (select count(*) from scheduled_posts where workspace_id = ${id} and done_at is null)::int as plans,
             (select count(*) from ai_usage where workspace_id = ${id} and created_at > now() - interval '1 day')::int as ai,
             (select coalesce(sum(chars), 0) from voice_usage where workspace_id = ${id} and created_at > now() - interval '1 day')::int as voice`,
    sql<{ id: string; platform: Platform; name: string; handle: string; status: string; last_error: string | null; created_at: Date }[]>`
      select id, platform, name, handle, status, last_error, created_at from social_accounts where workspace_id = ${id} order by created_at`,
    sql<{ id: string; platform: Platform; status: string; error: string | null; remote_url: string | null; created_at: Date }[]>`
      select id, platform, status, error, remote_url, created_at from social_posts where workspace_id = ${id} order by created_at desc limit 20`,
    sql<{ id: string; kind: string; amount: number | null; received_at: Date }[]>`
      select id, kind, amount, received_at from billing_events where workspace_id = ${id} order by received_at desc limit 20`,
  ]);
  return {
    ...row,
    members_: members.map((m) => ({ id: m.id, email: m.email, name: m.name, role: m.role, suspended: Boolean(m.suspended_at), lastSeenAt: m.last_seen_at?.toISOString() ?? null })),
    counts: { drafts: counts.drafts, infographics: counts.infographics, saved: counts.saved, plans: counts.plans, aiToday: counts.ai, voiceToday: counts.voice },
    accounts: accounts.map((a) => ({ id: a.id, platform: a.platform, name: a.name, handle: a.handle, status: a.status, lastError: a.last_error, createdAt: a.created_at.toISOString() })),
    posts: posts.map((p) => ({ id: p.id, platform: p.platform, status: p.status, error: p.error, remoteUrl: p.remote_url, createdAt: p.created_at.toISOString() })),
    payments: payments.map((p) => ({ id: p.id, kind: p.kind, amount: p.amount, receivedAt: p.received_at.toISOString() })),
  };
}

async function listWorkspacesFiltered(where: ReturnType<typeof sql>) {
  const rows = await sql<
    { id: string; name: string; created_at: Date; members: number; industries: string[] | null; status: string | null; trial_ends_at: Date | null; current_period_end: Date | null; shared30: number; last_activity: Date | null }[]
  >`
    select w.id, w.name, w.created_at,
           (select count(*)::int from workspace_members m where m.workspace_id = w.id) as members,
           (select array_agg(n.name order by wn.position) from workspace_niches wn join niches n on n.id = wn.niche_id where wn.workspace_id = w.id) as industries,
           s.status, s.trial_ends_at, s.current_period_end,
           ((select count(*) from drafts d where d.workspace_id = w.id and d.published_at > now() - interval '30 days')
             + (select count(*) from infographics i where i.workspace_id = w.id and i.published_at > now() - interval '30 days'))::int as shared30,
           (select max(u.last_seen_at) from workspace_members m join users u on u.id = m.user_id where m.workspace_id = w.id) as last_activity
      from workspaces w left join subscriptions s on s.workspace_id = w.id
     where ${where}`;
  return rows.map((r) => ({
    id: r.id,
    name: r.name,
    createdAt: r.created_at.toISOString(),
    members: r.members,
    industries: r.industries ?? [],
    status: r.status,
    trialEndsAt: r.trial_ends_at?.toISOString() ?? null,
    periodEnd: r.current_period_end?.toISOString() ?? null,
    shared30: r.shared30,
    lastActivity: r.last_activity?.toISOString() ?? null,
  }));
}

// Posting health ---------------------------------------------------------------------

export async function postingHealth() {
  const [byPlatform, failures, expired, ownApps] = await Promise.all([
    sql<{ platform: Platform; published: number; failed: number; waiting: number }[]>`
      select platform,
             count(*) filter (where status = 'published')::int as published,
             count(*) filter (where status = 'failed')::int as failed,
             count(*) filter (where status in ('queued', 'processing'))::int as waiting
        from social_posts where created_at > now() - interval '7 days' group by platform order by platform`,
    sql<{ id: string; platform: Platform; error: string | null; created_at: Date; workspace_id: string; workspace_name: string }[]>`
      select p.id, p.platform, p.error, p.created_at, w.id as workspace_id, w.name as workspace_name
        from social_posts p join workspaces w on w.id = p.workspace_id
       where p.status = 'failed' order by p.created_at desc limit 30`,
    sql<{ id: string; platform: Platform; name: string; last_error: string | null; workspace_id: string; workspace_name: string }[]>`
      select a.id, a.platform, a.name, a.last_error, w.id as workspace_id, w.name as workspace_name
        from social_accounts a join workspaces w on w.id = a.workspace_id where a.status = 'expired' order by a.updated_at desc limit 30`,
    sql<{ platform: Platform; n: number }[]>`select platform, count(*)::int as n from social_apps group by platform`,
  ]);
  return {
    byPlatform,
    ownApps,
    failures: failures.map((f) => ({ ...f, createdAt: f.created_at.toISOString() })),
    expired,
  };
}

// Actions ----------------------------------------------------------------------------

export async function logAction(adminId: string, action: string, targetType: string, targetId: string, detail: Record<string, unknown> = {}) {
  await sql`insert into admin_actions (admin_id, action, target_type, target_id, detail) values (${adminId}, ${action}, ${targetType}, ${targetId}, ${jsonb(detail)})`;
}

export async function recentActions(limit = 20) {
  const rows = await sql<{ id: number; action: string; target_type: string; target_id: string; detail: Record<string, unknown>; created_at: Date; admin_email: string | null }[]>`
    select a.id, a.action, a.target_type, a.target_id, a.detail, a.created_at, u.email as admin_email
      from admin_actions a left join users u on u.id = a.admin_id order by a.created_at desc limit ${limit}`;
  return rows.map((r) => ({ ...r, createdAt: r.created_at.toISOString() }));
}

/** Suspends an account: it's signed out everywhere and can't sign in. Admins can't be suspended here. */
export async function suspendUser(adminId: string, userId: string, reason: string): Promise<void> {
  if (!isId(userId)) throw new AdminActionError("Unknown account.");
  if (userId === adminId) throw new AdminActionError("You can't suspend yourself.");
  const [u] = await sql<{ is_platform_admin: boolean; email: string }[]>`select is_platform_admin, email from users where id = ${userId}`;
  if (!u) throw new AdminActionError("Unknown account.");
  if (u.is_platform_admin) throw new AdminActionError("Admins can't be suspended from the dashboard.");
  await sql.begin(async (tx) => {
    await tx`update users set suspended_at = coalesce(suspended_at, now()) where id = ${userId}`;
    await tx`delete from sessions where user_id = ${userId}`;
    await tx`delete from push_subscriptions where user_id = ${userId}`;
  });
  await logAction(adminId, "suspend_user", "user", userId, { email: u.email, reason: reason.slice(0, 300) });
}

export async function restoreUser(adminId: string, userId: string): Promise<void> {
  if (!isId(userId)) throw new AdminActionError("Unknown account.");
  const rows = await sql<{ email: string }[]>`update users set suspended_at = null where id = ${userId} returning email`;
  if (!rows.length) throw new AdminActionError("Unknown account.");
  await logAction(adminId, "restore_user", "user", userId, { email: rows[0].email });
}

export async function signOutEverywhere(adminId: string, userId: string): Promise<number> {
  if (!isId(userId)) throw new AdminActionError("Unknown account.");
  const rows = await sql`delete from sessions where user_id = ${userId} returning token_hash`;
  await logAction(adminId, "sign_out_user", "user", userId, { sessions: rows.length });
  return rows.length;
}

/** Adds days to a workspace's trial, from today if it already ended. */
export async function extendTrial(adminId: string, workspaceId: string, days: number): Promise<string> {
  if (!isId(workspaceId)) throw new AdminActionError("Unknown workspace.");
  if (!Number.isInteger(days) || days < 1 || days > 90) throw new AdminActionError("Extend by 1 to 90 days.");
  const [w] = await sql<{ name: string }[]>`select name from workspaces where id = ${workspaceId}`;
  if (!w) throw new AdminActionError("Unknown workspace.");
  const rows = await sql<{ trial_ends_at: Date }[]>`
    insert into subscriptions (workspace_id, trial_ends_at) values (${workspaceId}, now() + make_interval(days => ${days}))
    on conflict (workspace_id) do update
      set trial_ends_at = greatest(subscriptions.trial_ends_at, now()) + make_interval(days => ${days}), updated_at = now()
    returning trial_ends_at`;
  await logAction(adminId, "extend_trial", "workspace", workspaceId, { days, name: w.name, until: rows[0].trial_ends_at.toISOString() });
  return rows[0].trial_ends_at.toISOString();
}
