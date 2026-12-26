import assert from "node:assert/strict";
import { test } from "node:test";
import type { FeedItem } from "./catalog";
import { applyView, countBy, groupByDay, initials, readFeedView, timeAgo, viewHref, type FeedView } from "./feed-view";

const NOW = new Date("2026-11-28T18:00:00.000Z");

function item(over: Partial<FeedItem>): FeedItem {
  return {
    id: "a",
    title: "USCIS adjusts fees",
    summary: "",
    url: "https://www.uscis.gov/a",
    publishedAt: "2026-11-28T15:00:00.000Z",
    sourceName: "USCIS Alerts",
    sourceTier: "official",
    tags: ["fees"],
    sources: [{ id: "s1", name: "USCIS Alerts" }],
    ...over,
  };
}

const ITEMS = [
  item({ id: "a" }),
  item({ id: "b", title: "Senate passes visa bill", sourceTier: "news", tags: ["policy"], publishedAt: "2026-11-27T15:00:00.000Z", sources: [{ id: "s2", name: "NPR" }] }),
  item({ id: "c", title: "Old fee notice", publishedAt: "2026-10-01T15:00:00.000Z" }),
];

const view = (over: Partial<FeedView> = {}): FeedView => ({ range: "90d", limit: 40, ...over });

test("reads only valid settings from the URL", () => {
  const v = readFeedView({ tier: "bogus", topic: "fees", source: "nope", range: "7d", limit: "9999", q: "  visa " }, { topics: ["fees"], sources: ["s1"] });
  assert.deepEqual(v, { lane: undefined, tier: undefined, topic: "fees", source: undefined, q: "visa", range: "7d", limit: 400 });
  assert.equal(readFeedView({}, { topics: [], sources: [] }).range, "90d");
});

test("filters combine, and one filter can be left out for counting", () => {
  assert.deepEqual(applyView(ITEMS, view({ tier: "official" }), NOW).map((i) => i.id), ["a", "c"]);
  assert.deepEqual(applyView(ITEMS, view({ range: "7d" }), NOW).map((i) => i.id), ["a", "b"]);
  assert.deepEqual(applyView(ITEMS, view({ range: "today" }), NOW).map((i) => i.id), ["a"]);
  assert.deepEqual(applyView(ITEMS, view({ q: "visa SENATE" }), NOW).map((i) => i.id), ["b"]);
  assert.deepEqual(applyView(ITEMS, view({ tier: "official" }), NOW, "tier").map((i) => i.id), ["a", "b", "c"]);
  const tiers = countBy(applyView(ITEMS, view({ tier: "official" }), NOW, "tier"), (i) => [i.sourceTier]);
  assert.equal(tiers.get("news"), 1);
});

test("links keep the view and reset paging when a filter changes", () => {
  const v = view({ topic: "fees", limit: 80 });
  assert.equal(viewHref(v, { tier: "news" }), "/updates?tier=news&topic=fees");
  assert.equal(viewHref(v, { limit: 120 }), "/updates?topic=fees&limit=120");
  assert.equal(viewHref(view(), {}), "/updates");
  // Switching lanes drops the old lane's topic and source filters but keeps the rest.
  assert.equal(viewHref({ ...v, tier: "official", lane: "immigration", source: "s1" }, { lane: "tax" }), "/updates?lane=tax&tier=official");
});

test("groups by day with friendly labels", () => {
  const groups = groupByDay(ITEMS, NOW);
  assert.deepEqual(groups.map((g) => g.label), ["Today", "Yesterday", "Thursday, Oct 1"]);
});

test("small display helpers", () => {
  assert.equal(timeAgo("2026-11-28T17:30:00.000Z", NOW), "30 min ago");
  assert.equal(timeAgo("2026-11-27T12:00:00.000Z", NOW), "yesterday");
  assert.equal(initials("USCIS Alerts"), "UA");
  assert.equal(initials("Variety"), "VA");
  assert.equal(initials("Federal Register · Immigration agencies"), "FR");
  assert.equal(initials("아시아경제"), "아");
  assert.equal(initials(""), "?");
});
