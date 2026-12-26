import assert from "node:assert/strict";
import { test } from "node:test";
import type { UpdateItem } from "../types";
import {
  applyAiDraft,
  buildCaption,
  cleanBody,
  contrastRatio,
  createDraft,
  DEFAULT_BRAND,
  DISCLAIMER,
  extractStat,
  formatHashtags,
  shareText,
  isDraggable,
  pickTemplate,
  readableOn,
  sourceHost,
  sourceLine,
} from "./draft";

function item(over: Partial<UpdateItem>): UpdateItem {
  return {
    id: "a",
    title: "USCIS Opens Asylum Office in Charlotte",
    summary: "",
    url: "https://www.uscis.gov/newsroom/alerts/charlotte",
    publishedAt: "2026-10-09T17:08:41.000Z",
    sourceName: "USCIS Alerts",
    sourceTier: "official",
    tags: ["asylum"],
    ...over,
  };
}

test("picks a template from the item", () => {
  assert.equal(pickTemplate(item({})), "alert");
  assert.equal(pickTemplate(item({ tags: ["fees"] })), "fee");
  assert.equal(pickTemplate(item({ tags: ["visa-bulletin"] })), "bulletin");
  assert.equal(pickTemplate(item({ sourceTier: "news" })), "news");
  assert.equal(pickTemplate(item({ title: "H-1B registration period opens" })), "deadline");
});

test("takes figures only from the source text", () => {
  assert.equal(extractStat("fee", item({ title: "Oppose the $103,265 Fee on H-1B Petitions" })), "$103,265");
  assert.equal(extractStat("fee", item({ title: "USCIS Adjusts EB-5 Fees" })), "");
  assert.equal(extractStat("deadline", item({ summary: "Comments due by December 15, 2026." })), "December 15, 2026");
  assert.equal(extractStat("bulletin", item({ title: "Visa Bulletin for December 2026" })), "December 2026");
  assert.equal(extractStat("bulletin", item({ title: "Visa Bulletin" })), "");
});

test("a draft carries the source wording and the disclaimer", () => {
  const draft = createDraft(item({ summary: "A new office." }), DEFAULT_BRAND);
  assert.equal(draft.headline, "USCIS Opens Asylum Office in Charlotte");
  assert.equal(draft.body, "A new office.");
  assert.equal(draft.disclaimer, DISCLAIMER);
});

test("the source line names the publisher and date", () => {
  assert.equal(sourceLine(item({})), "Source: USCIS Alerts · Oct 9, 2026");
});

test("source links are shown only when they are direct", () => {
  assert.equal(sourceHost("https://www.uscis.gov/newsroom/x"), "uscis.gov");
  assert.equal(sourceHost("https://news.google.com/rss/articles/abc"), null);
});

test("the caption includes the link and disclaimer", () => {
  const it = item({});
  const caption = buildCaption(createDraft(it, DEFAULT_BRAND), it);
  assert.ok(caption.includes(it.url));
  assert.ok(caption.includes(DISCLAIMER));
});

test("hashtags are tidied and shared after the caption, outside the source check", () => {
  assert.equal(formatHashtags("visa, #travel  ##EB2 h1-b!"), "#visa #travel #EB2 #h1b");
  assert.equal(formatHashtags(undefined), "");
  const it = item({});
  const design = { ...createDraft(it, DEFAULT_BRAND), caption: "New office.", hashtags: "asylum" };
  const text = shareText(design, it);
  assert.ok(text.startsWith("New office."));
  assert.ok(text.endsWith("#asylum"));
  assert.ok(text.includes(it.url));
});

test("draft text never ends mid-word", () => {
  assert.equal(cleanBody("A complete summary."), "A complete summary.");
  assert.equal(
    cleanBody("USCIS announced a new policy for applicants this week. It also changed the depar…"),
    "USCIS announced a new policy for applicants this week.",
  );
  assert.equal(cleanBody("for aliens who fail to depart during a voluntary depar…"), "for aliens who fail to depart during a voluntary…");
  assert.equal(
    cleanBody("Rules from the U.S. Department of Homeland Security for all applicants who file depar…"),
    "Rules from the U.S. Department of Homeland Security for all applicants who file…",
  );
});

const AI_DRAFT = {
  sufficient: true,
  headline: "USCIS opens a Charlotte asylum office",
  whatChanged: "USCIS opened a new asylum office in Charlotte.",
  whoIsAffected: "Asylum applicants in the Carolinas.",
  keyFigure: "",
  caption: "USCIS has opened an asylum office in Charlotte.",
  sourceQuote: "opened",
  missingInfo: "",
  unverifiedFigures: [],
  quoteVerified: true,
  truncated: false,
};

test("an AI draft fills the design and its caption", () => {
  const it = item({});
  const design = applyAiDraft(createDraft(it, DEFAULT_BRAND), AI_DRAFT);
  assert.equal(design.headline, AI_DRAFT.headline);
  assert.ok(design.body.includes("Who's affected: Asylum applicants"));
  const caption = buildCaption(design, it);
  assert.ok(caption.startsWith(AI_DRAFT.caption));
  assert.ok(caption.includes(it.url));
  assert.ok(caption.includes(DISCLAIMER));
});

test("the affected line is left out when the source doesn't say", () => {
  const design = applyAiDraft(createDraft(item({}), DEFAULT_BRAND), { ...AI_DRAFT, whoIsAffected: "" });
  assert.equal(design.body, AI_DRAFT.whatChanged);
});

test("enforcement stories are not labeled as policy alerts", () => {
  const draft = createDraft(item({ tags: ["enforcement"] }), DEFAULT_BRAND);
  assert.equal(draft.badge, "Enforcement");
});

test("badge text stays readable on any accent color", () => {
  assert.equal(readableOn("#5fd0c5"), "#0a1628");
  assert.equal(readableOn("#1d4ed8"), "#ffffff");
  assert.ok(contrastRatio("#000000", "#ffffff") > 20);
});

test("attribution elements cannot be dragged", () => {
  assert.equal(isDraggable("source"), false);
  assert.equal(isDraggable("disclaimer"), false);
  assert.equal(isDraggable("headline"), true);
});
