/** Shared rules for posting directly to social platforms. */

export const PLATFORMS = ["youtube", "tiktok", "instagram"] as const;
export type Platform = (typeof PLATFORMS)[number];
export const isPlatform = (v: unknown): v is Platform => PLATFORMS.includes(v as Platform);

export const PLATFORM_LABEL: Record<Platform, string> = { youtube: "YouTube Shorts", tiktok: "TikTok", instagram: "Instagram" };
export const PLATFORM_SHORT: Record<Platform, string> = { youtube: "YouTube", tiktok: "TikTok", instagram: "Instagram" };

/** What each platform takes from Syntra: reels everywhere, still images on Instagram. */
export const ACCEPTS: Record<Platform, ("video" | "image")[]> = { youtube: ["video"], tiktok: ["video"], instagram: ["video", "image"] };

export const CAPTION_LIMIT: Record<Platform, number> = { youtube: 5000, tiktok: 2200, instagram: 2200 };
export const TITLE_LIMIT = 100;
export const MAX_MEDIA_BYTES = 95_000_000;
export const MEDIA_PART_BYTES = 4 * 1024 * 1024;

export interface SocialAccountView {
  id: string;
  platform: Platform;
  name: string;
  handle: string;
  avatarUrl: string;
  status: "active" | "expired";
  lastError: string | null;
  /** Connected through the workspace's own app rather than Syntra's. */
  ownApp: boolean;
}

/** Whether a workspace can connect a platform, and whose app it would use. */
export interface PlatformStatus {
  ready: boolean;
  /** Why it can't connect yet; empty when ready. */
  missing: string;
  /** Syntra's own app is set up on the server. */
  envReady: boolean;
  /** The workspace's own app, when it added one. The secret never leaves the server. */
  own: { clientId: string; updatedAt: string } | null;
}

export type YouTubePrivacy = "public" | "unlisted" | "private";
export type TikTokPrivacy = "PUBLIC_TO_EVERYONE" | "MUTUAL_FOLLOW_FRIENDS" | "FOLLOWER_OF_CREATOR" | "SELF_ONLY";

export const TIKTOK_PRIVACY_LABEL: Record<TikTokPrivacy, string> = {
  PUBLIC_TO_EVERYONE: "Everyone",
  MUTUAL_FOLLOW_FRIENDS: "Friends",
  FOLLOWER_OF_CREATOR: "Followers",
  SELF_ONLY: "Only me",
};

export interface PostOptions {
  caption: string;
  /** YouTube */
  title?: string;
  privacy?: YouTubePrivacy | TikTokPrivacy;
  madeForKids?: boolean;
  /** TikTok */
  allowComments?: boolean;
  allowDuet?: boolean;
  allowStitch?: boolean;
  brandOrganic?: boolean;
  brandedContent?: boolean;
  aiGenerated?: boolean;
}

export interface TikTokCreatorInfo {
  nickname: string;
  avatarUrl: string;
  privacyOptions: TikTokPrivacy[];
  commentDisabled: boolean;
  duetDisabled: boolean;
  stitchDisabled: boolean;
  maxDurationSec: number;
}

export type PostStatus = "queued" | "processing" | "published" | "failed";

export interface SocialPostView {
  id: string;
  platform: Platform;
  accountName: string;
  status: PostStatus;
  remoteUrl: string | null;
  error: string | null;
  createdAt: string;
}

/** Checks one target's options. Returns an error message or null. */
export function checkOptions(platform: Platform, kind: "video" | "image", o: PostOptions, tiktok?: TikTokCreatorInfo | null): string | null {
  if (!ACCEPTS[platform].includes(kind)) return `${PLATFORM_SHORT[platform]} takes reels only. Switch the post to Reel first.`;
  if (o.caption.length > CAPTION_LIMIT[platform]) return `The ${PLATFORM_SHORT[platform]} caption is too long (${CAPTION_LIMIT[platform]} characters at most).`;
  if (platform === "youtube") {
    if (!o.title?.trim()) return "Give the YouTube Short a title.";
    if (o.title.length > TITLE_LIMIT) return `YouTube titles are ${TITLE_LIMIT} characters at most.`;
    if (o.title.includes("<") || o.title.includes(">")) return "YouTube titles can't contain < or >.";
    if (!["public", "unlisted", "private"].includes(o.privacy ?? "")) return "Choose who can see the YouTube Short.";
    if (typeof o.madeForKids !== "boolean") return "Say whether the Short is made for kids.";
  }
  if (platform === "tiktok") {
    if (!o.privacy) return "Choose who can see the TikTok.";
    if (tiktok && !tiktok.privacyOptions.includes(o.privacy as TikTokPrivacy)) return "That TikTok privacy setting isn't available for this account.";
    // TikTok's rule: branded content can't be private.
    if (o.brandedContent && o.privacy === "SELF_ONLY") return "Branded content can't be posted as “Only me” on TikTok.";
  }
  return null;
}
