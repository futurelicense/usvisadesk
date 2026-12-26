/**
 * Phase 1 acceptance checks that need a database. Run with: npm run test:db
 * Uses the database in PGDATABASE (default usvisadesk_test) and resets it first.
 */
import assert from "node:assert/strict";
import { reserveAiDraft, releaseAiDraft } from "../src/server/ai-usage";
import { AssetLimitError, cleanupUnusedAssets } from "../src/server/assets";
import { reservedAdminEmails } from "../src/server/auth";
import { DEFAULT_INDUSTRY_SETTINGS } from "../src/lib/industry";
import { draftKey } from "../src/lib/studio/ai-draft-store";
import { after, before, describe, test } from "node:test";
import { contentFingerprint, normalizeDesign } from "../src/lib/studio/design";
import { createDraft as newDesign, createOriginalDraft, DEFAULT_BRAND } from "../src/lib/studio/draft";
import { createSource, previewSource, readSourceForm, saveAssignment, setSourceStatus } from "../src/server/admin";
import { getAsset, saveAsset, sniffImageType } from "../src/server/assets";
import { sql } from "../src/server/db";
import { getNicheBySlug, nicheFeed, staleSources } from "../src/server/feed";
import { refreshSource, runDueSources } from "../src/server/ingest/scheduler";
import {
  bookmarkIds,
  createDraft,
  deleteDraft,
  followedSourceIds,
  getDraft,
  listDrafts,
  markVerified,
  saveDraft,
  setBookmark,
  setFollows,
  updateWorkspace,
} from "../src/server/workspace";
import { makeMember, resetDatabase, startFakeFeed, type FakeFeed } from "./helpers";

let feed: FakeFeed;
let sourceId: string;

const ITEMS = [
  { title: "DOL announces new H-2B visa wage rule", link: "https://example.gov/h2b" },
  { title: "Employers must post new overtime notice", link: "https://example.gov/overtime", description: "Wage and hour update" },
  { title: "Agency cafeteria menu for November", link: "https://example.gov/menu" },
];

before(async () => {
  await resetDatabase();
  feed = await startFakeFeed();
  feed.setItems(ITEMS);
});

after(async () => {
  await feed.close();
  await sql.end({ timeout: 5 });
});

describe("source management", () => {
  test("an admin can preview, add, and enable an RSS source without a deploy", async () => {
    const form = new FormData();
    form.set("name", "Shared demo feed");
    form.set("connector", "rss");
    form.set("url", feed.url);
    form.set("tier", "official");
    form.set("refreshMinutes", "30");
    const input = readSourceForm(form);
    const preview = await previewSource(input);
    assert.equal(preview.length, 3);
    assert.equal(await sql`select 1 from updates`.then((r) => r.length), 0, "preview stores nothing");

    sourceId = await createSource(input, false);
    const [draft] = await sql`select status from sources where id = ${sourceId}`;
    assert.equal(draft.status, "draft");
    await setSourceStatus(sourceId, "active");
    const [active] = await sql`select status, next_run_at from sources where id = ${sourceId}`;
    assert.equal(active.status, "active");
    assert.ok(active.next_run_at, "enabling schedules a refresh");
  });

  test("bad input is rejected with a message", () => {
    const form = new FormData();
    form.set("name", "No URL");
    form.set("connector", "rss");
    form.set("url", "not a url");
    form.set("refreshMinutes", "30");
    assert.throws(() => readSourceForm(form), /full feed or page URL/);
  });
});

