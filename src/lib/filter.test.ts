import assert from "node:assert/strict";
import { test } from "node:test";
import { isRelevant, parseDate, splitPublisher, stripHtml, tagItem } from "./filter";
import { mergeItems } from "./store";
import type { UpdateItem } from "./types";

test("keeps real news that names a form", () => {
  assert.ok(isRelevant("USCIS Extends I-765 Validity Period for Asylum Applicants"));
  assert.ok(isRelevant("USCIS to require I-693 medical exam earlier"));
});

test("drops evergreen form and guide pages", () => {
  for (const title of [
    "N-400, Application for Naturalization",
    "G-1145, E-Notification of Application/Petition Acceptance",
    "N-565, Application for Replacement Naturalization/Citizenship Document",
    "I-485, Application to Register Permanent Residence or Adjust Status",
    "Calculate Your Fees",
    "Handbook for Employers M-274",
    "Agency Information Collection Activities; New Collection",
    "60-Day Notice of Proposed Information Collection: DS-864E, Request for",
    "Privacy Act of 1974; System of Records",
  ]) {
    assert.equal(isRelevant(title, "", "", true), false, title);
  }
});

test("matches word variants and ignores lookalikes", () => {
  assert.ok(isRelevant("Deportation flights resume"));
  assert.ok(isRelevant("Man deported after hearing"));
  assert.ok(isRelevant("ICE raids reported in Chicago"));
  assert.equal(isRelevant("Black ice warning on highways"), false);
  assert.equal(isRelevant("Debris removal assistance for flood victims"), false);
  assert.equal(isRelevant("How to opt out of marketing email"), false);
});

test("ignores trade notices that only mention DHS", () => {
  assert.equal(isRelevant("Uyghur Forced Labor Prevention Act Entity List", "DHS adds entities"), false);
  assert.equal(isRelevant("Canadian citizenship law leaves permanent resident applicants in limbo"), false);
});

test("enforcement tag comes from the title, not the summary", () => {
  assert.ok(tagItem("Six Charged in Large-Scale Marriage Fraud Ring").includes("enforcement"));
  assert.ok(tagItem("Attorney Pleads Guilty to Wire Fraud").includes("enforcement"));
  assert.equal(tagItem("Removal of Automatic Extensions for Certain EADs").includes("enforcement"), false);
  assert.equal(tagItem("Optional Practical Training Fees", "fraud and removal").includes("enforcement"), false);
});

test("blocks payment-network Visa", () => {
  assert.equal(isRelevant("Visa Inc. stock price jumps"), false);
  assert.equal(isRelevant("Best visa credit card rewards"), false);
});

test("trusted sources skip topic match but not evergreen rules", () => {
  assert.ok(isRelevant("USCIS Opens Office in Charlotte", "", "", true));
  assert.ok(isRelevant("Office opening in Charlotte", "", "", true));
  assert.equal(isRelevant("N-600, Application for Certificate of Citizenship", "", "", true), false);
});

test("parseDate returns null instead of throwing", () => {
  assert.equal(parseDate("garbage"), null);
  assert.equal(parseDate(undefined), null);
  assert.equal(parseDate("Tue, 03 Nov 26 14:13:26 -0500"), "2026-11-03T19:13:26.000Z");
});

test("splitPublisher separates Google News suffix", () => {
  assert.deepEqual(splitPublisher("Big story - Reuters", "Reuters"), {
    title: "Big story",
    publisher: "Reuters",
  });
  assert.deepEqual(splitPublisher("Big story - Reuters"), { title: "Big story", publisher: "Reuters" });
});

test("stripHtml removes tags and decodes entities", () => {
  assert.equal(stripHtml("<p>A &amp; B&rsquo;s</p>"), "A & B’s");
});

test("tagItem tags fees and enforcement", () => {
  const tags = tagItem("USCIS Adjusts EB-5 Fees");
  assert.ok(tags.includes("fees"));
  assert.ok(tags.includes("green-card"));
  assert.ok(tagItem("Alien indicted in fraud scheme").includes("enforcement"));
  assert.deepEqual(tagItem("Something else"), ["general"]);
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

test("mergeItems collapses the same story within the window, preferring official", () => {
  const merged = mergeItems(
    [item({ id: "a" })],
    [
      item({
        id: "b",
        url: "https://www.uscis.gov/newsroom/alerts/tps",
        sourceTier: "official",
        publishedAt: "2026-10-03T12:00:00.000Z",
      }),
    ],
  );
  assert.equal(merged.length, 1);
  assert.equal(merged[0].id, "b");
});

test("mergeItems keeps same title outside the window and sorts newest first", () => {
  const merged = mergeItems(
    [item({ id: "a" })],
    [item({ id: "b", publishedAt: "2026-10-20T12:00:00.000Z" })],
  );
  assert.deepEqual(merged.map((i) => i.id), ["b", "a"]);
});
