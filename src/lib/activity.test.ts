import assert from "node:assert/strict";
import { test } from "node:test";
import { clampGoal, progressLine, streak } from "./activity";

test("streak counts weeks in a row that met the goal", () => {
  assert.equal(streak([3, 3, 4, 3], 3), 4);
  assert.equal(streak([3, 1, 4, 3], 3), 2);
  assert.equal(streak([0, 0, 0, 0], 3), 0);
});

test("an unfinished week doesn't break the streak", () => {
  // This week has 1 so far; the streak still counts the previous two weeks.
  assert.equal(streak([0, 3, 5, 1], 3), 2);
  // Once this week meets the goal it counts too.
  assert.equal(streak([0, 3, 5, 3], 3), 3);
});

test("goals are whole numbers from 1 to 14", () => {
  assert.equal(clampGoal("5"), 5);
  assert.equal(clampGoal(0), 1);
  assert.equal(clampGoal(99), 14);
  assert.equal(clampGoal("x"), 3);
});

test("progress lines say what's left, the goal, or how far past it", () => {
  assert.deepEqual(progressLine(1, 3, 0), { title: "Shared", detail: "1 of 3 this week. 2 more to reach your goal." });
  assert.equal(progressLine(3, 3, 1).title, "Weekly goal reached");
  assert.match(progressLine(3, 3, 4).detail, /4 weeks in a row/);
  assert.match(progressLine(5, 3, 2).detail, /2 past your goal/);
});
