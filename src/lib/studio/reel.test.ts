import assert from "node:assert/strict";
import { test } from "node:test";
import { detailLines, exitProgress, formatCount, normalizeMotion, parseFigure, planScenes, sceneAt } from "./reel";

test("scenes follow what the post has, and fill the length exactly", () => {
  const full = planScenes({ stat: "$715", body: "Fees rise. Filing opens." }, 12);
  assert.deepEqual(full.map((s) => s.kind), ["hook", "stat", "details", "outro"]);
  assert.equal(full[0].start, 0);
  assert.equal(full.at(-1)!.end, 12);
  for (let i = 1; i < full.length; i++) assert.equal(full[i].start, full[i - 1].end);
  assert.deepEqual(planScenes({ stat: "", body: "" }, 8).map((s) => s.kind), ["hook", "outro"]);
});

test("sceneAt finds the scene for any time, including the ends", () => {
  const scenes = planScenes({ stat: "1", body: "x" }, 12);
  assert.equal(sceneAt(scenes, 0).scene.kind, "hook");
  assert.equal(sceneAt(scenes, 11.99).scene.kind, "outro");
  assert.equal(sceneAt(scenes, 12).scene.kind, "outro");
  assert.equal(sceneAt(scenes, -1).scene.kind, "hook");
});

test("figures count up with their prefix, decimals and separators", () => {
  const fee = parseFigure("$715")!;
  assert.equal(formatCount(fee, 0), "$0");
  assert.equal(formatCount(fee, 1), "$715");
  const months = parseFigure("4.2 months")!;
  assert.equal(formatCount(months, 0.5), "2.1 months");
  assert.equal(formatCount(parseFigure("12,500 jobs")!, 1), "12,500 jobs");
  assert.equal(formatCount(parseFigure("30%")!, 1), "30%");
});

test("dates and form numbers are not counted", () => {
  assert.equal(parseFigure("2026"), null);
  assert.equal(parseFigure("I-130"), null);
  assert.equal(parseFigure("March"), null);
});

test("details split into up to three sentences", () => {
  assert.deepEqual(detailLines("Fees rise on March 1. Old fees apply before then. Filing opens online. Extra."), [
    "Fees rise on March 1.",
    "Old fees apply before then.",
    "Filing opens online.",
  ]);
  assert.deepEqual(detailLines("U.S. employers must file by June."), ["U.S. employers must file by June."]);
});

test("scenes fade out at their end, but the last one never does", () => {
  const s = { kind: "hook" as const, start: 0, end: 3 };
  assert.equal(exitProgress(s, 1, false), 1);
  assert.ok(exitProgress(s, 2.9, false) < 0.5);
  assert.equal(exitProgress(s, 2.99, true), 1);
});

test("saved motion settings are cleaned up", () => {
  assert.equal(normalizeMotion(null), undefined);
  assert.deepEqual(normalizeMotion({ enabled: true, style: "wild", length: 99, voice: "evil", music: "loud" }), {
    enabled: true,
    style: "smooth",
    look: "classic",
    length: 12,
    narrated: false,
    voice: "en-NG-EzinneNeural",
    music: "calm",
    captions: true,
  });
  assert.equal(normalizeMotion({ look: "vaporwave" })!.look, "classic", "an unknown look falls back to Classic");
  assert.equal(normalizeMotion({ look: "news" })!.look, "news");
  const kept = normalizeMotion({ enabled: true, style: "punchy", length: 8, narrated: true, voice: "en-GB-RyanNeural", music: "none", captions: false })!;
  assert.deepEqual([kept.style, kept.length, kept.narrated, kept.voice, kept.music, kept.captions], ["punchy", 8, true, "en-GB-RyanNeural", "none", false]);
});
