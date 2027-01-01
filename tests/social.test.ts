/** Direct posting: tokens, uploads, and each platform's steps against stand-in APIs. Run with: npm run test:db */
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { after, before, beforeEach, describe, test } from "node:test";
import { createOriginalDraft, DEFAULT_BRAND } from "../src/lib/studio/draft";
import { contentFingerprint } from "../src/lib/studio/design";
import { MEDIA_PART_BYTES } from "../src/lib/social";
import { sql } from "../src/server/db";
import { createPlan } from "../src/server/schedule";
import { open, seal } from "../src/server/secret-box";
import { chunkPlan } from "../src/server/social/tiktok";
import {
  completeMedia,
  createPosts,
  listPosts,
  publicMedia,
  putMediaPart,
  runSocialJobs,
  saveAccount,
  SocialError,
  startMedia,
} from "../src/server/social/store";
import { createDraft, getDraft, markVerified, type WorkspaceContext } from "../src/server/workspace";
import { makeMember, resetDatabase } from "./helpers";

process.env.SOCIAL_TOKEN_KEY = randomBytes(32).toString("base64");
process.env.GOOGLE_CLIENT_ID = "test-google";
process.env.GOOGLE_CLIENT_SECRET = "test-google-secret";
process.env.TIKTOK_CLIENT_KEY = "test-tiktok";
process.env.TIKTOK_CLIENT_SECRET = "test-tiktok-secret";
process.env.INSTAGRAM_APP_ID = "test-ig";
process.env.INSTAGRAM_APP_SECRET = "test-ig-secret";
process.env.APP_URL = "https://syntra.example";

// A stand-in for the three platforms. Records calls; each test sets how it answers.
type Call = { method: string; url: string; headers: Headers; body: Buffer | string | null };
let calls: Call[] = [];
let answer: (c: Call) => Response = () => new Response("{}", { status: 500 });
const realFetch = globalThis.fetch;

before(async () => {
  await resetDatabase();
  globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input instanceof Request ? input.url : input);
    let body: Buffer | string | null = null;
    if (init?.body instanceof Uint8Array) body = Buffer.from(init.body);
    else if (init?.body instanceof URLSearchParams) body = init.body.toString();
    else if (typeof init?.body === "string") body = init.body;
    const c = { method: init?.method ?? "GET", url, headers: new Headers(init?.headers), body };
    calls.push(c);
    return answer(c);
  }) as typeof fetch;
});
after(async () => {
  globalThis.fetch = realFetch;
  await sql.end({ timeout: 5 });
});
beforeEach(() => {
  calls = [];
});

const json = (data: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(data), { status, headers: { "Content-Type": "application/json", ...headers } });

/** A tiny valid-looking MP4: "ftyp" at byte 4, then filler. */
const mp4 = (size: number) => {
  const b = Buffer.alloc(size, 7);
  b.write("ftyp", 4, "latin1");
  return b;
};

async function upload(ctx: WorkspaceContext, data: Buffer, kind: "video" | "image" = "video") {
  const m = await startMedia(ctx, { kind, mime: kind === "video" ? "video/mp4" : "image/jpeg", size: data.length });
  for (let n = 0; n < m.parts; n++) await putMediaPart(ctx, m.id, n, data.subarray(n * MEDIA_PART_BYTES, (n + 1) * MEDIA_PART_BYTES));
  await completeMedia(ctx, m.id);
  return m.id;
}

async function checkedDraft(ctx: WorkspaceContext) {
  const d = await createDraft(ctx, createOriginalDraft(DEFAULT_BRAND));
  await markVerified(ctx, d.id, contentFingerprint((await getDraft(ctx.workspace.id, d.id))!.design));
  return d.id;
}

async function connect(ctx: WorkspaceContext, platform: "youtube" | "tiktok" | "instagram", extra: { handle?: string; expiresIn?: number } = {}) {
  await saveAccount(
    ctx,
    platform,
    { accessToken: `${platform}-access`, refreshToken: `${platform}-refresh`, expiresIn: extra.expiresIn ?? 3600 },
    { externalId: `${platform}-id-${ctx.user.id.slice(0, 6)}`, name: `${platform} account`, handle: extra.handle ?? "", avatarUrl: "" },
  );
  const [a] = await sql<{ id: string }[]>`select id from social_accounts where workspace_id = ${ctx.workspace.id} and platform = ${platform}`;
  return a.id;
}

