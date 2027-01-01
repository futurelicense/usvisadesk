import { TIMEOUT, fail, readJson, SocialApiError } from "./http";
import { redirectUri, type Provider } from "./types";

/** Instagram Reels and photos through the Instagram API with Instagram Login. */

const appId = () => process.env.INSTAGRAM_APP_ID || "";
const appSecret = () => process.env.INSTAGRAM_APP_SECRET || "";
const version = () => (process.env.INSTAGRAM_GRAPH_VERSION ? `/${process.env.INSTAGRAM_GRAPH_VERSION.replace(/[^v0-9.]/g, "")}` : "");
const GRAPH = () => `https://graph.instagram.com${version()}`;

/** Instagram fetches the file from us, so the site has to be reachable on a public https address. */
export function publicOrigin(): string | null {
  const u = process.env.APP_URL?.trim().replace(/\/+$/, "");
  if (!u) return null;
  try {
    const url = new URL(u);
    if (url.protocol !== "https:" || ["localhost", "127.0.0.1"].includes(url.hostname)) return null;
    return url.origin;
  } catch {
    return null;
  }
}

interface MetaError {
  error?: { message?: string; code?: number; error_subcode?: number; error_user_msg?: string } | string;
  error_message?: string;
}

function metaFail(res: Response, data: MetaError): never {
  const e = typeof data.error === "object" ? data.error : undefined;
  if (e?.code === 190) throw new SocialApiError("Instagram access ended. Connect the account again.", false, true);
  // 9007: the media isn't ready to publish yet.
  if (e?.code === 9007 || e?.error_subcode === 2207027) throw new SocialApiError("Instagram is still processing the video.", true);
  if (e?.code === 4 || e?.code === 17 || e?.code === 32) throw new SocialApiError("Instagram's rate limit was reached. Trying again later.", true);
  fail(res, e?.error_user_msg || e?.message || data.error_message || (typeof data.error === "string" ? data.error : ""));
}

async function graph<T>(path: string, token: string, init?: { method?: string; form?: Record<string, string> }): Promise<T> {
  const url = new URL(`${GRAPH()}${path}`);
  const res = init?.form
    ? await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({ ...init.form, access_token: token }),
        signal: TIMEOUT(),
      })
    : await fetch(`${url}${url.search ? "&" : "?"}access_token=${encodeURIComponent(token)}`, { signal: TIMEOUT() });
  const data = await readJson<T & MetaError>(res);
  if (!res.ok || (data as MetaError).error) metaFail(res, data);
  return data;
}

export const instagram: Provider = {
  platform: "instagram",
  // Long-lived tokens last 60 days; refresh a week ahead.
  refreshAheadSec: 7 * 86400,
  configured: () => Boolean(appId() && appSecret() && publicOrigin()),
  missing: () =>
    !appId() || !appSecret()
      ? "Set INSTAGRAM_APP_ID and INSTAGRAM_APP_SECRET from a Meta app with Instagram API with Instagram Login."
      : "Set APP_URL to the site's public https address: Instagram fetches the video from it.",

  authorizeUrl(origin, state) {
    const params = new URLSearchParams({
      enable_fb_login: "0",
      force_authentication: "1",
      client_id: appId(),
      redirect_uri: redirectUri(origin, "instagram"),
      response_type: "code",
      scope: "instagram_business_basic,instagram_business_content_publish",
      state,
    });
    return `https://www.instagram.com/oauth/authorize?${params}`;
  },

  async exchange(origin, code) {
    const res = await fetch("https://api.instagram.com/oauth/access_token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        client_id: appId(),
        client_secret: appSecret(),
        grant_type: "authorization_code",
        redirect_uri: redirectUri(origin, "instagram"),
        code: code.replace(/#_$/, ""),
      }),
      signal: TIMEOUT(),
    });
    type Short = { access_token?: string; user_id?: string | number; permissions?: string | string[] };
    const raw = await readJson<Short & { data?: Short[] } & MetaError>(res);
    const short = raw.data?.[0] ?? raw;
    if (!res.ok || !short.access_token) metaFail(res, raw);
    const perms = Array.isArray(short.permissions) ? short.permissions.join(",") : (short.permissions ?? "");
    if (perms && !perms.includes("instagram_business_content_publish")) throw new SocialApiError("Allow Syntra to publish to Instagram, then try again.");
    const longLived = await graph<{ access_token: string; expires_in: number }>(
      `/access_token?grant_type=ig_exchange_token&client_secret=${encodeURIComponent(appSecret())}`,
      short.access_token!,
    );
    const me = await graph<{ user_id?: string; id?: string; username?: string; name?: string; profile_picture_url?: string; account_type?: string }>(
      "/me?fields=user_id,username,name,profile_picture_url,account_type",
      longLived.access_token,
    );
    if (me.account_type && !["BUSINESS", "MEDIA_CREATOR"].includes(me.account_type))
      throw new SocialApiError("Instagram only lets apps post for professional accounts. Switch the account to Business or Creator in Instagram's settings.");
    return {
      tokens: { accessToken: longLived.access_token, refreshToken: null, expiresIn: longLived.expires_in, scopes: perms },
      profile: { externalId: String(me.user_id ?? me.id ?? short.user_id), name: me.name || me.username || "Instagram account", handle: me.username ?? "", avatarUrl: me.profile_picture_url ?? "" },
    };
  },

  async refresh(_refresh, accessToken) {
    const t = await graph<{ access_token: string; expires_in: number }>("/refresh_access_token?grant_type=ig_refresh_token", accessToken);
    return { accessToken: t.access_token, refreshToken: null, expiresIn: t.expires_in };
  },

  async step(job) {
    const ig = job.account.externalId;
    if (!job.state.container) {
      if (!job.media.publicUrl) throw new SocialApiError("Instagram needs the site's public address (APP_URL) to fetch the file.");
      const form: Record<string, string> =
        job.media.kind === "video"
          ? { media_type: "REELS", video_url: job.media.publicUrl, caption: job.options.caption, share_to_feed: "true" }
          : { image_url: job.media.publicUrl, caption: job.options.caption };
      const c = await graph<{ id: string }>(`/${ig}/media`, job.accessToken, { form });
      return { status: "processing", state: { container: c.id }, delaySec: job.media.kind === "video" ? 15 : 3 };
    }
    const container = String(job.state.container);
    const s = await graph<{ status_code?: string; status?: string }>(`/${container}?fields=status_code,status`, job.accessToken);
    if (s.status_code === "ERROR" || s.status_code === "EXPIRED") throw new SocialApiError(`Instagram couldn't use the file: ${s.status || s.status_code}.`);
    if (s.status_code !== "FINISHED") {
      if (job.ageSec > 30 * 60) throw new SocialApiError("Instagram is taking too long to process the video.");
      return { status: "processing", delaySec: 10 };
    }
    const published = await graph<{ id: string }>(`/${ig}/media_publish`, job.accessToken, { form: { creation_id: container } });
    const media = await graph<{ permalink?: string }>(`/${published.id}?fields=permalink`, job.accessToken).catch(() => ({}) as { permalink?: string });
    return { status: "published", remoteId: published.id, remoteUrl: media.permalink ?? null };
  },
};