describe("shared ingestion", () => {
  test("one fetch serves two niches with different filters, and refreshes don't duplicate", async () => {
    const immigration = (await getNicheBySlug("immigration"))!;
    const labor = (await getNicheBySlug("employment-labor"))!;
    await saveAssignment(sourceId, immigration.id, { include: ["visa*", "H-2B"], includeIn: "title" }, true);
    await saveAssignment(sourceId, labor.id, { include: ["wage*", "overtime"] }, true);

    const before = feed.requests();
    const results = await runDueSources("schedule");
    assert.equal(results.find((r) => r.sourceId === sourceId)?.status, "success");
    assert.equal(feed.requests() - before, 1, "one upstream fetch for both niches");

    const [{ count }] = await sql<{ count: number }[]>`select count(*)::int as count from updates`;
    assert.equal(count, 3, "one record per update");

    const imm = await nicheFeed(immigration, { sourceIds: [sourceId] });
    const lab = await nicheFeed(labor, { sourceIds: [sourceId] });
    assert.deepEqual(imm.map((i) => i.title), ["DOL announces new H-2B visa wage rule"]);
    assert.deepEqual(lab.map((i) => i.title).sort(), ["DOL announces new H-2B visa wage rule", "Employers must post new overtime notice"]);

    // Run it again: same items, no new rows.
    await sql`update sources set next_run_at = now() where id = ${sourceId}`;
    const again = await refreshSource(sourceId, "manual");
    assert.equal(again.status, "success");
    assert.equal(again.newItems, 0);
    const [{ count: after }] = await sql<{ count: number }[]>`select count(*)::int as count from updates`;
    assert.equal(after, 3, "no duplicates after a repeat refresh");
  });

  test("overlapping refreshes of one source fetch it once", async () => {
    const before = feed.requests();
    const [a, b] = await Promise.all([refreshSource(sourceId, "manual"), refreshSource(sourceId, "manual")]);
    assert.deepEqual([a.status, b.status].sort(), ["skipped", "success"]);
    assert.equal(feed.requests() - before, 1);
  });

  test("filter changes apply without a deploy", async () => {
    const immigration = (await getNicheBySlug("immigration"))!;
    await saveAssignment(sourceId, immigration.id, { include: ["menu"] }, true);
    const imm = await nicheFeed(immigration, { sourceIds: [sourceId] });
    assert.deepEqual(imm.map((i) => i.title), ["Agency cafeteria menu for November"]);
    await saveAssignment(sourceId, immigration.id, { include: ["visa*", "H-2B"], includeIn: "title" }, true);
  });
});

describe("source health", () => {
  test("a failed fetch is reported, earlier items stay, and a later success clears it", async () => {
    const [{ last_success_at: lastSuccess }] = await sql`select last_success_at from sources where id = ${sourceId}`;
    feed.failWith(500);
    const failed = await refreshSource(sourceId, "manual");
    assert.equal(failed.status, "failed");
    const [row] = await sql`select last_error, last_success_at from sources where id = ${sourceId}`;
    assert.match(row.last_error, /HTTP 500/);
    assert.deepEqual(row.last_success_at, lastSuccess, "last success is unchanged");
    assert.equal((await staleSources([sourceId])).length, 1, "shown as incomplete coverage");

    const labor = (await getNicheBySlug("employment-labor"))!;
    assert.equal((await nicheFeed(labor, { sourceIds: [sourceId] })).length, 2, "earlier items remain");
    const [run] = await sql`select status, error from refresh_runs where source_id = ${sourceId} order by id desc limit 1`;
    assert.equal(run.status, "failed");

    feed.failWith(null);
    const ok = await refreshSource(sourceId, "manual");
    assert.equal(ok.status, "success");
    const [healed] = await sql`select last_error from sources where id = ${sourceId}`;
    assert.equal(healed.last_error, null);
    assert.equal((await staleSources([sourceId])).length, 0);
  });

  test("paused sources aren't refreshed", async () => {
    await setSourceStatus(sourceId, "paused");
    assert.equal((await refreshSource(sourceId, "manual")).status, "skipped");
    await setSourceStatus(sourceId, "active");
  });
});

