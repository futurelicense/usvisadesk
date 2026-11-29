import assert from "node:assert/strict";
import { test } from "node:test";
import { SEED_NICHES } from "../server/seed-data";
import { DEFAULT_INDUSTRY_SETTINGS, normalizeIndustrySettings, paletteFor, templatesFor } from "./industry";
import { formatTopics, parseTopics } from "../server/admin";
import { buildSystemPrompt } from "./studio/ai-draft";
import { normalizeDesign } from "./studio/design";
import { createDraft, createOriginalDraft, DEFAULT_BRAND, PALETTES } from "./studio/draft";
import type { UpdateItem } from "./types";

const tax = normalizeIndustrySettings(SEED_NICHES.find((n) => n.slug === "tax")!.settings);
const immigration = normalizeIndustrySettings(SEED_NICHES.find((n) => n.slug === "immigration")!.settings);

const item: UpdateItem = {
  id: "a",
  title: "IRS announces new interest rates",
  summary: "",
  url: "https://www.irs.gov/x",
  publishedAt: "2026-11-28T12:00:00.000Z",
  sourceName: "IRS Newsroom",
  sourceTier: "official",
  tags: [],
};

test("settings are normalized with safe defaults", () => {
  const s = normalizeIndustrySettings({ defaultPalette: "Nope", templateLabels: { alert: { label: "  " }, bogus: { label: "x" } } });
  assert.equal(s.defaultPalette, DEFAULT_INDUSTRY_SETTINGS.defaultPalette);
  assert.deepEqual(s.templateLabels, {});
  assert.equal(s.requireVerification, true, "checks are required unless turned off");
  assert.equal(normalizeIndustrySettings({ disclaimer: "" }).disclaimer, "", "an empty disclaimer means none");
  assert.equal(normalizeIndustrySettings({ requireVerification: false }).requireVerification, false);
});

test("templates take the industry's names and labels", () => {
  const t = templatesFor(tax);
  assert.equal(t.alert.label, "IRS guidance");
  assert.equal(t.deadline.badge, "Due date");
  assert.equal(t.news.label, "News summary", "unchanged templates keep their defaults");
});

test("drafts use the industry's disclaimer, labels, and colors", () => {
  const draft = createDraft(item, DEFAULT_BRAND, tax);
  assert.equal(draft.badge, "IRS guidance");
  assert.match(draft.disclaimer, /not tax or legal advice/);
  assert.equal(createOriginalDraft(DEFAULT_BRAND, tax).badge, "Client update");
  assert.deepEqual(paletteFor(tax), PALETTES.find((p) => p.label === "Evergreen")!.palette);
  const none = normalizeIndustrySettings({ disclaimer: "" });
  assert.equal(createDraft(item, DEFAULT_BRAND, none).disclaimer, "");
  assert.equal(normalizeDesign({ disclaimer: "" }).disclaimer, "", "an empty disclaimer survives saving");
});

test("the AI prompt names the industry's audience and rules", () => {
  const taxPrompt = buildSystemPrompt(tax);
  assert.match(taxPrompt, /CPAs, enrolled agents, and tax preparers/);
  assert.match(taxPrompt, /Don't calculate amounts the source doesn't give/);
  assert.doesNotMatch(taxPrompt, /noncitizen/, "immigration rules stay with immigration");
  assert.match(buildSystemPrompt(immigration), /noncitizen/);
  assert.match(buildSystemPrompt(), /Use only facts stated in the source/);
});

test("industry topics survive a form round trip with browser line breaks", () => {
  const topics = SEED_NICHES.find((n) => n.slug === "tax")!.topics;
  const submitted = formatTopics(topics).replace(/\n/g, "\r\n");
  assert.deepEqual(parseTopics(submitted), topics);
});

test("topic ids are kept when labels change, and new topics get one", () => {
  const parsed = parseTopics("Rules and guidance [guidance]: rule*\r\nBrand new topic: alpha, beta\r\nEnforcement [enforcement] (title): fraud");
  assert.deepEqual(parsed.map((t) => t.slug), ["guidance", "brand-new-topic", "enforcement"]);
  assert.equal(parsed[2].titleOnly, true);
});

// Starter packs -------------------------------------------------------------

import { passesFilters, topicsFor } from "./catalog";
import { contrastRatio } from "./studio/draft";
import { SEED_SOURCES } from "../server/seed-data";

const pack = (slug: string) => SEED_NICHES.find((n) => n.slug === slug)!;
const filterFor = (source: string, niche: string) => SEED_SOURCES.find((s) => s.slug === source)!.niches[niche];
const keeps = (source: string, niche: string, title: string) =>
  passesFilters({ title, summary: "" }, filterFor(source, niche), topicsFor({ title, summary: "" }, pack(niche).topics));

test("the four starter packs are complete", () => {
  for (const slug of ["technology", "politics", "entertainment", "fashion"]) {
    const p = pack(slug);
    assert.ok(p.topics.length >= 6, `${slug} topics`);
    const sources = SEED_SOURCES.filter((s) => s.niches[slug] && s.connector !== "reference");
    assert.ok(sources.length >= 6, `${slug} has ${sources.length} sources`);
    assert.ok(SEED_SOURCES.some((s) => s.niches[slug] && s.connector === "reference"), `${slug} pinned links`);
  }
});

test("only politics keeps a disclaimer and a required check", () => {
  for (const slug of ["technology", "entertainment", "fashion"]) {
    assert.equal(pack(slug).settings.disclaimer, "");
    assert.equal(pack(slug).settings.requireVerification, false);
  }
  assert.ok(pack("politics").settings.disclaimer);
  assert.equal(pack("politics").settings.requireVerification, true);
  assert.match(pack("politics").settings.aiGuidance, /neutral/);
});

test("shopping roundups are filtered out of news feeds", () => {
  assert.equal(keeps("wired", "technology", "The Best Hatch Black Friday Deals (2026)"), false);
  assert.ok(keeps("wired", "technology", "OpenAI's new countersuit accuses Apple"));
  assert.equal(keeps("harpers-bazaar", "fashion", "The 50 Best Black Friday 2026 Fragrance Deals"), false);
  assert.equal(keeps("rolling-stone", "entertainment", "Always Be Prepared With the Best Earthquake Alert Alarms"), false);
  assert.ok(keeps("variety", "entertainment", "Studio inks first-look deal with director"));
});

test("Hypebeast keeps fashion headlines only", () => {
  assert.ok(keeps("hypebeast", "fashion", "Nike and Stussy unveil new sneaker collab"));
  assert.equal(keeps("hypebeast", "fashion", "Apple TV Officially Picks up 'Ted Lasso' for a Fifth Season"), false);
});

test("pack topics tag typical headlines", () => {
  const tags = (slug: string, title: string) => topicsFor({ title, summary: "" }, pack(slug).topics);
  assert.ok(tags("technology", "OpenAI launches new ChatGPT model").includes("ai"));
  assert.ok(tags("politics", "Senate passes spending bill").includes("congress"));
  assert.ok(tags("entertainment", "Album tops the Billboard chart").includes("music"));
  assert.ok(tags("fashion", "Chanel names new creative director").includes("brands"));
});

test("every palette keeps text readable", () => {
  for (const p of PALETTES) assert.ok(contrastRatio(p.palette.background, p.palette.ink) >= 7, p.label);
});
