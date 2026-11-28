import assert from "node:assert/strict";
import { test } from "node:test";
import { SEED_NICHES, SEED_SOURCES } from "../server/seed-data";
import {
  buildFeed,
  compileKeyword,
  dedupeStories,
  matchesAny,
  parseKeywordList,
  passesFilters,
  topicsFor,
  type AssignmentFilters,
  type StoredUpdate,
} from "./catalog";
import { escapeStrayAmpersands } from "../server/connectors";
import { isLowQuality, parseDate, splitPublisher, stripHtml } from "./filter";
import type { UpdateItem } from "./types";

// The immigration rules used to be code. These cases are the old regression tests, now run
// against the seeded data, so moving the rules into the database changed nothing.

const immigration = SEED_NICHES.find((n) => n.slug === "immigration")!;
const labor = SEED_NICHES.find((n) => n.slug === "employment-labor")!;
const filtersFor = (slug: string, niche = "immigration"): AssignmentFilters =>
  SEED_SOURCES.find((s) => s.slug === slug)!.niches[niche];

/** As the old isRelevant(title) on a broad source: Google News uses the topical filters. */
const relevant = (title: string, summary = "", source = "gnews-greencard") => {
  const item = { title, summary };
  return !isLowQuality(title) && passesFilters(item, filtersFor(source), topicsFor(item, immigration.topics));
};

test("keyword rules: case, hyphens, wildcards, acronyms", () => {
  assert.ok(matchesAny("New H1B rules", ["H-1B"]));
  assert.ok(matchesAny("new h-1b rules", ["H-1B"]));
  assert.ok(matchesAny("Deportation flights resume", ["deport*"]));
  assert.ok(matchesAny("ICE raids reported", ["ICE"]));
  assert.equal(matchesAny("Black ice warning", ["ICE"]), false);
  assert.equal(matchesAny("opportunity", ["OPT"]), false);
  assert.equal(matchesAny("Visas", ["visa"]), false, "whole words only unless a * is used");
  assert.ok(matchesAny("Comments due", ["comments due"]));
  assert.equal(compileKeyword("   "), null);
  assert.deepEqual(parseKeywordList("a, b\nb, ,c"), ["a", "b", "c"]);
});

test("keeps real news that names a form", () => {
  assert.ok(relevant("USCIS Extends I-765 Validity Period for Asylum Applicants"));
  assert.ok(relevant("USCIS to require I-693 medical exam earlier"));
});

test("drops evergreen form and guide pages from every source", () => {
  for (const title of [
    "N-400, Application for Naturalization",
    "G-1145, E-Notification of Application/Petition Acceptance",
    "I-485, Application to Register Permanent Residence or Adjust Status",
    "Calculate Your Fees",
    "Handbook for Employers M-274",
    "Agency Information Collection Activities; New Collection",
    "60-Day Notice of Proposed Information Collection: DS-864E, Request for",
    "Privacy Act of 1974; System of Records",
  ]) {
    assert.ok(isLowQuality(title), title);
  }
});

test("matches word variants and ignores lookalikes", () => {
  assert.ok(relevant("Deportation flights resume"));
  assert.ok(relevant("Man deported after hearing"));
  assert.ok(relevant("ICE raids reported in Chicago"));
  assert.equal(relevant("Black ice warning on highways"), false);
  assert.equal(relevant("Debris removal assistance for flood victims"), false);
  assert.equal(relevant("How to opt out of marketing email"), false);
});

test("blocks payment-network Visa and other countries", () => {
  assert.equal(relevant("Visa Inc. stock price jumps"), false);
  assert.equal(relevant("Best visa credit card rewards"), false);
  assert.equal(relevant("Canadian citizenship law leaves permanent resident applicants in limbo"), false);
  assert.equal(relevant("Uyghur Forced Labor Prevention Act Entity List", "DHS adds entities"), false);
});

test("agency feeds keep everything except the exclusions", () => {
  assert.ok(relevant("Office opening in Charlotte", "", "uscis-alerts"));
  assert.equal(relevant("Visa Inc. stock price jumps", "", "uscis-alerts"), false);
});

test("title-only filters narrow broad newsrooms", () => {
  assert.ok(relevant("ICE arrests alien wanted in Honduras", "", "ice-news"));
  assert.equal(relevant("Time runs out for Rolex counterfeiters", "", "ice-news"), false);
  assert.ok(relevant("DOL announces H-2B wage changes", "", "dol-news"));
  assert.equal(relevant("Unemployment Insurance Weekly Claims Report", "", "dol-news"), false);
});

