import { redirect } from "next/navigation";
import { cache } from "react";
import { normalizeBrand, normalizeDesign } from "@/lib/studio/design";
import { DEFAULT_BRAND } from "@/lib/studio/draft";
import type { Brand, Design } from "@/lib/studio/types";
import { getCurrentUser, requireUser, type User } from "./auth";
import { ownedAssetIds } from "./assets";
import { jsonb, sql } from "./db";
import { getNiche, nicheSources, type Niche } from "./feed";

/**
 * Workspace data access. Every function here takes the workspace from the signed-in member
 * (requireWorkspace / workspaceForUser) and filters by it, so one workspace can never read
 * or change another's drafts, bookmarks, follows, or brand.
 */

export interface Workspace {
  id: string;
  name: string;
  nicheId: string;
  brand: Brand;
  role: "owner" | "member";
}

export interface WorkspaceContext {
  user: User;
  workspace: Workspace;
  niche: Niche;
}

export async function workspaceForUser(userId: string): Promise<Workspace | null> {
  const [row] = await sql<{ id: string; name: string; niche_id: string; brand: unknown; role: "owner" | "member" }[]>`
    select w.id, w.name, w.niche_id, w.brand, m.role
      from workspace_members m join workspaces w on w.id = m.workspace_id
     where m.user_id = ${userId}
     order by m.created_at
     limit 1`;
  if (!row) return null;
  return { id: row.id, name: row.name, nicheId: row.niche_id, brand: normalizeBrand(row.brand), role: row.role };
}

/** For pages: signed-in member with a workspace, or a redirect to sign in or set one up. */
export const requireWorkspace = cache(async (next?: string): Promise<WorkspaceContext> => {
  const user = await requireUser(next);
  const workspace = await workspaceForUser(user.id);
  if (!workspace) redirect(next ? `/onboarding?next=${encodeURIComponent(next)}` : "/onboarding");
  const niche = await getNiche(workspace.nicheId);
  if (!niche) throw new Error("The workspace's niche is missing.");
  return { user, workspace, niche };
});

/** For API routes: the same check, returning null instead of redirecting. */
export async function apiWorkspace(): Promise<WorkspaceContext | null> {
  const user = await getCurrentUser();
  if (!user) return null;
  const workspace = await workspaceForUser(user.id);
  if (!workspace) return null;
  const niche = await getNiche(workspace.nicheId);
  return niche ? { user, workspace, niche } : null;
}

export async function createWorkspace(
  user: User,
  input: {
    name: string;
    nicheId: string;
    sourceIds: string[];
    brand: Brand;
    /** Also follow the industry's default reference links. Off when the caller listed them itself. */
    includeDefaultReferences?: boolean;
  },
): Promise<string> {
  const approved = await nicheSources(input.nicheId);
  const allowed = new Set(approved.map((s) => s.id));
  const references =
    input.includeDefaultReferences === false
      ? []
      : approved.filter((s) => s.connector === "reference" && s.isDefault).map((s) => s.id);
  const follows = [...new Set([...input.sourceIds, ...references])].filter((id) => allowed.has(id));
  return sql.begin(async (tx) => {
    const [ws] = await tx<{ id: string }[]>`
      insert into workspaces (name, niche_id, brand)
      values (${input.name}, ${input.nicheId}, ${jsonb(normalizeBrand(input.brand))})
      returning id`;
    await tx`insert into workspace_members (workspace_id, user_id, role) values (${ws.id}, ${user.id}, 'owner')`;
    if (follows.length) {
      await tx`
        insert into workspace_sources (workspace_id, source_id)
        select ${ws.id}::uuid, id from unnest(${follows}::uuid[]) as id`;
    }
    return ws.id;
  });
}

// Follows ------------------------------------------------------------------

export async function followedSourceIds(workspaceId: string): Promise<string[]> {
  const rows = await sql<{ source_id: string }[]>`select source_id from workspace_sources where workspace_id = ${workspaceId}`;
  return rows.map((r) => r.source_id);
}

