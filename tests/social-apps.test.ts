/** A workspace's own YouTube, TikTok and Instagram app keys. Run with: npm run test:db */
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { after, before, beforeEach, describe, test } from "node:test";
import { createOriginalDraft, DEFAULT_BRAND } from "../src/lib/studio/draft";
import { contentFingerprint } from "../src/lib/studio/design";
import { MEDIA_PART_BYTES } from "../src/lib/social";
import { sql } from "../src/server/db";
import { appFor, credsForAccount, platformStatus, removeOwnApp, saveOwnApp } from "../src/server/social/apps";
import { accountToken, completeMedia, createPosts, putMediaPart, saveAccount, startMedia } from "../src/server/social/store";
import { createDraft, getDraft, markVerified, type WorkspaceContext } from "../src/server/workspace";
import { makeMember, resetDatabase } from "./helpers";

process.env.SOCIAL_TOKEN_KEY = randomBytes(32).toString("base64");
process.env.GOOGLE_CLIENT_ID = "1-syntra.apps.googleusercontent.com";
process.env.GOOGLE_CLIENT_SECRET = "syntra-google-secret";
delete process.env.TIKTOK_CLIENT_KEY;
delete process.env.TIKTOK_CLIENT_SECRET;
process.env.APP_URL = "https://syntra.example";

const OWN_YT = "12345-ownapp.apps.googleusercontent.com";

type Call = { url: string; body: string };
let calls: Call[] = [];
const realFetch = globalThis.fetch;

before(async () => {
  await resetDatabase();
  // Google's token endpoint, answering every refresh.
  globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    calls.push({ url: String(input), body: String(init?.body ?? "") });
    return new Response(JSON.stringify({ access_token: "fresh", expires_in: 3600 }), { status: 200, headers: { "Content-Type": "application/json" } });
  }) as typeof fetch;
});
after(async () => {
  globalThis.fetch = realFetch;
  await sql.end({ timeout: 5 });
});
beforeEach(() => {
  calls = [];
});

async function connect(ctx: WorkspaceContext, own: boolean, id: string, expiresIn = 3600) {
  await saveAccount(ctx, "youtube", { accessToken: "old", refreshToken: "refresh", expiresIn }, { externalId: id, name: id, handle: "", avatarUrl: "" }, own);
  const [a] = await sql<{ id: string }[]>`select id from social_accounts where workspace_id = ${ctx.workspace.id} and external_id = ${id}`;
  return a.id;
}

const status = async (accountId: string) =>
  (await sql<{ status: string; last_error: string | null }[]>`select status, last_error from social_accounts where id = ${accountId}`)[0];