/** Runs the runner until the posts settle, ignoring waits between steps. */
async function settle(ids: string[]) {
  for (let i = 0; i < 20; i++) {
    await sql`update social_posts set next_step_at = now() where id = any(${ids}::uuid[]) and status in ('queued', 'processing')`;
    if (!(await runSocialJobs({ ids }))) break;
  }
  return listPosts((await sql<{ workspace_id: string }[]>`select workspace_id from social_posts where id = ${ids[0]}`)[0].workspace_id, ids);
}

describe("tokens and uploads", () => {
  test("tokens are encrypted at rest", async () => {
    const ctx = await makeMember("social-tokens@example.com");
    await connect(ctx, "youtube");
    const [row] = await sql<{ access_token: Buffer }[]>`select access_token from social_accounts where workspace_id = ${ctx.workspace.id}`;
    assert.ok(!row.access_token.toString("latin1").includes("youtube-access"), "not stored in plain text");
    assert.equal(open(row.access_token), "youtube-access");
    assert.throws(() => open(Buffer.concat([seal("x").subarray(0, 20), Buffer.from("tampered")])));
  });

  test("a file arrives in parts, is checked, and only MP4 or JPEG is taken", async () => {
    const ctx = await makeMember("social-upload@example.com");
    const data = mp4(MEDIA_PART_BYTES * 2 + 1234);
    const id = await upload(ctx, data);
    const [m] = await sql<{ data: Buffer; complete: boolean }[]>`select data, complete from social_media where id = ${id}`;
    assert.ok(m.complete);
    assert.ok(m.data.equals(data));

    const fake = Buffer.alloc(1000, 1);
    const m2 = await startMedia(ctx, { kind: "video", mime: "video/mp4", size: fake.length });
    await putMediaPart(ctx, m2.id, 0, fake);
    await assert.rejects(completeMedia(ctx, m2.id), /isn't a valid MP4/);
    await assert.rejects(putMediaPart(ctx, m2.id, 0, Buffer.alloc(10)), /wrong size/);
    await assert.rejects(startMedia(ctx, { kind: "video", mime: "video/webm", size: 10 }), SocialError);

    const other = await makeMember("social-upload-other@example.com");
    await assert.rejects(putMediaPart(other, m2.id, 0, fake), /not found/);
  });

  test("posting needs the accuracy check and the workspace's own accounts", async () => {
    const ctx = await makeMember("social-check@example.com");
    const account = await connect(ctx, "youtube");
    const mediaId = await upload(ctx, mp4(2000));
    const unchecked = await createDraft(ctx, createOriginalDraft(DEFAULT_BRAND));
    const options = { caption: "c", title: "t", privacy: "unlisted", madeForKids: false };
    await assert.rejects(createPosts(ctx, { mediaId, draftId: unchecked.id, targets: [{ accountId: account, options }] }), /Check the post/);
    const other = await makeMember("social-check-other@example.com");
    const otherAccount = await connect(other, "youtube");
    const draftId = await checkedDraft(ctx);
    await assert.rejects(createPosts(ctx, { mediaId, draftId, targets: [{ accountId: otherAccount, options }] }), /isn't connected/);
    await assert.rejects(createPosts(ctx, { mediaId, draftId, targets: [{ accountId: account, options: { caption: "c" } }] }), /title/);
  });
});

describe("platform steps", () => {
  test("YouTube: resumable upload, then the Short's link; plan and publish recorded", async () => {
    const ctx = await makeMember("social-youtube@example.com");
    const account = await connect(ctx, "youtube");
    const draftId = await checkedDraft(ctx);
    const plan = await createPlan(ctx, { kind: "draft", itemId: draftId, dueAt: new Date(Date.now() + 60_000).toISOString() });
    const data = mp4(5000);
    const mediaId = await upload(ctx, data);
    answer = (c) => {
      if (c.url.startsWith("https://www.googleapis.com/upload/youtube/v3/videos")) return new Response(null, { status: 200, headers: { Location: "https://www.googleapis.com/upload/session/abc" } });
      if (c.url === "https://www.googleapis.com/upload/session/abc") return json({ id: "vid123" }, 201);
      return json({}, 404);
    };
    const ids = await createPosts(ctx, {
      mediaId,
      draftId,
      planId: plan.id,
      targets: [{ accountId: account, options: { caption: "Fees rise.", title: "Fee update", privacy: "unlisted", madeForKids: false } }],
    });
    const [post] = await settle(ids);
    assert.equal(post.status, "published", post.error ?? "");
    assert.equal(post.remoteUrl, "https://www.youtube.com/shorts/vid123");
    const init = calls.find((c) => c.url.includes("uploadType=resumable"))!;
    assert.equal(init.headers.get("authorization"), "Bearer youtube-access");
    assert.equal(init.headers.get("x-upload-content-length"), "5000");
    const meta = JSON.parse(String(init.body));
    assert.deepEqual(meta.status, { privacyStatus: "unlisted", selfDeclaredMadeForKids: false });
    assert.ok((calls.find((c) => c.url.endsWith("/session/abc"))!.body as Buffer).equals(data), "the exact file was sent");
    const [d] = await sql<{ published_at: Date | null }[]>`select published_at from drafts where id = ${draftId}`;
    assert.ok(d.published_at, "the post counts as shared");
    const [p] = await sql<{ done_at: Date | null }[]>`select done_at from scheduled_posts where id = ${plan.id}`;
    assert.ok(p.done_at, "the plan it came from is finished");
    const [m] = await sql<{ data: Buffer | null }[]>`select data from social_media where id = ${mediaId}`;
    assert.equal(m.data, null, "the file is dropped once posted");
  });

  test("TikTok: creator info, upload in chunks, then status until complete", async () => {
    assert.deepEqual(chunkPlan(3 * 1024 * 1024), { chunkSize: 3 * 1024 * 1024, count: 1 });
    assert.deepEqual(chunkPlan(25 * 1024 * 1024), { chunkSize: 10 * 1024 * 1024, count: 2 });

    const ctx = await makeMember("social-tiktok@example.com");
    const account = await connect(ctx, "tiktok");
    const draftId = await checkedDraft(ctx);
    const data = mp4(12 * 1024 * 1024 + 10);
    const mediaId = await upload(ctx, data);
    let polls = 0;
    answer = (c) => {
      if (c.url.endsWith("/creator_info/query/"))
        return json({ data: { creator_nickname: "Pat", creator_username: "patmedia", privacy_level_options: ["SELF_ONLY", "PUBLIC_TO_EVERYONE"], comment_disabled: true, max_video_post_duration_sec: 180 }, error: { code: "ok" } });
      if (c.url.endsWith("/video/init/")) return json({ data: { publish_id: "pub1", upload_url: "https://open-upload.tiktokapis.com/video/?upload_id=1" }, error: { code: "ok" } });
      if (c.url.startsWith("https://open-upload.tiktokapis.com/")) return new Response(null, { status: 201 });
      if (c.url.endsWith("/status/fetch/"))
        return json({ data: ++polls < 2 ? { status: "PROCESSING_UPLOAD" } : { status: "PUBLISH_COMPLETE", publicaly_available_post_id: [777] }, error: { code: "ok" } });
      return json({}, 404);
    };
    const ids = await createPosts(ctx, {
      mediaId,
      draftId,
      targets: [{ accountId: account, options: { caption: "Fees rise.", privacy: "PUBLIC_TO_EVERYONE", allowComments: true, allowDuet: true } }],
    });
    const [post] = await settle(ids);
    assert.equal(post.status, "published", post.error ?? "");
    assert.equal(post.remoteUrl, "https://www.tiktok.com/@patmedia/video/777");
    const init = JSON.parse(String(calls.find((c) => c.url.endsWith("/video/init/"))!.body));
    assert.equal(init.post_info.disable_comment, true, "the creator's own setting wins");
    assert.equal(init.post_info.disable_duet, false);
    assert.deepEqual(init.source_info, { source: "FILE_UPLOAD", video_size: data.length, chunk_size: 10 * 1024 * 1024, total_chunk_count: 1 });
    const puts = calls.filter((c) => c.url.startsWith("https://open-upload.tiktokapis.com/"));
    assert.equal(puts.length, 1);
    assert.equal(puts[0].headers.get("content-range"), `bytes 0-${data.length - 1}/${data.length}`);
  });

  test("TikTok: an upload URL on another host is refused", async () => {
    const ctx = await makeMember("social-tiktok-host@example.com");
    const account = await connect(ctx, "tiktok");
    const draftId = await checkedDraft(ctx);
    const mediaId = await upload(ctx, mp4(3000));
    answer = (c) => {
      if (c.url.endsWith("/creator_info/query/")) return json({ data: { privacy_level_options: ["SELF_ONLY"] }, error: { code: "ok" } });
      if (c.url.endsWith("/video/init/")) return json({ data: { publish_id: "p", upload_url: "https://evil.example/upload" }, error: { code: "ok" } });
      return json({}, 404);
    };
    const ids = await createPosts(ctx, { mediaId, draftId, targets: [{ accountId: account, options: { caption: "x", privacy: "SELF_ONLY" } }] });
    const [post] = await settle(ids);
    assert.equal(post.status, "failed");
    assert.match(post.error!, /Refused/);
    assert.ok(!calls.some((c) => c.url.startsWith("https://evil.example")), "nothing was sent there");
  });

  test("Instagram: container from a public link, wait, publish; the link stops working after", async () => {
    const ctx = await makeMember("social-instagram@example.com");
    const account = await connect(ctx, "instagram", { expiresIn: 60 * 86400 });
    const draftId = await checkedDraft(ctx);
    const data = mp4(4000);
    const mediaId = await upload(ctx, data);
    let fetchedLink = "";
    let status = 0;
    answer = (c) => {
      if (c.url.startsWith("https://graph.instagram.com/instagram-id-") && c.url.includes("/media?") === false && c.url.endsWith("/media")) {
        fetchedLink = new URLSearchParams(String(c.body)).get("video_url") ?? "";
        return json({ id: "container1" });
      }
      if (c.url.startsWith("https://graph.instagram.com/container1")) return json({ status_code: ++status < 2 ? "IN_PROGRESS" : "FINISHED" });
      if (c.url.endsWith("/media_publish")) return json({ id: "media9" });
      if (c.url.startsWith("https://graph.instagram.com/media9")) return json({ permalink: "https://www.instagram.com/reel/abc/" });
      return json({ error: { message: `unexpected ${c.url}` } }, 400);
    };
    const ids = await createPosts(ctx, { mediaId, draftId, targets: [{ accountId: account, options: { caption: "Fees rise." } }] });
    // Before publishing, the link serves the file.
    await sql`update social_posts set next_step_at = now() where id = ${ids[0]}`;
    await runSocialJobs({ ids });
    assert.match(fetchedLink, /^https:\/\/syntra\.example\/api\/social\/file\/[A-Za-z0-9_-]{40,}$/);
    const token = fetchedLink.split("/").pop()!;
    assert.ok((await publicMedia(token))?.data.equals(data));
    assert.equal(await publicMedia("x".repeat(43)), null);

    const [post] = await settle(ids);
    assert.equal(post.status, "published", post.error ?? "");
    assert.equal(post.remoteUrl, "https://www.instagram.com/reel/abc/");
    const create = new URLSearchParams(String(calls.find((c) => c.url.endsWith("/media"))?.body ?? ""));
    assert.equal(create.get("media_type"), "REELS");
    assert.equal(create.get("access_token"), "instagram-access");
    assert.equal(await publicMedia(token), null, "the link stops working once posted");
  });

  test("a revoked token marks the account for reconnecting", async () => {
    const ctx = await makeMember("social-revoked@example.com");
    const account = await connect(ctx, "youtube", { expiresIn: 10 });
    const draftId = await checkedDraft(ctx);
    const mediaId = await upload(ctx, mp4(2000));
    answer = (c) => (c.url === "https://oauth2.googleapis.com/token" ? json({ error: "invalid_grant", error_description: "Token has been revoked." }, 400) : json({}, 500));
    const ids = await createPosts(ctx, { mediaId, draftId, targets: [{ accountId: account, options: { caption: "c", title: "t", privacy: "private", madeForKids: false } }] });
    const [post] = await settle(ids);
    assert.equal(post.status, "failed");
    assert.match(post.error!, /Connect the channel again/);
    const [a] = await sql<{ status: string }[]>`select status from social_accounts where id = ${account}`;
    assert.equal(a.status, "expired");
    await assert.rejects(
      createPosts(ctx, { mediaId, draftId, targets: [{ accountId: account, options: { caption: "c", title: "t", privacy: "private", madeForKids: false } }] }),
      /again in Settings/,
    );
  });

  test("a platform outage is retried, not failed straight away", async () => {
    const ctx = await makeMember("social-retry@example.com");
    const account = await connect(ctx, "youtube");
    const draftId = await checkedDraft(ctx);
    const mediaId = await upload(ctx, mp4(2000));
    answer = () => json({ error: { message: "backend error" } }, 503);
    const ids = await createPosts(ctx, { mediaId, draftId, targets: [{ accountId: account, options: { caption: "c", title: "t", privacy: "private", madeForKids: false } }] });
    await sql`update social_posts set next_step_at = now() where id = ${ids[0]}`;
    await runSocialJobs({ ids });
    const [row] = await sql<{ status: string; next_step_at: Date; error: string }[]>`select status, next_step_at, error from social_posts where id = ${ids[0]}`;
    assert.equal(row.status, "queued");
    assert.ok(row.next_step_at.getTime() > Date.now(), "waits before the next try");
    assert.match(row.error, /backend error/);
  });
});
