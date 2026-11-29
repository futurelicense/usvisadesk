/**
 * Phase 1 acceptance checks that need a database. Run with: npm run test:db
 * Uses the database in PGDATABASE (default usvisadesk_test) and resets it first.
 */
import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";
import { contentFingerprint, normalizeDesign } from "../src/lib/studio/design";
import { createDraft as newDesign, createOriginalDraft, DEFAULT_BRAND } from "../src/lib/studio/draft";
import { createSource, previewSource, readSourceForm, saveAssignment, setSourceStatus } from "../src/server/admin";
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
