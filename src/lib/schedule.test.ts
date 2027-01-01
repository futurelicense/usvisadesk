import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { buildIcs, checkDueAt, groupOf, normalizeChannel, postUrl, quickTimes, toLocalInput } from "./schedule";

describe("scheduling rules", () => {
  const now = new Date(2027, 0, 6, 10, 15); // Wednesday, 10:15 local

  test("a time must be ahead, within a year", () => {
    assert.equal(checkDueAt(new Date(NaN), now), "Pick a date and time.");
    assert.equal(checkDueAt(new Date(now.getTime() - 10 * 60_000), now), "That time has already passed.");
    assert.equal(checkDueAt(new Date(now.getTime() - 2 * 60_000), now), null, "a little drift is fine");
    assert.equal(checkDueAt(new Date(now.getTime() + 400 * 86_400_000), now), "Plan at most a year ahead.");
    assert.equal(checkDueAt(new Date(now.getTime() + 86_400_000), now), null);
  });

  test("quick picks land on round times ahead of now", () => {
    const picks = quickTimes(now);
    assert.deepEqual(
      picks.map((p) => p.label),
      ["In an hour", "Tonight, 7 PM", "Tomorrow, 9 AM", "Monday, 9 AM"],
    );
    assert.equal(toLocalInput(picks[0].at), "2027-01-06T11:30");
    assert.equal(picks[3].at.getDay(), 1);
    for (const p of picks) assert.ok(p.at > now);
    // Late in the evening there's no "tonight".
    assert.ok(!quickTimes(new Date(2027, 0, 6, 18, 0)).some((p) => p.label.startsWith("Tonight")));
    // On a Monday, "Monday" means next week.
    const monday = quickTimes(new Date(2027, 0, 4, 8, 0)).find((p) => p.label.startsWith("Monday"))!;
    assert.equal(monday.at.getDate(), 11);
  });

  test("plans sort into the planner's sections by local day", () => {
    assert.equal(groupOf(new Date(now.getTime() - 1000), now), "due");
    assert.equal(groupOf(new Date(2027, 0, 6, 23, 0), now), "today");
    assert.equal(groupOf(new Date(2027, 0, 7, 0, 30), now), "tomorrow");
    assert.equal(groupOf(new Date(2027, 0, 11, 9, 0), now), "week");
    assert.equal(groupOf(new Date(2027, 0, 20, 9, 0), now), "later");
  });

  test("only known channels are kept", () => {
    assert.equal(normalizeChannel("instagram"), "instagram");
    assert.equal(normalizeChannel("myspace"), "");
    assert.equal(normalizeChannel(undefined), "");
  });

  test("Post now opens the editor on its share step, naming the plan", () => {
    assert.equal(postUrl({ kind: "draft", itemId: "d1", id: "p1" }), "/studio?draft=d1&post=p1");
    assert.equal(postUrl({ kind: "infographic", itemId: "i1", id: "p2" }), "/infographic?id=i1&post=p2");
  });

  test("the calendar file has an alarm, escapes text and folds long lines", () => {
    const ics = buildIcs(
      {
        id: "11111111-2222-3333-4444-555555555555",
        title: "H-1B fee rises; employers, note this",
        dueAt: "2027-01-07T09:00:00.000Z",
        channel: "linkedin",
        note: "Tag the client\nUse the short caption. ".repeat(4),
      },
      "https://app.example.com/studio?draft=abc&post=11111111",
      new Date("2027-01-06T10:00:00Z"),
    );
    const lines = ics.split("\r\n");
    assert.ok(lines.includes("DTSTART:20270107T090000Z"));
    assert.ok(lines.includes("DTEND:20270107T091500Z"));
    assert.ok(lines.includes("TRIGGER:PT0M"));
    assert.ok(ics.includes("SUMMARY:Post on LinkedIn: H-1B fee rises\\; employers\\, note this"));
    assert.ok(ics.includes("Tag the client\\nUse"));
    assert.ok(!/[^\r]\n/.test(ics), "every line ends in CRLF");
    for (const l of lines) assert.ok(new TextEncoder().encode(l).length <= 75, `line too long: ${l}`);
    // Unfolding gives back the original description line.
    assert.ok(ics.replace(/\r\n /g, "").includes("Open it in Syntra: https://app.example.com/studio?draft=abc&post=11111111"));
  });
});
