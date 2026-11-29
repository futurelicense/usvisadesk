import { sql } from "./db";
import type { WorkspaceContext } from "./workspace";

export const ASSET_TYPES = ["image/webp", "image/png", "image/jpeg"] as const;
export type AssetType = (typeof ASSET_TYPES)[number];
export const MAX_ASSET_BYTES = 4_000_000;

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
  const [row] = await sql<{ id: string }[]>`
    insert into assets (workspace_id, created_by, mime, bytes, width, height)
    values (${ctx.workspace.id}, ${ctx.user.id}, ${input.mime}, ${Buffer.from(input.bytes)}, ${input.width}, ${input.height})
    returning id`;
  return row.id;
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
