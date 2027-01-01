import { createHash, randomBytes } from "node:crypto";
import { contentFingerprint } from "@/lib/studio/design";
import {
  checkOptions,
  MAX_MEDIA_BYTES,
  MEDIA_PART_BYTES,
  type Platform,
  type PostOptions,
  type SocialAccountView,
  type SocialPostView,
} from "@/lib/social";
import { jsonb, sql } from "../db";
import { markPublished } from "../infographics";
import { completePlanOnShare } from "../schedule";
import { open, seal } from "../secret-box";
import { getDraft, type WorkspaceContext } from "../workspace";
import { SocialApiError } from "./http";
import { credsForAccount } from "./apps";
import { PROVIDERS } from "./index";
import { publicOrigin } from "./instagram";
import type { Profile, Tokens } from "./types";

export class SocialError extends Error {}

const isId = (id: unknown): id is string => typeof id === "string" && /^[0-9a-f-]{36}$/i.test(id);
const expiry = (sec: number | null | undefined) => (sec ? new Date(Date.now() + sec * 1000) : null);

// Accounts ------------------------------------------------------------------------

interface AccountRow {
  id: string;
  workspace_id: string;
  platform: Platform;
  external_id: string;
  name: string;
  handle: string;
  avatar_url: string;
  access_token: Buffer;
  refresh_token: Buffer | null;
  expires_at: Date | null;
  status: "active" | "expired";
  last_error: string | null;
  own_app: boolean;
}

const view = (r: AccountRow): SocialAccountView => ({
  id: r.id,
  platform: r.platform,
  name: r.name,
  handle: r.handle,
  avatarUrl: r.avatar_url,
  status: r.status,
  lastError: r.last_error,
  ownApp: r.own_app,
});

export async function listAccounts(workspaceId: string): Promise<SocialAccountView[]> {
  const rows = await sql<AccountRow[]>`select * from social_accounts where workspace_id = ${workspaceId} order by platform, created_at`;
  return rows.map(view);
}

export async function saveAccount(ctx: WorkspaceContext, platform: Platform, tokens: Tokens, profile: Profile, ownApp = false): Promise<void> {
  if (!profile.externalId) throw new SocialError("The platform didn't say which account this is.");
  await sql`
    insert into social_accounts (workspace_id, platform, external_id, name, handle, avatar_url, access_token, refresh_token,
                                 expires_at, refresh_expires_at, scopes, connected_by, own_app)
    values (${ctx.workspace.id}, ${platform}, ${profile.externalId}, ${profile.name.slice(0, 120)}, ${profile.handle.slice(0, 120)},
            ${profile.avatarUrl.slice(0, 1000)}, ${seal(tokens.accessToken)}, ${tokens.refreshToken ? seal(tokens.refreshToken) : null},
            ${expiry(tokens.expiresIn)}, ${expiry(tokens.refreshExpiresIn)}, ${tokens.scopes ?? ""}, ${ctx.user.id}, ${ownApp})
    on conflict (workspace_id, platform, external_id) do update set
      name = excluded.name, handle = excluded.handle, avatar_url = excluded.avatar_url,
      access_token = excluded.access_token,
      refresh_token = coalesce(excluded.refresh_token, social_accounts.refresh_token),
      expires_at = excluded.expires_at, refresh_expires_at = excluded.refresh_expires_at, scopes = excluded.scopes,
      status = 'active', last_error = null, connected_by = excluded.connected_by, own_app = excluded.own_app, updated_at = now()`;
}

export async function removeAccount(ctx: WorkspaceContext, id: string): Promise<boolean> {
  if (!isId(id)) return false;
  const rows = await sql`delete from social_accounts where id = ${id} and workspace_id = ${ctx.workspace.id} returning id`;
  return rows.length > 0;
}

/** A usable access token, refreshed first when it's close to expiring. */
async function accessToken(row: AccountRow): Promise<string> {
  const provider = PROVIDERS[row.platform];
  const current = open(row.access_token);
  if (row.expires_at && row.expires_at.getTime() - Date.now() > provider.refreshAheadSec * 1000) return current;
  if (!row.expires_at) return current;
  const creds = await credsForAccount(row);
  if (!creds) {
    if (row.expires_at.getTime() > Date.now() + 60_000) return current;
    throw new SocialApiError(
      row.own_app ? "Your own app's keys are gone. Add them in Settings, then connect again." : `Posting to ${row.platform} isn't set up on this server.`,
      false,
      row.own_app,
    );
  }
  try {
    const t = await provider.refresh(creds, row.refresh_token ? open(row.refresh_token) : null, current);
    await sql`
      update social_accounts set access_token = ${seal(t.accessToken)},
             refresh_token = ${t.refreshToken ? seal(t.refreshToken) : row.refresh_token},
             expires_at = ${expiry(t.expiresIn)},
             refresh_expires_at = coalesce(${expiry(t.refreshExpiresIn)}, refresh_expires_at), updated_at = now()
       where id = ${row.id}`;
    return t.accessToken;
  } catch (err) {
    // Still valid for a while: use it and try refreshing next time.
    if (row.expires_at.getTime() > Date.now() + 60_000 && !(err instanceof SocialApiError && err.reauth)) return current;
    throw err;
  }
}