describe("workspaces", () => {
  test("follows filter the feed and only accept the niche's sources", async () => {
    const a = await makeMember("a@example.com", "employment-labor", [sourceId]);
    const followed = await followedSourceIds(a.workspace.id);
    const references = await sql<{ id: string }[]>`
      select s.id from sources s join source_niches sn on sn.source_id = s.id
       where sn.niche_id = ${a.niche.id} and s.connector = 'reference' and sn.is_default`;
    assert.ok(followed.includes(sourceId), "the chosen source is followed");
    assert.equal(followed.length, 1 + references.length, "plus the industry's default reference links");
    assert.equal((await nicheFeed(a.niche, { sourceIds: await followedSourceIds(a.workspace.id) })).length, 2);

    const [immOnly] = await sql<{ id: string }[]>`select id from sources where slug = 'uscis-alerts'`;
    await setFollows(a, [immOnly.id]);
    assert.deepEqual(await followedSourceIds(a.workspace.id), [], "a source from another niche is ignored");
    assert.equal((await nicheFeed(a.niche, { sourceIds: [] })).length, 0);
    await setFollows(a, [sourceId]);
  });

  test("bookmarks don't create drafts", async () => {
    const b = await makeMember("b@example.com", "employment-labor", [sourceId]);
    const [item] = await nicheFeed(b.niche, { sourceIds: [sourceId] });
    await setBookmark(b, item.id, true);
    assert.ok((await bookmarkIds(b.workspace.id)).has(item.id));
    assert.equal((await listDrafts(b.workspace.id)).length, 0);
    await setBookmark(b, item.id, false);
    assert.equal((await bookmarkIds(b.workspace.id)).size, 0);
  });

  test("a member can't read or change another workspace's data", async () => {
    const owner = await makeMember("owner@example.com", "employment-labor", [sourceId]);
    const other = await makeMember("other@example.com", "employment-labor", [sourceId]);
    const [item] = await nicheFeed(owner.niche, { sourceIds: [sourceId] });

    const draft = await createDraft(owner, newDesign(item, DEFAULT_BRAND));
    await setBookmark(owner, item.id, true);
    await updateWorkspace(owner, { brand: { ...DEFAULT_BRAND, handle: "@owner" } });

    assert.equal(await getDraft(other.workspace.id, draft.id), null);
    assert.equal(await saveDraft(other, draft.id, { ...draft.design, headline: "hijacked" }), null);
    assert.equal(await deleteDraft(other, draft.id), false);
    await markVerified(other, draft.id, "x");
    assert.equal((await getDraft(owner.workspace.id, draft.id))?.verifiedHash, null, "verify from another workspace has no effect");
    assert.equal((await bookmarkIds(other.workspace.id)).size, 0);
    const [brand] = await sql`select brand from workspaces where id = ${other.workspace.id}`;
    assert.notEqual(brand.brand.handle, "@owner");
    assert.equal((await getDraft(owner.workspace.id, draft.id))?.design.headline, item.title);
  });
});

describe("drafts and verification", () => {
  test("an original post with a reference survives saving and reopening", async () => {
    const m = await makeMember("c@example.com");
    const design = { ...createOriginalDraft(DEFAULT_BRAND), headline: "Free H-1B Q&A on June 12", notes: "Q&A notes" };
    design.references = [{ url: "https://www.uscis.gov/h-1b", label: "uscis.gov" }];
    const created = await createDraft(m, design);
    const reopened = await getDraft(m.workspace.id, created.id);
    assert.equal(reopened?.origin, "original");
    assert.equal(reopened?.design.headline, "Free H-1B Q&A on June 12");
    assert.deepEqual(reopened?.design.references, [{ url: "https://www.uscis.gov/h-1b", label: "uscis.gov" }]);
  });

  test("verification matches content and resets when it changes", async () => {
    const m = await makeMember("d@example.com");
    const design = { ...createOriginalDraft(DEFAULT_BRAND), headline: "Original" };
    const draft = await createDraft(m, design);
    const fp = contentFingerprint(draft.design);
    await markVerified(m, draft.id, fp);
    const saved = await getDraft(m.workspace.id, draft.id);
    assert.equal(saved?.verifiedHash, contentFingerprint(saved!.design), "unlocked");

    const edited = await saveDraft(m, draft.id, { ...saved!.design, headline: "Edited" });
    assert.notEqual(edited?.verifiedHash, contentFingerprint(edited!.design), "locked after a content edit");
    const recolored = normalizeDesign({ ...saved!.design, palette: { background: "#ffffff", ink: "#111111", accent: "#1d4ed8" } });
    assert.equal(contentFingerprint(recolored), fp, "color changes don't relock");
    const newSource = normalizeDesign({ ...saved!.design, references: [{ url: "https://example.com/x", label: "" }] });
    assert.notEqual(contentFingerprint(newSource), fp, "a changed source relocks");
  });

  test("stored designs are rebuilt from known fields", async () => {
    const m = await makeMember("e@example.com");
    const draft = await createDraft(m, { ...createOriginalDraft(DEFAULT_BRAND), headline: "x".repeat(9000), evil: "<script>" } as never);
    assert.equal(draft.design.headline.length, 500);
    assert.equal("evil" in draft.design, false);
  });
});

