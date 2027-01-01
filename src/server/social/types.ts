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

/** An app's keys: Syntra's from the environment, or a workspace's own. */
export interface AppCreds {
  id: string;
  secret: string;
}

export interface Provider {
  platform: Platform;
  /** Syntra's own keys, from the environment, or null when they aren't set. */
  envCreds(): AppCreds | null;
  /** Why Syntra's keys are off, for the settings page. */
  missing(): string;
  authorizeUrl(creds: AppCreds, origin: string, state: string, challenge: string): string;
  exchange(creds: AppCreds, origin: string, code: string, verifier: string): Promise<{ tokens: Tokens; profile: Profile }>;
  refresh(creds: AppCreds, refreshToken: string | null, accessToken: string): Promise<Tokens>;
  /** How long before expiry to refresh, in seconds. */
  refreshAheadSec: number;
  step(job: Job): Promise<StepResult>;
  creatorInfo?(accessToken: string): Promise<TikTokCreatorInfo>;
}

export const redirectUri = (origin: string, platform: Platform) => `${origin}/api/social/${platform}/callback`;
