import type { Platform, PostOptions, TikTokCreatorInfo } from "@/lib/social";

export interface Tokens {
  accessToken: string;
  refreshToken?: string | null;
  /** Seconds until the access token expires. */
  expiresIn?: number | null;
  refreshExpiresIn?: number | null;
  scopes?: string;
}

export interface Profile {
  externalId: string;
  name: string;
  handle: string;
  avatarUrl: string;
}

export interface Job {
  accessToken: string;
  account: { externalId: string; handle: string };
  media: { kind: "video" | "image"; mime: string; size: number; read: () => Promise<Buffer>; publicUrl: string | null };
  options: PostOptions;
  state: Record<string, unknown>;
  /** Seconds since the post was created, to give up on ones stuck processing. */
  ageSec: number;
}

export interface StepResult {
  status: "processing" | "published";
  state?: Record<string, unknown>;
  /** Seconds until the next step. */
  delaySec?: number;
  remoteId?: string | null;
  remoteUrl?: string | null;
}

export interface Provider {
  platform: Platform;
  configured(): boolean;
  /** Why it's off, for the settings page, when configured() is false. */
  missing(): string;
  authorizeUrl(origin: string, state: string, challenge: string): string;
  exchange(origin: string, code: string, verifier: string): Promise<{ tokens: Tokens; profile: Profile }>;
  refresh(refreshToken: string | null, accessToken: string): Promise<Tokens>;
  /** How long before expiry to refresh, in seconds. */
  refreshAheadSec: number;
  step(job: Job): Promise<StepResult>;
  creatorInfo?(accessToken: string): Promise<TikTokCreatorInfo>;
}

export const redirectUri = (origin: string, platform: Platform) => `${origin}/api/social/${platform}/callback`;