test("the same feed serves two niches with different filters", () => {
  const item = { title: "Unemployment Insurance Weekly Claims Report", summary: "" };
  const laborFilters = filtersFor("dol-news", "employment-labor");
  assert.equal(passesFilters(item, laborFilters, topicsFor(item, labor.topics)), false, "excluded for labor");
  const wage = { title: "DOL recovers back wages for workers", summary: "" };
  assert.ok(passesFilters(wage, laborFilters, topicsFor(wage, labor.topics)));
  assert.equal(relevant(wage.title, "", "dol-news"), false, "not an immigration story");
});

test("topics come from niche data; enforcement uses titles only", () => {
  const tags = (title: string, summary = "") => topicsFor({ title, summary }, immigration.topics);
  assert.ok(tags("USCIS Adjusts EB-5 Fees").includes("fees"));
  assert.ok(tags("USCIS Adjusts EB-5 Fees").includes("green-card"));
  assert.ok(tags("Six Charged in Large-Scale Marriage Fraud Ring").includes("enforcement"));
  assert.ok(tags("Attorney Pleads Guilty to Wire Fraud").includes("enforcement"));
  assert.equal(tags("Removal of Automatic Extensions for Certain EADs").includes("enforcement"), false);
  assert.equal(tags("Optional Practical Training Fees", "fraud and removal").includes("enforcement"), false);
  assert.deepEqual(tags("Something else"), ["general"]);
  assert.ok(topicsFor({ title: "x", summary: "" }, immigration.topics, ["pre-publication"]).includes("pre-publication"));
});

test("location filters keep only matching places", () => {
  const item = { title: "Raids reported in Texas", summary: "" };
  assert.ok(passesFilters(item, { locations: ["Texas"] }, []));
  assert.equal(passesFilters(item, { locations: ["Ohio"] }, []), false);
});

function stored(over: Partial<StoredUpdate & { sourceIds: string[] }>) {
  return {
    id: "a",
    title: "TPS update for El Salvador",
    summary: "",
    url: "https://news.google.com/rss/articles/a",
    publishedAt: "2026-10-01T12:00:00.000Z",
    publisher: "x",
    sourceIds: ["news"],
    ...over,
  };
}

test("buildFeed applies each source's filters and prefers official copies", () => {
  const assignments = [
    { sourceId: "news", sourceName: "News", tier: "news" as const, filters: {}, alwaysTopics: [] },
    { sourceId: "gov", sourceName: "USCIS", tier: "official" as const, filters: { exclude: ["drop me"] }, alwaysTopics: ["pre-publication"] },
  ];
  const feed = buildFeed(
    [
      stored({ id: "a" }),
      stored({ id: "b", url: "https://www.uscis.gov/tps", sourceIds: ["gov"], publishedAt: "2026-10-02T12:00:00.000Z" }),
      stored({ id: "c", title: "Please drop me", sourceIds: ["gov"] }),
      stored({ id: "d", title: "Not ours", sourceIds: ["other"] }),
    ],
    assignments,
    immigration.topics,
  );
  assert.deepEqual(feed.map((i) => i.id), ["b"]);
  assert.equal(feed[0].sourceTier, "official");
  assert.ok(feed[0].tags.includes("pre-publication"));
});

function item(over: Partial<UpdateItem>): UpdateItem {
  return {
    id: "a",
    title: "TPS update for El Salvador",
    summary: "",
    url: "https://news.google.com/rss/articles/a",
    publishedAt: "2026-10-01T12:00:00.000Z",
    sourceName: "x",
    sourceTier: "news",
    tags: ["tps"],
    ...over,
  };
}

test("dedupeStories keeps the same title outside the window, newest first", () => {
  const merged = dedupeStories([item({ id: "a" }), item({ id: "b", publishedAt: "2026-10-20T12:00:00.000Z" })]);
  assert.deepEqual(merged.map((i) => i.id), ["b", "a"]);
});

test("text helpers", () => {
  assert.equal(parseDate("garbage"), null);
  assert.equal(parseDate("Tue, 03 Nov 26 14:13:26 -0500"), "2026-11-03T19:13:26.000Z");
  assert.deepEqual(splitPublisher("Big story - Reuters", "Reuters"), { title: "Big story", publisher: "Reuters" });
  assert.equal(stripHtml("<p>A &amp; B&rsquo;s</p>"), "A & B’s");
});

test("bare ampersands in feeds are escaped, real entities are kept", () => {
  assert.equal(escapeStrayAmpersands("<t>Jobs & Training &amp; More &#38; &#x26;</t>"), "<t>Jobs &amp; Training &amp; More &#38; &#x26;</t>");
});