describe("industries", () => {
  test("tax is seeded as a full industry pack with its own sources", async () => {
    const tax = (await getNicheBySlug("tax"))!;
    assert.equal(tax.settings.templateLabels.alert?.label, "IRS guidance");
    assert.match(tax.settings.aiAudience, /CPAs/);
    const slugs = (await sql<{ slug: string }[]>`
      select s.slug from sources s join source_niches sn on sn.source_id = s.id where sn.niche_id = ${tax.id} order by s.slug`).map((r) => r.slug);
    for (const slug of ["fr-tax", "gnews-irs", "gnews-tax", "fr-public-inspection", "ref-irs-newsroom"]) assert.ok(slugs.includes(slug), slug);
  });

  test("a required disclaimer can be reworded but not removed; an industry without one allows none", async () => {
    const m = await makeMember("tax@example.com", "tax");
    const draft = await createDraft(m, { ...createOriginalDraft(DEFAULT_BRAND, m.niche.settings), headline: "Deadline reminder", disclaimer: "" });
    assert.match(draft.design.disclaimer, /not tax or legal advice/, "restored on create");
    const reworded = await saveDraft(m, draft.id, { ...draft.design, disclaimer: "Not advice. See irs.gov." });
    assert.equal(reworded?.design.disclaimer, "Not advice. See irs.gov.");
    const emptied = await saveDraft(m, draft.id, { ...draft.design, disclaimer: "   " });
    assert.match(emptied!.design.disclaimer, /not tax or legal advice/, "restored on save");

    await sql`update niches set settings = settings || '{"disclaimer": ""}'::jsonb where id = ${m.niche.id}`;
    const relaxed = { ...m, niche: (await getNicheBySlug("tax"))! };
    const open = await saveDraft(relaxed, draft.id, { ...draft.design, disclaimer: "" });
    assert.equal(open?.design.disclaimer, "");
  });
});

describe("migration", () => {
  test("seeded immigration sources keep their slugs, filters, and pinned references", async () => {
    const rows = await sql<{ slug: string; connector: string }[]>`
      select s.slug, s.connector from sources s join source_niches sn on sn.source_id = s.id
      join niches n on n.id = sn.niche_id where n.slug = 'immigration' order by s.slug`;
    const slugs = rows.map((r) => r.slug);
    for (const slug of ["uscis-alerts", "uscis-news", "fr-immigration", "ice-news", "gnews-bulletin", "ref-visa-bulletin"]) {
      assert.ok(slugs.includes(slug), slug);
    }
    assert.equal(rows.filter((r) => r.connector === "reference").length, 4, "four pinned official links");
  });
});