describe("own app keys", () => {
  test("saved encrypted, never shown, checked for shape, owner only", async () => {
    const ctx = await makeMember("apps-save@example.com");
    await assert.rejects(saveOwnApp(ctx, "youtube", { clientId: "not-a-google-id", clientSecret: "abcdefghij" }), /googleusercontent/);
    await assert.rejects(saveOwnApp(ctx, "instagram", { clientId: "12345678", clientSecret: "" }), /secret too/);
    await assert.rejects(saveOwnApp(ctx, "tiktok", { clientId: "awkey123abc", clientSecret: "has space in it" }), /without spaces/);
    const member = { ...ctx, workspace: { ...ctx.workspace, role: "member" as const } };
    await assert.rejects(saveOwnApp(member, "youtube", { clientId: OWN_YT, clientSecret: "own-secret-1" }), /owner/);

    await saveOwnApp(ctx, "youtube", { clientId: OWN_YT, clientSecret: "own-secret-1" });
    const [row] = await sql<{ client_secret: Buffer }[]>`select client_secret from social_apps where workspace_id = ${ctx.workspace.id}`;
    assert.ok(!row.client_secret.toString("latin1").includes("own-secret-1"), "not stored in plain text");
    const s = await platformStatus(ctx.workspace.id);
    assert.deepEqual(Object.keys(s.youtube.own ?? {}).sort(), ["clientId", "updatedAt"], "no secret in the status");
    assert.ok(!JSON.stringify(s).includes("own-secret"));

    // Blank secret with the same ID keeps the saved one.
    await saveOwnApp(ctx, "youtube", { clientId: OWN_YT, clientSecret: "" });
    assert.deepEqual((await appFor(ctx.workspace.id, "youtube"))?.creds, { id: OWN_YT, secret: "own-secret-1" });
  });

  test("own keys win for new connections; Syntra's stay the fallback; a platform with neither opens with own keys", async () => {
    const ctx = await makeMember("apps-pick@example.com");
    assert.deepEqual(await appFor(ctx.workspace.id, "youtube"), { creds: { id: "1-syntra.apps.googleusercontent.com", secret: "syntra-google-secret" }, own: false });
    assert.equal(await appFor(ctx.workspace.id, "tiktok"), null);
    assert.equal((await platformStatus(ctx.workspace.id)).tiktok.ready, false);

    await saveOwnApp(ctx, "tiktok", { clientId: "awkey123abc", clientSecret: "tiktok-own-secret" });
    assert.equal((await platformStatus(ctx.workspace.id)).tiktok.ready, true);
    assert.equal((await appFor(ctx.workspace.id, "tiktok"))?.own, true);
    const other = await makeMember("apps-pick-other@example.com");
    assert.equal(await appFor(other.workspace.id, "tiktok"), null, "one workspace's keys are never another's");
  });

  test("tokens refresh with the keys that issued them; changing or removing own keys asks only those accounts to reconnect", async () => {
    const ctx = await makeMember("apps-refresh@example.com");
    const shared = await connect(ctx, false, "shared-channel", 10);
    await saveOwnApp(ctx, "youtube", { clientId: OWN_YT, clientSecret: "own-secret-1" });
    const mine = await connect(ctx, true, "own-channel", 10);

    await accountToken(ctx, shared);
    await accountToken(ctx, mine);
    assert.match(calls[0].body, /client_id=1-syntra/, "the Syntra-connected channel refreshes with Syntra's app");
    assert.match(calls[1].body, /client_id=12345-ownapp/, "the own-app channel refreshes with the workspace's app");
    assert.match(calls[1].body, /client_secret=own-secret-1/);

    await saveOwnApp(ctx, "youtube", { clientId: "999-newapp.apps.googleusercontent.com", clientSecret: "own-secret-2" });
    assert.equal((await status(mine)).status, "expired");
    assert.match((await status(mine)).last_error ?? "", /keys changed/);
    assert.equal((await status(shared)).status, "active", "accounts on Syntra's app are untouched");

    const mine2 = await connect(ctx, true, "own-channel-2");
    await removeOwnApp(ctx, "youtube");
    assert.equal((await status(mine2)).status, "expired");
    assert.equal(await credsForAccount({ workspace_id: ctx.workspace.id, platform: "youtube", own_app: true }), null);
    assert.equal((await status(shared)).status, "active");
  });

  test("own-app YouTube uploads don't use Syntra's shared daily quota", async () => {
    process.env.YOUTUBE_UPLOADS_PER_DAY = "1";
    try {
      const ctx = await makeMember("apps-quota@example.com");
      const shared = await connect(ctx, false, "quota-shared");
      await saveOwnApp(ctx, "youtube", { clientId: OWN_YT, clientSecret: "own-secret-1" });
      const mine = await connect(ctx, true, "quota-own");
      // Someone else already used Syntra's one upload today.
      const filler = await makeMember("apps-quota-filler@example.com");
      await sql`insert into social_posts (workspace_id, platform, status) values (${filler.workspace.id}, 'youtube', 'published')`;

      const d = await createDraft(ctx, createOriginalDraft(DEFAULT_BRAND));
      await markVerified(ctx, d.id, contentFingerprint((await getDraft(ctx.workspace.id, d.id))!.design));
      const file = Buffer.alloc(2000, 7);
      file.write("ftyp", 4, "latin1");
      const m = await startMedia(ctx, { kind: "video", mime: "video/mp4", size: file.length });
      for (let n = 0; n < m.parts; n++) await putMediaPart(ctx, m.id, n, file.subarray(n * MEDIA_PART_BYTES, (n + 1) * MEDIA_PART_BYTES));
      await completeMedia(ctx, m.id);
      const options = { caption: "c", title: "t", privacy: "private" as const, madeForKids: false };

      await assert.rejects(createPosts(ctx, { mediaId: m.id, draftId: d.id, targets: [{ accountId: shared, options }] }), /upload limit/);
      const [id] = await createPosts(ctx, { mediaId: m.id, draftId: d.id, targets: [{ accountId: mine, options }] });
      const [p] = await sql<{ own_app: boolean }[]>`select own_app from social_posts where id = ${id}`;
      assert.equal(p.own_app, true);
    } finally {
      delete process.env.YOUTUBE_UPLOADS_PER_DAY;
    }
  });
});
