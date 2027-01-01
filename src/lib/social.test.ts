import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { checkOptions, type PostOptions } from "./social";

const base: PostOptions = { caption: "Fees rise on March 1." };

describe("direct posting rules", () => {
  test("YouTube needs a title, a privacy choice and the made-for-kids answer", () => {
    assert.match(checkOptions("youtube", "video", base)!, /title/);
    assert.match(checkOptions("youtube", "video", { ...base, title: "Fee update" })!, /who can see/);
    assert.match(checkOptions("youtube", "video", { ...base, title: "Fee update", privacy: "public" })!, /made for kids/);
    assert.equal(checkOptions("youtube", "video", { ...base, title: "Fee update", privacy: "public", madeForKids: false }), null);
    assert.match(checkOptions("youtube", "video", { ...base, title: "<b>", privacy: "public", madeForKids: false })!, /< or >/);
    assert.match(checkOptions("youtube", "video", { ...base, title: "x".repeat(101), privacy: "public", madeForKids: false })!, /100/);
  });

  test("YouTube and TikTok take reels only; Instagram takes photos too", () => {
    assert.match(checkOptions("youtube", "image", base)!, /reels only/);
    assert.match(checkOptions("tiktok", "image", base)!, /reels only/);
    assert.equal(checkOptions("instagram", "image", base), null);
  });

  test("TikTok privacy must be one the account offers, and branded content can't be private", () => {
    const creator = {
      nickname: "Pat",
      avatarUrl: "",
      privacyOptions: ["PUBLIC_TO_EVERYONE", "SELF_ONLY"] as ("PUBLIC_TO_EVERYONE" | "SELF_ONLY")[],
      commentDisabled: false,
      duetDisabled: false,
      stitchDisabled: false,
      maxDurationSec: 180,
    };
    assert.match(checkOptions("tiktok", "video", base, creator)!, /who can see/);
    assert.match(checkOptions("tiktok", "video", { ...base, privacy: "FOLLOWER_OF_CREATOR" }, creator)!, /isn't available/);
    assert.equal(checkOptions("tiktok", "video", { ...base, privacy: "SELF_ONLY" }, creator), null);
    assert.match(checkOptions("tiktok", "video", { ...base, privacy: "SELF_ONLY", brandedContent: true }, creator)!, /Branded content/);
  });

  test("captions are capped per platform", () => {
    assert.match(checkOptions("instagram", "video", { caption: "x".repeat(2201) })!, /too long/);
    assert.equal(checkOptions("instagram", "video", { caption: "x".repeat(2200) }), null);
  });
});
