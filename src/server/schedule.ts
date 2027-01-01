import { checkDueAt, MAX_NOTE, MAX_OPEN_PLANS, normalizeChannel, type Plan, type PlanKind } from "@/lib/schedule";
import { sql } from "./db";
import { pushToUsers } from "./push";
import type { WorkspaceContext } from "./workspace";

export class PlanError extends Error {}

interface Row {
  id: string;
  kind: PlanKind;
  draft_id: string | null;
  infographic_id: string | null;
  title: string | null;
  due_at: Date;
  channel: string;
  note: string;
  reminded_at: Date | null;
  done_at: Date | null;
}

const toPlan = (r: Row): Plan => ({
  id: r.id,
  kind: r.kind,
  itemId: (r.draft_id ?? r.infographic_id)!,
  title: r.title || (r.kind === "draft" ? "Untitled post" : "Untitled infographic"),
  dueAt: r.due_at.toISOString(),
  channel: normalizeChannel(r.channel),
  note: r.note,
  remindedAt: r.reminded_at?.toISOString() ?? null,
  doneAt: r.done_at?.toISOString() ?? null,
});

const isId = (id: unknown): id is string => typeof id === "string" && /^[0-9a-f-]{36}$/i.test(id);

const select = () => sql`
  select p.id, p.kind, p.draft_id, p.infographic_id, coalesce(d.title, i.title) as title,
         p.due_at, p.channel, p.note, p.reminded_at, p.done_at
    from scheduled_posts p
    left join drafts d on d.id = p.draft_id
    left join infographics i on i.id = p.infographic_id`;

/** Open plans, soonest first, plus ones finished in the last week. */
export async function listPlans(workspaceId: string): Promise<Plan[]> {
  const rows = await sql<Row[]>`
    ${select()}
    where p.workspace_id = ${workspaceId}
      and (p.done_at is null or p.done_at > now() - interval '7 days')
    order by (p.done_at is not null), p.due_at
    limit 300`;
  return rows.map(toPlan);
}

/** Open plans for one post or infographic. */
export async function plansFor(workspaceId: string, kind: PlanKind, itemId: string): Promise<Plan[]> {
  if (!isId(itemId)) return [];
  const rows = await sql<Row[]>`
    ${select()}
    where p.workspace_id = ${workspaceId} and p.done_at is null
      and ${kind === "draft" ? sql`p.draft_id = ${itemId}` : sql`p.infographic_id = ${itemId}`}
    order by p.due_at`;
  return rows.map(toPlan);
}

/** Plans whose time has come and that nobody marked done, for the in-app reminder. */
export async function duePlans(workspaceId: string): Promise<Plan[]> {
  const rows = await sql<Row[]>`
    ${select()}
    where p.workspace_id = ${workspaceId} and p.done_at is null and p.due_at <= now()
      and p.due_at > now() - interval '14 days'
    order by p.due_at
    limit 20`;
  return rows.map(toPlan);
}

/** What the service worker shows after a push: this person's reminders from the last day. */
export async function recentRemindersFor(userId: string): Promise<(Plan & { workspaceId: string })[]> {
  const rows = await sql<(Row & { workspace_id: string })[]>`
    select p.id, p.kind, p.draft_id, p.infographic_id, coalesce(d.title, i.title) as title,
           p.due_at, p.channel, p.note, p.reminded_at, p.done_at, p.workspace_id
      from scheduled_posts p
      join workspace_members m on m.workspace_id = p.workspace_id and m.user_id = ${userId}
      left join drafts d on d.id = p.draft_id
      left join infographics i on i.id = p.infographic_id
     where p.created_by = ${userId} and p.done_at is null and p.reminded_at > now() - interval '1 day'
     order by p.due_at desc
     limit 5`;
  return rows.map((r) => ({ ...toPlan(r), workspaceId: r.workspace_id }));
}

interface PlanInput {
  dueAt?: unknown;
  channel?: unknown;
  note?: unknown;
}

function readInput(input: PlanInput, now: Date) {
  const dueAt = new Date(typeof input.dueAt === "string" ? input.dueAt : NaN);
  const problem = checkDueAt(dueAt, now);
  if (problem) throw new PlanError(problem);
  const note = typeof input.note === "string" ? input.note.trim().slice(0, MAX_NOTE) : "";
  return { dueAt, channel: normalizeChannel(input.channel), note };
}