async function markExpired(accountId: string, message: string) {
  await sql`update social_accounts set status = 'expired', last_error = ${message}, updated_at = now() where id = ${accountId}`;
}

export async function accountToken(ctx: WorkspaceContext, accountId: string): Promise<{ platform: Platform; token: string } | null> {
  if (!isId(accountId)) return null;
  const [row] = await sql<AccountRow[]>`select * from social_accounts where id = ${accountId} and workspace_id = ${ctx.workspace.id}`;
  if (!row) return null;
  try {
    return { platform: row.platform, token: await accessToken(row) };
  } catch (err) {
    if (err instanceof SocialApiError && err.reauth) await markExpired(row.id, err.message);
    throw err;
  }
}

// Media -----------------------------------------------------------------------------

const MAGIC: Record<string, (b: Buffer) => boolean> = {
  "video/mp4": (b) => b.subarray(4, 8).toString("latin1") === "ftyp",
  "image/jpeg": (b) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff,
};

export async function startMedia(ctx: WorkspaceContext, input: { kind?: unknown; mime?: unknown; size?: unknown }) {
  const kind = input.kind === "image" ? "image" : input.kind === "video" ? "video" : null;
  const mime = kind === "video" ? "video/mp4" : kind === "image" ? "image/jpeg" : null;
  const size = Number(input.size);
  if (!kind || input.mime !== mime) throw new SocialError("Only MP4 reels and JPEG images can be posted.");
  if (!Number.isInteger(size) || size <= 0 || size > MAX_MEDIA_BYTES) throw new SocialError("That file is too large to post.");
  // Unfinished uploads older than a day are cleared by the runner; cap what's in flight.
  const [{ n }] = await sql<{ n: number }[]>`
    select count(*)::int as n from social_media where workspace_id = ${ctx.workspace.id} and created_at > now() - interval '1 hour'`;
  if (n >= 30) throw new SocialError("Too many uploads in the last hour. Try again later.");
  const [row] = await sql<{ id: string }[]>`
    insert into social_media (workspace_id, created_by, kind, mime, size) values (${ctx.workspace.id}, ${ctx.user.id}, ${kind}, ${mime}, ${size})
    returning id`;
  return { id: row.id, partSize: MEDIA_PART_BYTES, parts: Math.ceil(size / MEDIA_PART_BYTES) };
}

export async function putMediaPart(ctx: WorkspaceContext, id: string, n: number, data: Buffer): Promise<void> {
  if (!isId(id) || !Number.isInteger(n) || n < 0) throw new SocialError("Invalid part.");
  const [m] = await sql<{ size: number; complete: boolean }[]>`select size, complete from social_media where id = ${id} and workspace_id = ${ctx.workspace.id}`;
  if (!m || m.complete) throw new SocialError("Upload not found.");
  const parts = Math.ceil(m.size / MEDIA_PART_BYTES);
  const expected = n === parts - 1 ? m.size - MEDIA_PART_BYTES * (parts - 1) : MEDIA_PART_BYTES;
  if (n >= parts || data.length !== expected) throw new SocialError("That part has the wrong size.");
  await sql`insert into social_media_parts (media_id, n, data) values (${id}, ${n}, ${data}) on conflict (media_id, n) do update set data = excluded.data`;
}

export async function completeMedia(ctx: WorkspaceContext, id: string): Promise<void> {
  if (!isId(id)) throw new SocialError("Upload not found.");
  await sql.begin(async (tx) => {
    const [m] = await tx<{ size: number; mime: string; complete: boolean }[]>`
      select size, mime, complete from social_media where id = ${id} and workspace_id = ${ctx.workspace.id} for update`;
    if (!m) throw new SocialError("Upload not found.");
    if (m.complete) return;
    const [{ data }] = await tx<{ data: Buffer | null }[]>`
      select string_agg(data, ''::bytea order by n) as data from social_media_parts where media_id = ${id}`;
    if (!data || data.length !== m.size) throw new SocialError("Some of the file didn't arrive. Try again.");
    if (!MAGIC[m.mime]?.(data)) throw new SocialError("That file isn't a valid MP4 or JPEG.");
    await tx`update social_media set data = ${data}, complete = true where id = ${id}`;
    await tx`delete from social_media_parts where media_id = ${id}`;
  });
}

