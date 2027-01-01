import { createHash } from "node:crypto";
import { buildSsml } from "@/lib/studio/narration";
import { sql } from "./db";
import type { WorkspaceContext } from "./workspace";

/** Azure Speech text-to-speech. Needs AZURE_SPEECH_KEY and AZURE_SPEECH_REGION (e.g. "eastus"). */
export function isVoiceConfigured(): boolean {
  return Boolean(process.env.AZURE_SPEECH_KEY?.trim() && process.env.AZURE_SPEECH_REGION?.trim());
}

export class VoiceError extends Error {
  constructor(
    readonly code: "not_configured" | "over_limit" | "unavailable" | "failed",
    message: string,
  ) {
    super(message);
  }
}

const limit = (name: string, fallback: number) => {
  const raw = process.env[name];
  const n = raw?.trim() ? Number(raw) : NaN;
  return Number.isFinite(n) && n >= 0 ? n : fallback;
};

/** Bump when the audio format changes, so old cached clips aren't reused. */
const FORMAT = "audio-24khz-48kbitrate-mono-mp3";
const clipKey = (text: string, voice: string, rate: number) => createHash("sha256").update(JSON.stringify([FORMAT, voice, rate, text])).digest("hex");

async function synthesize(text: string, voice: string, rate: number): Promise<Buffer> {
  const region = process.env.AZURE_SPEECH_REGION!.trim();
  // AZURE_SPEECH_ENDPOINT is for private or sovereign-cloud endpoints, and for local testing.
  const endpoint = process.env.AZURE_SPEECH_ENDPOINT?.trim() || `https://${encodeURIComponent(region)}.tts.speech.microsoft.com/cognitiveservices/v1`;
  const res = await fetch(endpoint, {
    method: "POST",
    headers: {
      "Ocp-Apim-Subscription-Key": process.env.AZURE_SPEECH_KEY!.trim(),
      "Content-Type": "application/ssml+xml",
      "X-Microsoft-OutputFormat": FORMAT,
      "User-Agent": "Syntra",
    },
    body: buildSsml(text, voice, rate),
    signal: AbortSignal.timeout(20_000),
  });
  if (res.status === 401 || res.status === 403) throw new VoiceError("not_configured", "The voice service key isn't valid.");
  if (res.status === 429) throw new VoiceError("unavailable", "The voice service is busy. Try again in a minute.");
  if (!res.ok) throw new VoiceError("failed", "The voice couldn't be made. Try again.");
  const audio = Buffer.from(await res.arrayBuffer());
  if (audio.length < 200) throw new VoiceError("failed", "The voice service returned no audio.");
  return audio;
}

/**
 * Speech for each sentence, from the cache where possible. Only new sentences count toward the
 * workspace's daily limit and the platform's hourly limit.
 */
export async function voiceClips(ctx: WorkspaceContext, lines: string[], voice: string, rate: number): Promise<Buffer[]> {
  if (!isVoiceConfigured()) throw new VoiceError("not_configured", "Voiceovers aren't set up yet.");
  const keys = lines.map((l) => clipKey(l, voice, rate));
  const cached = new Map(
    (await sql<{ key: string; audio: Buffer }[]>`select key, audio from voice_clips where key in ${sql(keys)}`).map((r) => [r.key, r.audio]),
  );
  const missing = lines.map((line, i) => ({ line, key: keys[i] })).filter((m) => !cached.has(m.key));
  if (missing.length) {
    const chars = missing.reduce((sum, m) => sum + m.line.length, 0);
    await sql.begin(async (tx) => {
      await tx`select pg_advisory_xact_lock(782619302)`;
      const [usage] = await tx<{ hourly: number; daily: number }[]>`
        select coalesce(sum(chars) filter (where created_at > now() - interval '1 hour'), 0)::int as hourly,
               coalesce(sum(chars) filter (where workspace_id = ${ctx.workspace.id}), 0)::int as daily
          from voice_usage where created_at > now() - interval '1 day'`;
      if (usage.hourly + chars > limit("VOICE_CHARS_PER_HOUR", 200_000)) {
        throw new VoiceError("over_limit", "Voiceovers are busy right now. Try again later.");
      }
      if (usage.daily + chars > limit("VOICE_CHARS_PER_WORKSPACE_PER_DAY", 20_000)) {
        throw new VoiceError("over_limit", "Your workspace reached today's voiceover limit. Try again tomorrow.");
      }
      await tx`insert into voice_usage (workspace_id, user_id, chars) values (${ctx.workspace.id}, ${ctx.user.id}, ${chars})`;
    });
    // A few at a time: fast, without tripping the service's rate limit.
    for (let i = 0; i < missing.length; i += 4) {
      const batch = missing.slice(i, i + 4);
      const audio = await Promise.all(batch.map((m) => synthesize(m.line, voice, rate)));
      batch.forEach((m, n) => cached.set(m.key, audio[n]));
      for (const [n, m] of batch.entries()) {
        await sql`insert into voice_clips (key, audio) values (${m.key}, ${audio[n]}) on conflict (key) do nothing`;
      }
    }
  }
  return keys.map((k) => cached.get(k)!);
}
