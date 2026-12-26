import { sql } from "./db";
import type { WorkspaceContext } from "./workspace";

export const ASSET_TYPES = ["image/webp", "image/png", "image/jpeg"] as const;
export type AssetType = (typeof ASSET_TYPES)[number];
export const MAX_ASSET_BYTES = 4_000_000;
export class AssetLimitError extends Error {}
export const WORKSPACE_ASSET_BYTES = 100_000_000;
export const ASSET_UPLOADS_PER_HOUR = 60;

/** Keep a seven-day grace period for uploaded images in unsaved or open editors. */
export async function cleanupUnusedAssets(workspaceId: string): Promise<void> {
  await sql`
    delete from assets a where a.workspace_id = ${workspaceId}
      and a.created_at < now() - interval '7 days'
      and not exists (
        select 1 from drafts d where d.workspace_id = a.workspace_id
          and (d.design->'background'->>'assetId' = a.id::text
               or exists (select 1 from jsonb_array_elements(coalesce(d.design->'images', '[]'::jsonb)) i
                          where i->>'assetId' = a.id::text)))`;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Checks the file really is the image type it claims, by its first bytes. */
export function sniffImageType(bytes: Uint8Array): AssetType | null {
  if (bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) return "image/png";
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "image/jpeg";
  const ascii = (from: number, to: number) => String.fromCharCode(...bytes.slice(from, to));
  if (ascii(0, 4) === "RIFF" && ascii(8, 12) === "WEBP") return "image/webp";
  return null;
}

export async function saveAsset(
  ctx: WorkspaceContext,
  input: { bytes: Uint8Array; mime: AssetType; width: number; height: number },
): Promise<string> {
  if (!input.bytes.length || input.bytes.length > MAX_ASSET_BYTES) throw new AssetLimitError("That image is too large.");
  return sql.begin(async (tx) => {
    // Serialize uploads to this workspace, including from different web processes.
    await tx`select id from workspaces where id = ${ctx.workspace.id} for update`;
    const [usage] = await tx<{ bytes: number; recent: number }[]>`
      select coalesce(sum(octet_length(bytes)), 0)::bigint as bytes,
             count(*) filter (where created_at > now() - interval '1 hour')::int as recent
        from assets where workspace_id = ${ctx.workspace.id}`;
    if (Number(usage.bytes) + input.bytes.length > WORKSPACE_ASSET_BYTES) {
      throw new AssetLimitError("Your workspace has reached its 100 MB image storage limit.");
    }
    if (usage.recent >= ASSET_UPLOADS_PER_HOUR) throw new AssetLimitError("Too many image uploads. Try again in an hour.");
    const [row] = await tx<{ id: string }[]>`
      insert into assets (workspace_id, created_by, mime, bytes, width, height)
      values (${ctx.workspace.id}, ${ctx.user.id}, ${input.mime}, ${Buffer.from(input.bytes)}, ${input.width}, ${input.height})
      returning id`;
    return row.id;
  });
}

export async function getAsset(workspaceId: string, id: string): Promise<{ mime: string; bytes: Buffer } | null> {
  if (!UUID.test(id)) return null;
  const [row] = await sql<{ mime: string; bytes: Buffer }[]>`
    select mime, bytes from assets where id = ${id} and workspace_id = ${workspaceId}`;
  return row ?? null;
}

/** The ids, out of those given, that belong to this workspace. */
export async function ownedAssetIds(workspaceId: string, ids: string[]): Promise<Set<string>> {
  const valid = ids.filter((id) => UUID.test(id));
  if (!valid.length) return new Set();
  const rows = await sql<{ id: string }[]>`
    select id from assets where workspace_id = ${workspaceId} and id = any(${valid}::uuid[])`;
  return new Set(rows.map((r) => r.id));
}