/** The public link Instagram fetches. Returns the file while it's still needed. */
export async function publicMedia(token: string): Promise<{ mime: string; data: Buffer } | null> {
  if (!/^[A-Za-z0-9_-]{30,80}$/.test(token)) return null;
  const hash = createHash("sha256").update(token).digest("hex");
  const [m] = await sql<{ mime: string; data: Buffer | null }[]>`
    select mime, data from social_media where public_token_hash = ${hash} and complete and expires_at > now()`;
  return m?.data ? { mime: m.mime, data: m.data } : null;
}

// Posts -----------------------------------------------------------------------------

const DAILY_WORKSPACE = () => Number(process.env.SOCIAL_POSTS_PER_WORKSPACE_PER_DAY) || 30;
// The YouTube Data API allows 100 uploads a day per project by default, shared by everyone.
const DAILY_YOUTUBE = () => Number(process.env.YOUTUBE_UPLOADS_PER_DAY) || 95;

export interface Target {
  accountId?: unknown;
  options?: Partial<PostOptions>;
}

function readOptions(raw: Partial<PostOptions> | undefined): PostOptions {
  const o = raw ?? {};
  const str = (v: unknown, max: number) => (typeof v === "string" ? v.slice(0, max) : "");
  const bool = (v: unknown) => (typeof v === "boolean" ? v : undefined);
  return {
    caption: str(o.caption, 5000),
    title: str(o.title, 200) || undefined,
    privacy: typeof o.privacy === "string" ? (o.privacy as PostOptions["privacy"]) : undefined,
    madeForKids: bool(o.madeForKids),
    allowComments: bool(o.allowComments) ?? false,
    allowDuet: bool(o.allowDuet) ?? false,
    allowStitch: bool(o.allowStitch) ?? false,
    brandOrganic: bool(o.brandOrganic) ?? false,
    brandedContent: bool(o.brandedContent) ?? false,
    aiGenerated: bool(o.aiGenerated) ?? false,
  };
}

