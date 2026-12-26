import assert from "node:assert/strict";
import { test } from "node:test";
import { contentFingerprint, normalizeDesign } from "./design";

test("a changed attribution label requires a fresh verification", () => {
  const original = normalizeDesign({ origin: "original", references: [{ url: "https://example.com/article", label: "Example News" }] });
  const changed = { ...original, references: [{ ...original.references[0], label: "USCIS" }] };
  assert.notEqual(contentFingerprint(original), contentFingerprint(changed));
  assert.equal(contentFingerprint(original), contentFingerprint({ ...original, font: "classic" }));
});
