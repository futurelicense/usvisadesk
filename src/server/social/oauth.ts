import { createHash, randomBytes } from "node:crypto";
import type { Platform } from "@/lib/social";

export const SOCIAL_COOKIE = "syntra_social_oauth";

export interface SocialOAuthState {
  platform: Platform;
  state: string;
  verifier: string;
  next: string;
  workspaceId: string;
  /** The app the sign-in started with, so the callback finishes with the same keys. */
  clientId: string;
}

export function newSocialState(platform: Platform, next: string, workspaceId: string, clientId: string): SocialOAuthState {
  return { platform, state: randomBytes(24).toString("base64url"), verifier: randomBytes(48).toString("base64url"), next, workspaceId, clientId };
}

export const challengeFor = (verifier: string) => createHash("sha256").update(verifier).digest("base64url");
