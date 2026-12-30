import { normalizeSpec, type InfoSpec } from "@/lib/infographic";
import { jsonb, sql } from "./db";
import type { WorkspaceContext } from "./workspace";

export interface InfographicRecord {
  id: string;
  updateId: string | null;
  title: string;
  spec: InfoSpec;
  publishedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

interface Row {
  id: string;
  update_id: string | null;
  title: string;
  spec: unknown;
  published_at: Date | null;
  created_at: Date;
  updated_at: Date;
}

const toRecord = (r: Row): InfographicRecord => ({
  id: r.id,
  updateId: r.update_id,
  title: r.title,
  spec: normalizeSpec(r.spec),
  publishedAt: r.published_at?.toISOString() ?? null,
  createdAt: r.created_at.toISOString(),
  updatedAt: r.updated_at.toISOString(),
});

// The Library shows the words the infographic leads with: a stat's text, or the other templates' title.
const titleOf = (spec: InfoSpec) =>
  ((spec.template === "stat" ? spec.stat.label || spec.title : spec.title || spec.stat.label) || spec.heading || "Untitled infographic").slice(0, 140);
const isId = (id: string) => /^[0-9a-f-]{36}$/i.test(id);

export async function listInfographics(workspaceId: string): Promise<InfographicRecord[]> {
  const rows = await sql<Row[]>`
    select id, update_id, title, spec, published_at, created_at, updated_at
      from infographics where workspace_id = ${workspaceId} order by updated_at desc limit 200`;
  return rows.map(toRecord);
}

export async function getInfographic(workspaceId: string, id: string): Promise<InfographicRecord | null> {
  if (!isId(id)) return null;
  const [row] = await sql<Row[]>`
    select id, update_id, title, spec, published_at, created_at, updated_at
      from infographics where id = ${id} and workspace_id = ${workspaceId}`;
  return row ? toRecord(row) : null;
}

export async function createInfographic(ctx: WorkspaceContext, input: { spec: unknown; updateId?: string | null }): Promise<InfographicRecord> {
  const spec = normalizeSpec(input.spec);
  let updateId: string | null = null;
  if (input.updateId) {
    const [u] = await sql<{ id: string }[]>`select id from updates where id = ${input.updateId}`;
    updateId = u?.id ?? null;
  }
  const [row] = await sql<Row[]>`
    insert into infographics (workspace_id, created_by, update_id, title, spec)
    values (${ctx.workspace.id}, ${ctx.user.id}, ${updateId}, ${titleOf(spec)}, ${jsonb(spec)})
    returning id, update_id, title, spec, published_at, created_at, updated_at`;
  return toRecord(row);
}

export async function saveInfographic(ctx: WorkspaceContext, id: string, input: unknown): Promise<InfographicRecord | null> {
  if (!isId(id)) return null;
  const spec = normalizeSpec(input);
  const [row] = await sql<Row[]>`
    update infographics set spec = ${jsonb(spec)}, title = ${titleOf(spec)}, updated_at = now()
     where id = ${id} and workspace_id = ${ctx.workspace.id}
    returning id, update_id, title, spec, published_at, created_at, updated_at`;
  return row ? toRecord(row) : null;
}

export async function deleteInfographic(ctx: WorkspaceContext, id: string): Promise<boolean> {
  if (!isId(id)) return false;
  const rows = await sql`delete from infographics where id = ${id} and workspace_id = ${ctx.workspace.id} returning id`;
  return rows.length > 0;
}

/** Marks a post or infographic as published (downloaded or shared). The first time sticks. */
/** Marks a post or infographic shared. Returns null when it isn't this workspace's, and whether this was the first share. */
export async function markPublished(ctx: WorkspaceContext, kind: "draft" | "infographic", id: string): Promise<{ first: boolean } | null> {
  if (!isId(id)) return null;
  const rows =
    kind === "draft"
      ? await sql<{ first: boolean }[]>`
          update drafts d set published_at = coalesce(d.published_at, now())
            from (select id, published_at is null as first from drafts where id = ${id} and workspace_id = ${ctx.workspace.id} for update) old
           where d.id = old.id returning old.first`
      : await sql<{ first: boolean }[]>`
          update infographics i set published_at = coalesce(i.published_at, now())
            from (select id, published_at is null as first from infographics where id = ${id} and workspace_id = ${ctx.workspace.id} for update) old
           where i.id = old.id returning old.first`;
  return rows[0] ? { first: rows[0].first } : null;
}