/** Replaces the followed sources, keeping only sources approved for the workspace's niche. */
export async function setFollows(ctx: WorkspaceContext, sourceIds: string[]): Promise<void> {
  const allowed = new Set((await nicheSources(ctx.niche.id)).map((s) => s.id));
  const follows = [...new Set(sourceIds)].filter((id) => allowed.has(id));
  await sql.begin(async (tx) => {
    await tx`delete from workspace_sources where workspace_id = ${ctx.workspace.id}`;
    if (follows.length) {
      await tx`
        insert into workspace_sources (workspace_id, source_id)
        select ${ctx.workspace.id}::uuid, id from unnest(${follows}::uuid[]) as id`;
    }
  });
}

export async function updateWorkspace(ctx: WorkspaceContext, input: { name?: string; brand?: Brand }): Promise<void> {
  if (input.name !== undefined) {
    await sql`update workspaces set name = ${input.name}, updated_at = now() where id = ${ctx.workspace.id}`;
  }
  if (input.brand !== undefined) {
    await sql`
      update workspaces set brand = ${jsonb(normalizeBrand(input.brand))}, updated_at = now()
       where id = ${ctx.workspace.id}`;
  }
}

// Bookmarks ----------------------------------------------------------------

export async function bookmarkIds(workspaceId: string): Promise<Set<string>> {
  const rows = await sql<{ update_id: string }[]>`select update_id from bookmarks where workspace_id = ${workspaceId}`;
  return new Set(rows.map((r) => r.update_id));
}

export async function setBookmark(ctx: WorkspaceContext, updateId: string, saved: boolean): Promise<void> {
  if (saved) {
    await sql`
      insert into bookmarks (workspace_id, update_id, created_by)
      select ${ctx.workspace.id}, id, ${ctx.user.id} from updates where id = ${updateId}
      on conflict do nothing`;
  } else {
    await sql`delete from bookmarks where workspace_id = ${ctx.workspace.id} and update_id = ${updateId}`;
  }
}

export async function savedUpdateIds(workspaceId: string): Promise<string[]> {
  const rows = await sql<{ update_id: string }[]>`
    select update_id from bookmarks where workspace_id = ${workspaceId} order by created_at desc`;
  return rows.map((r) => r.update_id);
}

// Drafts -------------------------------------------------------------------

export interface DraftRecord {
  id: string;
  origin: "update" | "original";
  updateId: string | null;
  title: string;
  design: Design;
  verifiedHash: string | null;
  createdAt: string;
  updatedAt: string;
}

interface DraftRow {
  id: string;
  origin: "update" | "original";
  update_id: string | null;
  title: string;
  design: unknown;
  verified_hash: string | null;
  created_at: Date;
  updated_at: Date;
}

const toDraft = (r: DraftRow): DraftRecord => ({
  id: r.id,
  origin: r.origin,
  updateId: r.update_id,
  title: r.title,
  design: normalizeDesign(r.design),
  verifiedHash: r.verified_hash,
  createdAt: r.created_at.toISOString(),
  updatedAt: r.updated_at.toISOString(),
});

const draftTitle = (design: Design) => (design.headline || design.notes || "Untitled post").slice(0, 140);

export async function listDrafts(workspaceId: string): Promise<DraftRecord[]> {
  const rows = await sql<DraftRow[]>`
    select id, origin, update_id, title, design, verified_hash, created_at, updated_at
      from drafts where workspace_id = ${workspaceId} order by updated_at desc limit 200`;
  return rows.map(toDraft);
}

export async function getDraft(workspaceId: string, draftId: string): Promise<DraftRecord | null> {
  if (!/^[0-9a-f-]{36}$/i.test(draftId)) return null;
  const [row] = await sql<DraftRow[]>`
    select id, origin, update_id, title, design, verified_hash, created_at, updated_at
      from drafts where id = ${draftId} and workspace_id = ${workspaceId}`;
  return row ? toDraft(row) : null;
}

