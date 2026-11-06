import assert from "node:assert/strict";
import { test } from "node:test";
import { findUnverifiedFigures, quoteAppearsInSource } from "./grounding";

const SOURCE =
  "On October 14, 2026, DHS raised the fee to $103,265 for Form I-129 petitions. About 12.5% of filers are affected. Comments are due Dec. 15.";

test("accepts figures that are in the source, in any format", () => {
  assert.deepEqual(
    findUnverifiedFigures(
      ["The fee is $103,265 on Form I-129, effective Oct. 14, 2026. Comments due December 15. 12.5% affected."],
      SOURCE,
    ),
    [],
  );
});

test("flags figures that are not in the source", () => {
  const flagged = findUnverifiedFigures(["The fee is $105,000 for Form I-140, effective November 2, 2026."], SOURCE);
  for (const expected of ["$105,000", "I-140", "November 2, 2026"]) {
    assert.ok(flagged.includes(expected), `${expected} in ${flagged.join(" | ")}`);
  }
});

test("a number inside a longer number does not count as a match", () => {
  assert.deepEqual(findUnverifiedFigures(["103 petitions"], "The fee is $103,265."), ["103"]);
});

test("the right month is required for a date", () => {
  assert.deepEqual(findUnverifiedFigures(["March 14"], SOURCE), ["March 14"]);
});

test("a wrong year on a date is flagged once, as the whole date", () => {
  assert.deepEqual(findUnverifiedFigures(["Effective October 14, 2031."], SOURCE), ["October 14, 2031"]);
});

test("a shorter day inside a longer one does not count", () => {
  assert.deepEqual(findUnverifiedFigures(["October 1"], SOURCE), ["October 1"]);
});

test("ignores single digits used in ordinary sentences", () => {
  assert.deepEqual(findUnverifiedFigures(["There are 3 steps."], SOURCE), []);
});

test("finds a quote despite case, spacing, and quote style changes", () => {
  const source = "The agency said “this rule   takes effect” next month.";
  assert.ok(quoteAppearsInSource('"This rule takes effect"', source));
  assert.equal(quoteAppearsInSource("this rule is final", source), false);
  assert.equal(quoteAppearsInSource("", source), false);
});