export async function createPosts(
  ctx: WorkspaceContext,
  input: { mediaId?: unknown; draftId?: unknown; infographicId?: unknown; planId?: unknown; targets?: unknown },
): Promise<string[]> {
  if (!isId(input.mediaId)) throw new SocialError("Upload the file first.");
  const [media] = await sql<{ kind: "video" | "image"; complete: boolean }[]>`
    select kind, complete from social_media where id = ${input.mediaId} and workspace_id = ${ctx.workspace.id}`;
  if (!media?.complete) throw new SocialError("The upload isn't finished.");
  const targets = Array.isArray(input.targets) ? (input.targets as Target[]).slice(0, 10) : [];
  if (!targets.length) throw new SocialError("Pick at least one account.");

  const draftId = isId(input.draftId) ? input.draftId : null;
  const infographicId = isId(input.infographicId) ? input.infographicId : null;
  if (!draftId && !infographicId) throw new SocialError("Save the post first.");
  if (draftId) {
    const draft = await getDraft(ctx.workspace.id, draftId);
    if (!draft) throw new SocialError("That post wasn't found.");
    // Posting publicly needs the same source check as downloading, where the industry asks for it.
    const required = ctx.niches.some((n) => n.settings.requireVerification);
    if (required && draft.verifiedHash !== contentFingerprint(draft.design)) throw new SocialError("Check the post for accuracy before posting it.");
  } else {
    const [i] = await sql`select 1 from infographics where id = ${infographicId} and workspace_id = ${ctx.workspace.id}`;
    if (!i) throw new SocialError("That infographic wasn't found.");
  }

  const accounts = await sql<AccountRow[]>`
    select * from social_accounts where workspace_id = ${ctx.workspace.id}
       and id = any(${targets.map((t) => (isId(t.accountId) ? t.accountId : "00000000-0000-0000-0000-000000000000"))}::uuid[])`;
  const rows: { account: AccountRow; options: PostOptions }[] = [];
  for (const t of targets) {
    const account = accounts.find((a) => a.id === t.accountId);
    if (!account) throw new SocialError("One of those accounts isn't connected.");
    if (account.status !== "active") throw new SocialError(`Connect ${account.name} again in Settings first.`);
    if (!(await credsForAccount(account)))
      throw new SocialError(account.own_app ? `Add your ${account.platform} app's keys in Settings again first.` : `Posting to ${account.platform} isn't set up on this server.`);
    const options = readOptions(t.options);
    const problem = checkOptions(account.platform, media.kind, options);
    if (problem) throw new SocialError(problem);
    rows.push({ account, options });
  }

  return sql.begin(async (tx) => {
    await tx`select pg_advisory_xact_lock(782619304, hashtext(${ctx.workspace.id}))`;
    const [{ n }] = await tx<{ n: number }[]>`
      select count(*)::int as n from social_posts where workspace_id = ${ctx.workspace.id} and created_at > now() - interval '1 day'`;
    if (n + rows.length > DAILY_WORKSPACE()) throw new SocialError(`That's over today's limit of ${DAILY_WORKSPACE()} direct posts. Download and post from the app instead.`);
    // Only uploads through Syntra's own Google project share its quota.
    const sharedYoutube = rows.filter((r) => r.account.platform === "youtube" && !r.account.own_app).length;
    if (sharedYoutube) {
      await tx`select pg_advisory_xact_lock(782619305)`;
      const [{ y }] = await tx<{ y: number }[]>`
        select count(*)::int as y from social_posts
         where platform = 'youtube' and not own_app and status <> 'failed' and created_at > now() - interval '1 day'`;
      if (y + sharedYoutube > DAILY_YOUTUBE())
        throw new SocialError("Syntra has reached YouTube's upload limit for today. Try again tomorrow, or upload the downloaded reel yourself.");
    }
    let sealedToken: string | null = null;
    if (rows.some((r) => r.account.platform === "instagram")) {
      // Instagram fetches the file from a link; the link's token is kept only as a hash.
      const token = randomBytes(32).toString("base64url");
      await tx`update social_media set public_token_hash = ${createHash("sha256").update(token).digest("hex")} where id = ${input.mediaId as string}`;
      sealedToken = seal(token).toString("base64");
    }
    const ids: string[] = [];
    for (const r of rows) {
      const [row] = await tx<{ id: string }[]>`
        insert into social_posts (workspace_id, created_by, account_id, platform, draft_id, infographic_id, plan_id, media_id, options, state, own_app)
        values (${ctx.workspace.id}, ${ctx.user.id}, ${r.account.id}, ${r.account.platform}, ${draftId}, ${infographicId},
                ${isId(input.planId) ? input.planId : null}, ${input.mediaId as string}, ${jsonb(r.options)},
                ${jsonb(r.account.platform === "instagram" && sealedToken ? { mediaToken: sealedToken } : {})}, ${r.account.own_app})
        returning id`;
      ids.push(row.id);
    }
    // A plan named by the caller must be this workspace's.
    await tx`
      update social_posts p set plan_id = null where p.id = any(${ids}::uuid[]) and p.plan_id is not null
         and not exists (select 1 from scheduled_posts s where s.id = p.plan_id and s.workspace_id = ${ctx.workspace.id})`;
    return ids;
  });
}

interface PostRow {
  id: string;
  workspace_id: string;
  account_id: string | null;
  platform: Platform;
  draft_id: string | null;
  infographic_id: string | null;
  plan_id: string | null;
  media_id: string | null;
  options: PostOptions;
  state: Record<string, unknown>;
  status: SocialPostView["status"];
  remote_url: string | null;
  error: string | null;
  attempts: number;
  created_at: Date;
}

export async function listPosts(workspaceId: string, ids?: string[]): Promise<SocialPostView[]> {
  const rows = await sql<(PostRow & { account_name: string | null })[]>`
    select p.*, a.name as account_name from social_posts p left join social_accounts a on a.id = p.account_id
     where p.workspace_id = ${workspaceId}
       ${ids ? sql`and p.id = any(${ids.filter(isId)}::uuid[])` : sql``}
     order by p.created_at desc limit 50`;
  return rows.map((r) => ({
    id: r.id,
    platform: r.platform,
    accountName: r.account_name ?? "Removed account",
    status: r.status,
    remoteUrl: r.remote_url,
    error: r.error,
    createdAt: r.created_at.toISOString(),
  }));
}

// Runner ----------------------------------------------------------------------------

const MAX_ATTEMPTS = 8;

async function finishMedia(mediaId: string | null) {
  if (!mediaId) return;
  // Once nothing is waiting on the file, drop its bytes and its public link.
  await sql`
    update social_media set data = null, public_token_hash = null
     where id = ${mediaId}
       and not exists (select 1 from social_posts where media_id = ${mediaId} and status in ('queued', 'processing'))`;
}

