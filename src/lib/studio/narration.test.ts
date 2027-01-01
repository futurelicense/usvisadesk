import assert from "node:assert/strict";
import { test } from "node:test";
import { buildSsml, captionWindow, defaultNarration, normalizeNarration, splitSentences, wordCues } from "./narration";
import { MIN_SCENE, planTimedScenes } from "./reel";

test("the default script uses only the post's own words", () => {
  const n = defaultNarration({ headline: "Fees rise on March 1", stat: "$715", badge: "New fee", body: "The fee applies to new filings." }, "@hopperlaw", "Source: USCIS · Dec 30, 2026");
  assert.equal(n.hook, "Fees rise on March 1.");
  assert.equal(n.figure, "New fee: $715.");
  assert.equal(n.details, "The fee applies to new filings.");
  assert.equal(n.outro, "Source: USCIS, Dec 30, 2026. Follow @hopperlaw for more updates.");
  assert.equal(defaultNarration({ headline: "", stat: "", badge: "", body: "" }, "", "").figure, "");
});

test("sentences split without breaking abbreviations or figures", () => {
  assert.deepEqual(splitSentences("U.S. fees rise to $4.2 million. Filing opens May 1! Check the source."), [
    "U.S. fees rise to $4.2 million.",
    "Filing opens May 1!",
    "Check the source.",
  ]);
  assert.deepEqual(splitSentences("  "), []);
});

test("word cues fill the clip in order, longer words taking longer", () => {
  const cues = wordCues("A longer sentence here", 2, 2);
  assert.equal(cues.length, 4);
  assert.ok(cues[0].start >= 2 && cues.at(-1)!.end <= 4);
  for (let i = 1; i < cues.length; i++) assert.ok(cues[i].start >= cues[i - 1].end - 0.001);
  assert.ok(cues[1].end - cues[1].start > cues[0].end - cues[0].start);
});

test("captions never run across two sentences", () => {
  const cues = [...wordCues("Fees rise March 1.", 0, 2, 0), ...wordCues("Requests sent before then.", 2, 2, 1)];
  const at = captionWindow(cues, cues[4].start + 0.01)!;
  assert.deepEqual(at.words.map((w) => w.word), ["Requests", "sent", "before", "then."]);
  assert.equal(at.active, 0);
});

test("captions show a few words and light the one being spoken", () => {
  const cues = wordCues("one two three four five six", 0, 3);
  const at = captionWindow(cues, cues[5].start + 0.01)!;
  assert.deepEqual(at.words.map((w) => w.word), ["five", "six"]);
  assert.equal(at.active, 1);
  assert.equal(captionWindow(cues, 10), null);
});

test("speech requests escape the text and only accept known voices", () => {
  const ssml = buildSsml(`Fees <rise> & "change"`, "en-NG-EzinneNeural");
  assert.match(ssml, /Fees &lt;rise&gt; &amp; &quot;change&quot;/);
  assert.match(ssml, /xml:lang="en-NG"/);
  assert.throws(() => buildSsml("hi", "en-US-Evil\"/><x"));
});

test("timed scenes run as long as their narration, with a minimum", () => {
  const scenes = planTimedScenes({ stat: "$715", body: "x" }, { hook: 3, stat: 0.5, details: 6, outro: 2 });
  assert.deepEqual(scenes.map((s) => s.kind), ["hook", "stat", "details", "outro"]);
  assert.ok(scenes[1].end - scenes[1].start >= MIN_SCENE - 0.001);
  assert.ok(scenes[2].end - scenes[2].start > 6);
  assert.equal(scenes[0].start, 0);
});

test("saved narration is trimmed to safe lengths", () => {
  assert.equal(normalizeNarration(null), undefined);
  const n = normalizeNarration({ hook: "x".repeat(900), figure: 3 })!;
  assert.equal(n.hook.length, 500);
  assert.equal(n.figure, "");
});
