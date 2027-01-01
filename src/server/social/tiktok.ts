import type { TikTokCreatorInfo, TikTokPrivacy } from "@/lib/social";
import { TIMEOUT, assertHost, fail, readJson, SocialApiError } from "./http";
import { redirectUri, type AppCreds, type Provider } from "./types";

/** TikTok through the Content Posting API (Direct Post, file upload in chunks). */

const API = "https://open.tiktokapis.com";
const MB = 1024 * 1024;

interface TikTokReply<T> {
  data?: T;
  error?: { code?: string; message?: string };
}

async function call<T>(path: string, token: string, body: unknown): Promise<T> {
  const res = await fetch(`${API}${path}`, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json; charset=UTF-8" },
    body: JSON.stringify(body),
    signal: TIMEOUT(),
  });
  const data = await readJson<TikTokReply<T>>(res);
  const code = data.error?.code;
  if (!res.ok || (code && code !== "ok")) {
    if (code === "access_token_invalid" || code === "scope_not_authorized") throw new SocialApiError("TikTok access ended. Connect the account again.", false, true);
    if (code === "rate_limit_exceeded" || code === "spam_risk_too_many_posts") throw new SocialApiError("TikTok's daily posting limit for this account was reached. Try again tomorrow.");
    if (code === "unaudited_client_can_only_post_to_private_accounts")
      throw new SocialApiError("Until TikTok approves Syntra, posts only work for accounts set to private. Make the account private in TikTok, or post from the app.");
    fail(res, data.error?.message || code || "");
  }
  return data.data as T;
}

async function token(creds: AppCreds, body: Record<string, string>) {
  const res = await fetch(`${API}/v2/oauth/token/`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ client_key: creds.id, client_secret: creds.secret, ...body }),
    signal: TIMEOUT(),
  });
  const t = await readJson<{
    access_token?: string;
    refresh_token?: string;
    expires_in?: number;
    refresh_expires_in?: number;
    open_id?: string;
    scope?: string;
    error?: string;
    error_description?: string;
  }>(res);
  if (!res.ok || !t.access_token) {
    if (t.error === "invalid_grant") throw new SocialApiError("TikTok access ended. Connect the account again.", false, true);
    fail(res, t.error_description || t.error || "");
  }
  return t;
}

/** Chunking rules: under 5 MB goes whole; otherwise 10 MB chunks, the last one taking the rest. */
export function chunkPlan(size: number): { chunkSize: number; count: number } {
  if (size < 5 * MB) return { chunkSize: size, count: 1 };
  const chunkSize = 10 * MB;
  return { chunkSize, count: Math.max(1, Math.floor(size / chunkSize)) };
}