async function runOne(p: PostRow): Promise<void> {
  const provider = PROVIDERS[p.platform];
  const fail = async (message: string) => {
    await sql`update social_posts set status = 'failed', error = ${message.slice(0, 500)}, updated_at = now() where id = ${p.id}`;
    await finishMedia(p.media_id);
  };
  const [account] = p.account_id ? await sql<AccountRow[]>`select * from social_accounts where id = ${p.account_id}` : [];
  if (!account) return fail("The account was disconnected.");
  if (account.status !== "active") return fail(`Connect ${account.name} again in Settings, then post again.`);
  const [media] = p.media_id
    ? await sql<{ kind: "video" | "image"; mime: string; size: number }[]>`select kind, mime, size from social_media where id = ${p.media_id}`
    : [];
  if (!media) return fail("The file is gone. Post again.");
  const origin = publicOrigin();
  const mediaToken = typeof p.state.mediaToken === "string" ? open(Buffer.from(p.state.mediaToken, "base64")) : null;

  try {
    const token = await accessToken(account);
    const result = await provider.step({
      accessToken: token,
      account: { externalId: account.external_id, handle: account.handle },
      media: {
        ...media,
        read: async () => {
          const [row] = await sql<{ data: Buffer | null }[]>`select data from social_media where id = ${p.media_id!}`;
          if (!row?.data) throw new SocialApiError("The file is gone. Post again.");
          return row.data;
        },
        publicUrl: origin && mediaToken ? `${origin}/api/social/file/${mediaToken}` : null,
      },
      options: p.options,
      state: p.state,
      ageSec: (Date.now() - p.created_at.getTime()) / 1000,
    });
    const state = { ...p.state, ...(result.state ?? {}) };
    if (result.status === "published") {
      await sql`
        update social_posts set status = 'published', state = ${jsonb(state)}, remote_id = ${result.remoteId ?? null},
               remote_url = ${result.remoteUrl ?? null}, error = null, published_at = now(), updated_at = now()
         where id = ${p.id}`;
      const ctx = { workspace: { id: p.workspace_id } } as WorkspaceContext;
      if (p.draft_id) await markPublished(ctx, "draft", p.draft_id);
      if (p.infographic_id) await markPublished(ctx, "infographic", p.infographic_id);
      const item = p.draft_id ?? p.infographic_id;
      if (item) await completePlanOnShare(ctx, p.draft_id ? "draft" : "infographic", item, p.plan_id);
      await finishMedia(p.media_id);
    } else {
      await sql`
        update social_posts set status = 'processing', state = ${jsonb(state)}, attempts = 0,
               next_step_at = now() + make_interval(secs => ${result.delaySec ?? 10}), updated_at = now()
         where id = ${p.id}`;
    }
  } catch (err) {
    const e = err instanceof SocialApiError ? err : new SocialApiError(err instanceof Error ? err.message : "Something went wrong.", true);
    if (e.reauth) {
      await markExpired(account.id, e.message);
      return fail(`${e.message} (Settings → Connected accounts)`);
    }
    if (e.retry && p.attempts < MAX_ATTEMPTS) {
      const wait = Math.min(15 * 60, 20 * 2 ** p.attempts);
      await sql`update social_posts set error = ${e.message.slice(0, 500)}, next_step_at = now() + make_interval(secs => ${wait}), updated_at = now() where id = ${p.id}`;
      return;
    }
    await fail(e.message);
  }
}

/**
 * Moves posts along one step each. Each post is claimed with a lease first, so the worker,
 * the cron and a page polling for status never work on the same post at once.
 */
export async function runSocialJobs(opts: { limit?: number; ids?: string[] } = {}): Promise<number> {
  const ids = opts.ids?.filter(isId);
  const claimed = await sql<PostRow[]>`
    update social_posts set next_step_at = now() + interval '10 minutes', attempts = attempts + 1, updated_at = now()
     where id in (
       select id from social_posts
        where status in ('queued', 'processing') and next_step_at <= now()
          ${ids ? sql`and id = any(${ids}::uuid[])` : sql``}
        order by next_step_at
        limit ${opts.limit ?? 5}
        for update skip locked)
    returning *`;
  for (const p of claimed) await runOne({ ...p, attempts: p.attempts - 1 });
  // Files nobody finished uploading, or kept past their day.
  if (!ids) await sql`delete from social_media where expires_at < now() - interval '1 day'`;
  return claimed.length;
}