export async function latestDraftForUpdate(workspaceId: string, updateId: string): Promise<DraftRecord | null> {
  const [row] = await sql<DraftRow[]>`
    select id, origin, update_id, title, design, verified_hash, created_at, updated_at
      from drafts where workspace_id = ${workspaceId} and update_id = ${updateId}
     order by updated_at desc limit 1`;
  return row ? toDraft(row) : null;
}

/** Drops images the workspace doesn't own, so a draft can't point at another workspace's files. */
async function withOwnedImages(ctx: WorkspaceContext, design: Design): Promise<Design> {
  const ids = [design.background?.assetId, ...design.images.map((i) => i.assetId)].filter((x): x is string => Boolean(x));
  if (!ids.length) return design;
  const owned = await ownedAssetIds(ctx.workspace.id, ids);
  return {
    ...design,
    background: design.background && owned.has(design.background.assetId) ? design.background : undefined,
    images: design.images.filter((i) => owned.has(i.assetId)),
  };
}

/** An industry with a disclaimer requires it: an emptied one is put back. */
function withRequiredDisclaimer(ctx: WorkspaceContext, design: Design): Design {
  const required = ctx.niche.settings.disclaimer;
  return required && !design.disclaimer.trim() ? { ...design, disclaimer: required } : design;
}

export async function createDraft(ctx: WorkspaceContext, input: unknown): Promise<DraftRecord> {
  const design = await withOwnedImages(ctx, withRequiredDisclaimer(ctx, normalizeDesign(input)));
  let updateId: string | null = null;
  if (design.origin === "update") {
    const [u] = await sql<{ id: string }[]>`select id from updates where id = ${design.itemId}`;
    if (!u) throw new DraftError("That update no longer exists.");
    updateId = u.id;
  } else {
    design.itemId = "";
  }
  const [row] = await sql<DraftRow[]>`
    insert into drafts (workspace_id, created_by, origin, update_id, title, design)
    values (${ctx.workspace.id}, ${ctx.user.id}, ${design.origin}, ${updateId}, ${draftTitle(design)}, ${jsonb(design)})
    returning id, origin, update_id, title, design, verified_hash, created_at, updated_at`;
  return toDraft(row);
}

export class DraftError extends Error {}

/** Saves edits. The origin and linked update are fixed when a draft is created. */
export async function saveDraft(ctx: WorkspaceContext, draftId: string, input: unknown): Promise<DraftRecord | null> {
  const existing = await getDraft(ctx.workspace.id, draftId);
  if (!existing) return null;
  const design = await withOwnedImages(ctx, withRequiredDisclaimer(ctx, normalizeDesign(input)));
  design.origin = existing.origin;
  design.itemId = existing.updateId ?? "";
  const [row] = await sql<DraftRow[]>`
    update drafts set design = ${jsonb(design)}, title = ${draftTitle(design)}, updated_at = now()
     where id = ${draftId} and workspace_id = ${ctx.workspace.id}
    returning id, origin, update_id, title, design, verified_hash, created_at, updated_at`;
  return row ? toDraft(row) : null;
}

export async function deleteDraft(ctx: WorkspaceContext, draftId: string): Promise<boolean> {
  if (!/^[0-9a-f-]{36}$/i.test(draftId)) return false;
  const rows = await sql`delete from drafts where id = ${draftId} and workspace_id = ${ctx.workspace.id} returning id`;
  return rows.length > 0;
}

/** Records that the editor checked the saved content against its source. */
export async function markVerified(ctx: WorkspaceContext, draftId: string, fingerprint: string | null): Promise<void> {
  await sql`
    update drafts
       set verified_hash = ${fingerprint}, verified_by = ${fingerprint ? ctx.user.id : null},
           verified_at = ${fingerprint ? new Date() : null}
     where id = ${draftId} and workspace_id = ${ctx.workspace.id}`;
}

export const defaultBrand = (): Brand => ({ ...DEFAULT_BRAND });
