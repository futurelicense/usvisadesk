import { TIMEOUT, assertHost, fail, readJson, SocialApiError } from "./http";
import { redirectUri, type AppCreds, type Provider } from "./types";

/** YouTube Shorts through the YouTube Data API (videos.insert, resumable upload). */

const SCOPES = ["https://www.googleapis.com/auth/youtube.upload", "https://www.googleapis.com/auth/youtube.readonly"];

interface GoogleError {
  error?: { message?: string; errors?: { reason?: string; message?: string }[] } | string;
  error_description?: string;
}

const googleMessage = (e: GoogleError) =>
  typeof e.error === "string" ? `${e.error}${e.error_description ? `: ${e.error_description}` : ""}` : (e.error?.errors?.[0]?.reason ?? e.error?.message ?? "");

async function token(creds: AppCreds, body: Record<string, string>) {
  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ client_id: creds.id, client_secret: creds.secret, ...body }),
    signal: TIMEOUT(),
  });
  const data = await readJson<GoogleError & { access_token?: string; refresh_token?: string; expires_in?: number; scope?: string }>(res);
  if (!res.ok || !data.access_token) {
    if (googleMessage(data).startsWith("invalid_grant")) throw new SocialApiError("YouTube access was revoked. Connect the channel again.", false, true);
    fail(res, googleMessage(data));
  }
  return data;
}

export const youtube: Provider = {
  platform: "youtube",
  refreshAheadSec: 300,
  envCreds() {
    const id = process.env.YOUTUBE_CLIENT_ID || process.env.GOOGLE_CLIENT_ID || "";
    const secret = process.env.YOUTUBE_CLIENT_SECRET || process.env.GOOGLE_CLIENT_SECRET || "";
    return id && secret ? { id, secret } : null;
  },
  missing: () => "Set GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET (or YOUTUBE_CLIENT_ID and YOUTUBE_CLIENT_SECRET), with the YouTube Data API turned on.",

  authorizeUrl(creds, origin, state, challenge) {
    const params = new URLSearchParams({
      client_id: creds.id,
      redirect_uri: redirectUri(origin, "youtube"),
      response_type: "code",
      scope: SCOPES.join(" "),
      access_type: "offline",
      prompt: "consent",
      include_granted_scopes: "true",
      state,
      code_challenge: challenge,
      code_challenge_method: "S256",
    });
    return `https://accounts.google.com/o/oauth2/v2/auth?${params}`;
  },

  async exchange(creds, origin, code, verifier) {
    const t = await token(creds, { code, code_verifier: verifier, grant_type: "authorization_code", redirect_uri: redirectUri(origin, "youtube") });
    if (!SCOPES.every((s) => t.scope?.split(" ").includes(s))) throw new SocialApiError("Allow Syntra to upload videos to YouTube, then try again.");
    const res = await fetch("https://www.googleapis.com/youtube/v3/channels?part=snippet&mine=true", {
      headers: { Authorization: `Bearer ${t.access_token}` },
      signal: TIMEOUT(),
    });
    const data = await readJson<GoogleError & { items?: { id: string; snippet: { title: string; customUrl?: string; thumbnails?: { default?: { url: string } } } }[] }>(res);
    if (!res.ok) fail(res, googleMessage(data));
    const channel = data.items?.[0];
    if (!channel) throw new SocialApiError("This Google account has no YouTube channel. Create one on YouTube first.");
    return {
      tokens: { accessToken: t.access_token!, refreshToken: t.refresh_token ?? null, expiresIn: t.expires_in ?? 3600, scopes: t.scope ?? "" },
      profile: {
        externalId: channel.id,
        name: channel.snippet.title,
        handle: channel.snippet.customUrl ?? "",
        avatarUrl: channel.snippet.thumbnails?.default?.url ?? "",
      },
    };
  },

  async refresh(creds, refreshToken) {
    if (!refreshToken) throw new SocialApiError("Connect the YouTube channel again.", false, true);
    const t = await token(creds, { refresh_token: refreshToken, grant_type: "refresh_token" });
    return { accessToken: t.access_token!, refreshToken, expiresIn: t.expires_in ?? 3600 };
  },

  async step(job) {
    const o = job.options;
    const meta = {
      snippet: { title: o.title!.trim(), description: o.caption, categoryId: "22" },
      status: { privacyStatus: o.privacy, selfDeclaredMadeForKids: o.madeForKids === true, ...(o.aiGenerated ? { containsSyntheticMedia: true } : {}) },
    };
    const init = await fetch("https://www.googleapis.com/upload/youtube/v3/videos?uploadType=resumable&part=snippet,status", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${job.accessToken}`,
        "Content-Type": "application/json; charset=UTF-8",
        "X-Upload-Content-Length": String(job.media.size),
        "X-Upload-Content-Type": job.media.mime,
      },
      body: JSON.stringify(meta),
      signal: TIMEOUT(),
    });
    if (!init.ok) fail(init, googleMessage(await readJson<GoogleError>(init).catch(() => ({}))));
    const location = assertHost(init.headers.get("location") ?? "", /^(www\.)?googleapis\.com$/);
    const up = await fetch(location, {
      method: "PUT",
      headers: { "Content-Type": job.media.mime, "Content-Length": String(job.media.size) },
      body: new Uint8Array(await job.media.read()),
      signal: TIMEOUT(10 * 60_000),
    });
    const video = await readJson<GoogleError & { id?: string }>(up);
    if (!up.ok || !video.id) fail(up, googleMessage(video));
    return { status: "published", remoteId: video.id, remoteUrl: `https://www.youtube.com/shorts/${video.id}` };
  },
};
