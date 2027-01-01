import { PLATFORMS, PLATFORM_SHORT, type Platform, type PlatformStatus } from "@/lib/social";
import { sql } from "../db";
import { hasSecretKey, open, seal } from "../secret-box";
import type { WorkspaceContext } from "../workspace";
import { PROVIDERS } from "./index";
import { publicOrigin } from "./instagram";
import type { AppCreds } from "./types";

/**
 * A workspace can post through its own YouTube, TikTok or Instagram app instead of Syntra's.
 * Its own keys win when set; Syntra's keys from the environment are the fallback.
 */

export class AppKeysError extends Error {}

interface AppRow {
  platform: Platform;
  client_id: string;
  client_secret: Buffer;
  updated_at: Date;
}

// What each platform's IDs look like, to catch a key pasted into the wrong box.
const ID_SHAPE: Record<Platform, { re: RegExp; hint: string }> = {
  youtube: { re: /^[0-9]+-[a-z0-9]+\.apps\.googleusercontent\.com$/, hint: "A Google client ID ends in .apps.googleusercontent.com." },
  tiktok: { re: /^[A-Za-z0-9]{8,64}$/, hint: "A TikTok client key is letters and numbers only." },
  instagram: { re: /^[0-9]{6,30}$/, hint: "An Instagram app ID is a number. Use the Instagram app ID, not the Facebook one." },
};

async function ownRow(workspaceId: string, platform: Platform): Promise<AppRow | null> {
  const [row] = await sql<AppRow[]>`
    select platform, client_id, client_secret, updated_at from social_apps where workspace_id = ${workspaceId} and platform = ${platform}`;
  return row ?? null;
}

/** The keys to connect a new account with: the workspace's own, else Syntra's. */
export async function appFor(workspaceId: string, platform: Platform): Promise<{ creds: AppCreds; own: boolean } | null> {
  if (!hasSecretKey()) return null;
  if (platform === "instagram" && !publicOrigin()) return null;
  const own = await ownRow(workspaceId, platform);
  if (own) return { creds: { id: own.client_id, secret: open(own.client_secret) }, own: true };
  const env = PROVIDERS[platform].envCreds();
  return env ? { creds: env, own: false } : null;
}

/** The keys an account was connected with, which are the only ones that can refresh its token. */
export async function credsForAccount(account: { workspace_id: string; platform: Platform; own_app: boolean }): Promise<AppCreds | null> {
  if (!account.own_app) return PROVIDERS[account.platform].envCreds();
  const own = await ownRow(account.workspace_id, account.platform);
  return own ? { id: own.client_id, secret: open(own.client_secret) } : null;
}

/** What the settings page and the Studio need to know, with no secrets in it. */
export async function platformStatus(workspaceId: string): Promise<Record<Platform, PlatformStatus>> {
  const keyReady = hasSecretKey();
  const rows = await sql<{ platform: Platform; client_id: string; updated_at: Date }[]>`
    select platform, client_id, updated_at from social_apps where workspace_id = ${workspaceId}`;
  return Object.fromEntries(
    PLATFORMS.map((p) => {
      const own = rows.find((r) => r.platform === p);
      const envReady = PROVIDERS[p].envCreds() !== null;
      const needsOrigin = p === "instagram" && !publicOrigin();
      const missing = !keyReady
        ? "Set SOCIAL_TOKEN_KEY on the server first."
        : needsOrigin
          ? "Set APP_URL to the site's public https address: Instagram fetches the file from it."
          : !own && !envReady
            ? `Syntra's ${PLATFORM_SHORT[p]} app isn't set up. Add your own app's keys below to connect.`
            : "";
      return [
        p,
        {
          ready: !missing,
          missing,
          envReady,
          own: own ? { clientId: own.client_id, updatedAt: own.updated_at.toISOString() } : null,
        } satisfies PlatformStatus,
      ];
    }),
  ) as Record<Platform, PlatformStatus>;
}

function requireOwner(ctx: WorkspaceContext) {
  if (ctx.workspace.role !== "owner") throw new AppKeysError("Only the workspace owner can change app keys.");
  if (!hasSecretKey()) throw new AppKeysError("The server can't store keys safely yet: SOCIAL_TOKEN_KEY isn't set.");
}

/** Accounts connected through keys that no longer exist can't refresh; ask for a reconnect. */
async function expireOwnAccounts(workspaceId: string, platform: Platform, message: string) {
  await sql`
    update social_accounts set status = 'expired', last_error = ${message}, updated_at = now()
     where workspace_id = ${workspaceId} and platform = ${platform} and own_app and status = 'active'`;
}

/** Saves the workspace's own keys. A blank secret keeps the saved one when the client ID is unchanged. */
export async function saveOwnApp(ctx: WorkspaceContext, platform: Platform, input: { clientId?: unknown; clientSecret?: unknown }): Promise<void> {
  requireOwner(ctx);
  const clientId = typeof input.clientId === "string" ? input.clientId.trim() : "";
  const secret = typeof input.clientSecret === "string" ? input.clientSecret.trim() : "";
  if (!clientId) throw new AppKeysError("Enter the client ID.");
  if (!ID_SHAPE[platform].re.test(clientId)) throw new AppKeysError(`That doesn't look right. ${ID_SHAPE[platform].hint}`);
  if (secret && (secret.length < 8 || secret.length > 300 || /\s/.test(secret))) throw new AppKeysError("That secret doesn't look right. Copy it again without spaces.");

  const current = await ownRow(ctx.workspace.id, platform);
  const changed = !current || current.client_id !== clientId;
  if (!secret && changed) throw new AppKeysError("Enter the client secret too.");
  if (!secret && !changed) return;

  await sql`
    insert into social_apps (workspace_id, platform, client_id, client_secret, updated_by)
    values (${ctx.workspace.id}, ${platform}, ${clientId}, ${seal(secret)}, ${ctx.user.id})
    on conflict (workspace_id, platform) do update set
      client_id = excluded.client_id, client_secret = excluded.client_secret,
      updated_by = excluded.updated_by, updated_at = now()`;
  // Tokens belong to the app that issued them: a different app can't refresh them.
  if (changed && current) await expireOwnAccounts(ctx.workspace.id, platform, "Your app's keys changed. Connect the account again.");
}

export async function removeOwnApp(ctx: WorkspaceContext, platform: Platform): Promise<boolean> {
  requireOwner(ctx);
  const rows = await sql`delete from social_apps where workspace_id = ${ctx.workspace.id} and platform = ${platform} returning platform`;
  if (rows.length) await expireOwnAccounts(ctx.workspace.id, platform, "Your own app was removed. Connect the account again.");
  return rows.length > 0;
}