describe("studio images", () => {
  // The smallest valid PNG: a 1x1 transparent pixel.
  const PNG = Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==",
    "base64",
  );

  test("only real images are accepted, by their content rather than their name", () => {
    assert.equal(sniffImageType(PNG), "image/png");
    assert.equal(sniffImageType(new TextEncoder().encode("<svg onload=alert(1)>")), null);
    assert.equal(sniffImageType(new Uint8Array([0xff, 0xd8, 0xff, 0xe0])), "image/jpeg");
  });

  test("images are private to their workspace, and drafts can't point at another workspace's images", async () => {
    const owner = await makeMember("img-owner@example.com");
    const other = await makeMember("img-other@example.com");
    const mine = await saveAsset(owner, { bytes: PNG, mime: "image/png", width: 1, height: 1 });
    const theirs = await saveAsset(other, { bytes: PNG, mime: "image/png", width: 1, height: 1 });

    assert.ok(await getAsset(owner.workspace.id, mine));
    assert.equal(await getAsset(other.workspace.id, mine), null, "another workspace can't fetch it");
    assert.equal(await getAsset(owner.workspace.id, "not-a-uuid"), null);

    const layer = (assetId: string, id: string) => ({ id, assetId, x: 10, y: 20, width: 300, aspect: 1, opacity: 1, front: true });
    const design = {
      ...createOriginalDraft(DEFAULT_BRAND),
      headline: "With pictures",
      background: { assetId: theirs, dim: 0.4, focusY: 30 },
      images: [layer(mine, "a"), layer(theirs, "b")],
    };
    const draft = await createDraft(owner, design);
    assert.equal(draft.design.background, undefined, "a background from another workspace is dropped");
    assert.deepEqual(draft.design.images.map((i) => i.assetId), [mine], "only this workspace's pictures are kept");

    const saved = await saveDraft(owner, draft.id, { ...draft.design, background: { assetId: mine, dim: 0.5, focusY: 50 } });
    assert.equal(saved?.design.background?.assetId, mine);
    const reopened = await getDraft(owner.workspace.id, draft.id);
    assert.deepEqual(reopened?.design.images[0], layer(mine, "a"));
  });

  test("swapping a picture needs a fresh check, but moving it doesn't", async () => {
    const m = await makeMember("img-verify@example.com");
    const a = await saveAsset(m, { bytes: PNG, mime: "image/png", width: 1, height: 1 });
    const b = await saveAsset(m, { bytes: PNG, mime: "image/png", width: 1, height: 1 });
    const base = normalizeDesign({ ...createOriginalDraft(DEFAULT_BRAND), headline: "x", images: [{ id: "p", assetId: a, x: 0, y: 0, width: 200, aspect: 1, opacity: 1, front: true }] });
    const moved = normalizeDesign({ ...base, images: [{ ...base.images[0], x: 300 }] });
    const swapped = normalizeDesign({ ...base, images: [{ ...base.images[0], assetId: b }] });
    assert.equal(contentFingerprint(moved), contentFingerprint(base));
    assert.notEqual(contentFingerprint(swapped), contentFingerprint(base));
  });
});