export async function createPlan(ctx: WorkspaceContext, input: PlanInput & { kind?: unknown; itemId?: unknown }): Promise<Plan> {
  const kind = input.kind === "infographic" ? "infographic" : input.kind === "draft" ? "draft" : null;
  if (!kind || !isId(input.itemId)) throw new PlanError("Save the post first, then plan it.");
  const { dueAt, channel, note } = readInput(input, new Date());
  const itemId = input.itemId;
  return sql.begin(async (tx) => {
    // One plan at a time per workspace, so the open-plan cap holds.
    await tx`select pg_advisory_xact_lock(782619303, hashtext(${ctx.workspace.id}))`;
    const owned =
      kind === "draft"
        ? await tx`select 1 from drafts where id = ${itemId} and workspace_id = ${ctx.workspace.id}`
        : await tx`select 1 from infographics where id = ${itemId} and workspace_id = ${ctx.workspace.id}`;
    if (!owned.length) throw new PlanError("That post wasn't found. Save it and try again.");
    const [{ n }] = await tx<{ n: number }[]>`
      select count(*)::int as n from scheduled_posts where workspace_id = ${ctx.workspace.id} and done_at is null`;
    if (n >= MAX_OPEN_PLANS) throw new PlanError(`You have ${MAX_OPEN_PLANS} planned posts. Finish or remove some first.`);
    const [row] = await tx<{ id: string }[]>`
      insert into scheduled_posts (workspace_id, created_by, kind, draft_id, infographic_id, due_at, channel, note)
      values (${ctx.workspace.id}, ${ctx.user.id}, ${kind},
              ${kind === "draft" ? itemId : null}, ${kind === "infographic" ? itemId : null},
              ${dueAt}, ${channel}, ${note})
      returning id`;
    const [plan] = await tx<Row[]>`${select()} where p.id = ${row.id}`;
    return toPlan(plan);
  });
}

export async function getPlan(workspaceId: string, id: string): Promise<Plan | null> {
  if (!isId(id)) return null;
  const [row] = await sql<Row[]>`${select()} where p.id = ${id} and p.workspace_id = ${workspaceId}`;
  return row ? toPlan(row) : null;
}

/** Moves a plan or marks it done. A new time clears the reminder so it fires again. */
export async function updatePlan(ctx: WorkspaceContext, id: string, input: PlanInput & { done?: unknown }): Promise<Plan | null> {
  if (!isId(id)) return null;
  if (input.done === true || input.done === false) {
    const rows = await sql`
      update scheduled_posts set done_at = ${input.done ? sql`coalesce(done_at, now())` : null}, updated_at = now()
       where id = ${id} and workspace_id = ${ctx.workspace.id} returning id`;
    return rows.length ? getPlan(ctx.workspace.id, id) : null;
  }
  const { dueAt, channel, note } = readInput(input, new Date());
  const rows = await sql`
    update scheduled_posts
       set due_at = ${dueAt}, channel = ${channel}, note = ${note}, reminded_at = null, done_at = null, updated_at = now()
     where id = ${id} and workspace_id = ${ctx.workspace.id} returning id`;
  return rows.length ? getPlan(ctx.workspace.id, id) : null;
}

export async function deletePlan(ctx: WorkspaceContext, id: string): Promise<boolean> {
  if (!isId(id)) return false;
  const rows = await sql`delete from scheduled_posts where id = ${id} and workspace_id = ${ctx.workspace.id} returning id`;
  return rows.length > 0;
}

/**
 * Called when a post or infographic is shared. Finishes the plan the person was reminded
 * about: the one named in the link they opened, else the earliest open plan due within two
 * hours. Later plans for the same item (another channel, another day) stay open.
 */
export async function completePlanOnShare(ctx: WorkspaceContext, kind: PlanKind, itemId: string, planId?: string | null): Promise<string | null> {
  if (!isId(itemId)) return null;
  const match = kind === "draft" ? sql`draft_id = ${itemId}` : sql`infographic_id = ${itemId}`;
  const rows = await sql<{ id: string }[]>`
    update scheduled_posts set done_at = now(), updated_at = now()
     where id = (
       select id from scheduled_posts
        where workspace_id = ${ctx.workspace.id} and done_at is null and ${match}
          and ${isId(planId) ? sql`id = ${planId}` : sql`due_at <= now() + interval '2 hours'`}
        order by due_at limit 1)
    returning id`;
  return rows[0]?.id ?? null;
}

/**
 * Sends reminders for plans whose time has come. Each plan is claimed before its push goes
 * out, so overlapping runs (worker, inline scheduler, cron) remind once.
 */
export async function runDueReminders(): Promise<{ reminded: number; sent: number; failed: number }> {
  const claimed = await sql<{ created_by: string | null; fresh: boolean }[]>`
    update scheduled_posts set reminded_at = now()
     where id in (
       select id from scheduled_posts
        where reminded_at is null and done_at is null and due_at <= now()
        order by due_at
        limit 500
        for update skip locked)
    returning created_by, due_at > now() - interval '1 day' as fresh`;
  // Plans that fell due long ago (no scheduler was running) are marked, not pushed.
  const users = [...new Set(claimed.filter((r) => r.fresh).map((r) => r.created_by).filter((u): u is string => Boolean(u)))];
  const { sent, failed } = await pushToUsers(users);
  return { reminded: claimed.length, sent, failed };
}