export const tiktok: Provider = {
  platform: "tiktok",
  refreshAheadSec: 600,
  envCreds() {
    const id = process.env.TIKTOK_CLIENT_KEY || "";
    const secret = process.env.TIKTOK_CLIENT_SECRET || "";
    return id && secret ? { id, secret } : null;
  },
  missing: () => "Set TIKTOK_CLIENT_KEY and TIKTOK_CLIENT_SECRET from a TikTok app with the Content Posting API (Direct Post) added.",

  authorizeUrl(creds, origin, state) {
    const params = new URLSearchParams({
      client_key: creds.id,
      scope: "user.info.basic,video.publish",
      response_type: "code",
      redirect_uri: redirectUri(origin, "tiktok"),
      state,
    });
    return `https://www.tiktok.com/v2/auth/authorize/?${params}`;
  },

  async exchange(creds, origin, code) {
    const t = await token(creds, { code, grant_type: "authorization_code", redirect_uri: redirectUri(origin, "tiktok") });
    if (!t.scope?.split(",").includes("video.publish")) throw new SocialApiError("Allow Syntra to post videos to TikTok, then try again.");
    const res = await fetch(`${API}/v2/user/info/?fields=open_id,avatar_url,display_name`, {
      headers: { Authorization: `Bearer ${t.access_token}` },
      signal: TIMEOUT(),
    });
    const info = await readJson<TikTokReply<{ user?: { open_id: string; avatar_url?: string; display_name?: string } }>>(res);
    if (!res.ok) fail(res, info.error?.message ?? "");
    const user = info.data?.user;
    return {
      tokens: {
        accessToken: t.access_token!,
        refreshToken: t.refresh_token ?? null,
        expiresIn: t.expires_in ?? 86400,
        refreshExpiresIn: t.refresh_expires_in ?? null,
        scopes: t.scope ?? "",
      },
      profile: { externalId: user?.open_id ?? t.open_id ?? "", name: user?.display_name ?? "TikTok account", handle: "", avatarUrl: user?.avatar_url ?? "" },
    };
  },

  async refresh(creds, refreshToken) {
    if (!refreshToken) throw new SocialApiError("Connect the TikTok account again.", false, true);
    const t = await token(creds, { refresh_token: refreshToken, grant_type: "refresh_token" });
    return { accessToken: t.access_token!, refreshToken: t.refresh_token ?? refreshToken, expiresIn: t.expires_in ?? 86400, refreshExpiresIn: t.refresh_expires_in ?? null };
  },

  async creatorInfo(accessToken): Promise<TikTokCreatorInfo> {
    const d = await call<{
      creator_nickname?: string;
      creator_username?: string;
      creator_avatar_url?: string;
      privacy_level_options?: TikTokPrivacy[];
      comment_disabled?: boolean;
      duet_disabled?: boolean;
      stitch_disabled?: boolean;
      max_video_post_duration_sec?: number;
    }>("/v2/post/publish/creator_info/query/", accessToken, {});
    return {
      nickname: d.creator_nickname || d.creator_username || "TikTok account",
      avatarUrl: d.creator_avatar_url ?? "",
      privacyOptions: d.privacy_level_options ?? [],
      commentDisabled: Boolean(d.comment_disabled),
      duetDisabled: Boolean(d.duet_disabled),
      stitchDisabled: Boolean(d.stitch_disabled),
      maxDurationSec: d.max_video_post_duration_sec ?? 180,
      ...(d.creator_username ? { username: d.creator_username } : {}),
    };
  },

  async step(job) {
    const o = job.options;
    if (!job.state.publishId) {
      // TikTok asks for fresh creator info before every post.
      const info = await this.creatorInfo!(job.accessToken);
      if (!info.privacyOptions.includes(o.privacy as TikTokPrivacy)) throw new SocialApiError("That TikTok privacy setting isn't available for this account any more. Pick another.");
      const { chunkSize, count } = chunkPlan(job.media.size);
      const init = await call<{ publish_id: string; upload_url: string }>("/v2/post/publish/video/init/", job.accessToken, {
        post_info: {
          title: o.caption,
          privacy_level: o.privacy,
          disable_comment: info.commentDisabled || !o.allowComments,
          disable_duet: info.duetDisabled || !o.allowDuet,
          disable_stitch: info.stitchDisabled || !o.allowStitch,
          brand_content_toggle: Boolean(o.brandedContent),
          brand_organic_toggle: Boolean(o.brandOrganic),
          is_aigc: Boolean(o.aiGenerated),
        },
        source_info: { source: "FILE_UPLOAD", video_size: job.media.size, chunk_size: chunkSize, total_chunk_count: count },
      });
      const url = assertHost(init.upload_url, /(^|\.)tiktokapis\.com$/);
      const data = await job.media.read();
      for (let i = 0; i < count; i++) {
        const start = i * chunkSize;
        const end = i === count - 1 ? data.length : start + chunkSize;
        const res = await fetch(url, {
          method: "PUT",
          headers: { "Content-Type": job.media.mime, "Content-Length": String(end - start), "Content-Range": `bytes ${start}-${end - 1}/${data.length}` },
          body: new Uint8Array(data.subarray(start, end)),
          signal: TIMEOUT(5 * 60_000),
        });
        if (!res.ok) fail(res, `Upload part ${i + 1} of ${count} failed.`);
      }
      const username = (info as TikTokCreatorInfo & { username?: string }).username ?? "";
      return { status: "processing", state: { publishId: init.publish_id, username }, delaySec: 8 };
    }
    const s = await call<{ status: string; fail_reason?: string; publicaly_available_post_id?: (string | number)[] }>("/v2/post/publish/status/fetch/", job.accessToken, {
      publish_id: job.state.publishId,
    });
    if (s.status === "FAILED") throw new SocialApiError(`TikTok couldn't post it: ${s.fail_reason ?? "unknown reason"}.`);
    if (s.status === "PUBLISH_COMPLETE") {
      const postId = s.publicaly_available_post_id?.[0];
      const username = String(job.state.username || "");
      return {
        status: "published",
        remoteId: postId ? String(postId) : String(job.state.publishId),
        remoteUrl: postId && username ? `https://www.tiktok.com/@${username}/video/${postId}` : username ? `https://www.tiktok.com/@${username}` : null,
      };
    }
    if (job.ageSec > 45 * 60) throw new SocialApiError("TikTok is taking too long to process the video. Check the TikTok app.");
    return { status: "processing", delaySec: 10 };
  },
};