describe("review regressions", () => {
  test("a stale scheduler candidate is skipped after another worker refreshed it", async () => {
    const before = feed.requests();
    await sql`update sources set next_run_at = now() - interval '1 minute' where id = ${sourceId}`;
    assert.equal((await refreshSource(sourceId, "schedule")).status, "success");
    assert.equal((await refreshSource(sourceId, "schedule")).status, "skipped");
    assert.equal(feed.requests() - before, 1);
    assert.equal((await refreshSource(sourceId, "manual")).status, "success", "manual refresh bypasses schedule");
  });

  test("concurrent AI jobs reserve quota atomically and deduplicate across processes", async () => {
    const ctx = await makeMember("quota@example.com");
    const old = process.env.AI_DRAFTS_PER_WORKSPACE_PER_DAY;
    const hourly = process.env.AI_DRAFT_HOURLY_LIMIT;
    process.env.AI_DRAFTS_PER_WORKSPACE_PER_DAY = "1";
    process.env.AI_DRAFT_HOURLY_LIMIT = "1000";
    try {
      const results = await Promise.allSettled([reserveAiDraft(ctx, "quota-a"), reserveAiDraft(ctx, "quota-b")]);
      assert.equal(results.filter((r) => r.status === "fulfilled").length, 1);
      assert.equal(results.filter((r) => r.status === "rejected").length, 1);
      const [usage] = await sql`select count(*)::int as n from ai_usage where workspace_id = ${ctx.workspace.id}`;
      assert.equal(usage.n, 1);
      process.env.AI_DRAFTS_PER_WORKSPACE_PER_DAY = "10";
      const duplicate = await Promise.allSettled([reserveAiDraft(ctx, "same-key"), reserveAiDraft(ctx, "same-key")]);
      assert.equal(duplicate.filter((r) => r.status === "fulfilled").length, 1);
      assert.equal(duplicate.filter((r) => r.status === "rejected").length, 1);
      const reservation = duplicate.find((r) => r.status === "fulfilled");
      assert.ok(reservation && reservation.status === "fulfilled" && "token" in reservation.value);
      if (reservation.status === "fulfilled" && "token" in reservation.value) await releaseAiDraft("same-key", reservation.value.token);
      await sql`insert into ai_drafts (key, draft) values ('cached-key', '{"headline":"saved"}'::jsonb)`;
      process.env.AI_DRAFTS_PER_WORKSPACE_PER_DAY = "0";
      assert.ok("cached" in await reserveAiDraft(ctx, "cached-key"), "cached drafts cost no quota");
      process.env.AI_DRAFT_HOURLY_LIMIT = "0";
      process.env.AI_DRAFTS_PER_WORKSPACE_PER_DAY = "100";
      await assert.rejects(reserveAiDraft(ctx, "global-limit"), /hourly/);
    } finally {
      if (old === undefined) delete process.env.AI_DRAFTS_PER_WORKSPACE_PER_DAY; else process.env.AI_DRAFTS_PER_WORKSPACE_PER_DAY = old;
      if (hourly === undefined) delete process.env.AI_DRAFT_HOURLY_LIMIT; else process.env.AI_DRAFT_HOURLY_LIMIT = hourly;
    }
  });

  test("industry guidance changes invalidate saved AI keys", () => {
    const subject = { title: "Update", publisher: "Agency", kind: "update" };
    const a = draftKey(JSON.stringify(subject), "source", { ...DEFAULT_INDUSTRY_SETTINGS, aiGuidance: "Be neutral" });
    const b = draftKey(JSON.stringify(subject), "source", { ...DEFAULT_INDUSTRY_SETTINGS, aiGuidance: "Use new guidance" });
    assert.notEqual(a, b);
  });

  test("image quotas are atomic, cleanup keeps referenced assets and recent uploads", async () => {
    const ctx = await makeMember("assets@example.com");
    const input = { bytes: new Uint8Array([137, 80, 78, 71]), mime: "image/png" as const, width: 10, height: 10 };
    const kept = await saveAsset(ctx, input);
    const unused = await saveAsset(ctx, input);
    const recent = await saveAsset(ctx, input);
    const design = { ...createOriginalDraft({ ...DEFAULT_BRAND }), background: { assetId: kept, dim: 0.3, focusY: 50 } };
    await createDraft(ctx, design);
    await sql`update assets set created_at = now() - interval '8 days' where id = any(${[kept, unused]}::uuid[])`;
    await cleanupUnusedAssets(ctx.workspace.id);
    const remaining = await sql<{ id: string }[]>`select id from assets where workspace_id = ${ctx.workspace.id}`;
    assert.deepEqual(remaining.map((r) => r.id).sort(), [kept, recent].sort());
    await sql`insert into assets (workspace_id, mime, bytes, width, height)
      select ${ctx.workspace.id}, 'image/png', decode('89504e47', 'hex'), 1, 1 from generate_series(1, 58)`;
    const uploads = await Promise.allSettled([saveAsset(ctx, input), saveAsset(ctx, input)]);
    assert.equal(uploads.filter((r) => r.status === "fulfilled").length, 1);
    assert.equal(uploads.filter((r) => r.status === "rejected").length, 1);
    // Fill storage with one old row so the storage ceiling is checked independently of rate.
    await sql`update assets set bytes = decode(repeat('00', 100000000), 'hex'), created_at = now() - interval '2 hours' where id = ${kept}`;
    await assert.rejects(saveAsset(ctx, input), AssetLimitError);
  });

  test("admin allowlist remains a registration reservation, not a user privilege", () => {
    const previous = process.env.PLATFORM_ADMIN_EMAILS;
    try {
      process.env.PLATFORM_ADMIN_EMAILS = " ADMIN@example.com ";
      assert.equal(reservedAdminEmails().has("admin@example.com"), true);
    } finally {
      if (previous === undefined) delete process.env.PLATFORM_ADMIN_EMAILS; else process.env.PLATFORM_ADMIN_EMAILS = previous;
    }
  });
});
