import { randomUUID } from "node:crypto";
import { AiDraftError } from "@/lib/studio/ai-draft";
import type { AiDraft } from "@/lib/studio/types";
import { sql } from "./db";
import type { WorkspaceContext } from "./workspace";

const limit = (name: string, fallback: number) => {
  const raw = process.env[name];
  const n = raw?.trim() ? Number(raw) : NaN;
  return Number.isFinite(n) && n >= 0 ? n : fallback;
};

/** One short transaction serializes quota reservations across every web process. */
export async function reserveAiDraft(ctx: WorkspaceContext, key: string): Promise<{ cached: AiDraft } | { token: string }> {
  return sql.begin(async (tx) => {
    await tx`select pg_advisory_xact_lock(782619301)`;
    const [cached] = await tx<{ draft: AiDraft }[]>`select draft from ai_drafts where key = ${key}`;
    if (cached) return { cached: cached.draft };
    await tx`delete from ai_draft_jobs where expires_at <= now()`;
    const [job] = await tx`select 1 from ai_draft_jobs where key = ${key}`;
    if (job) throw new AiDraftError("rate_limited", "This draft is already being generated. Try again shortly.");
    const [usage] = await tx<{ hourly: number; daily: number }[]>`
      select count(*) filter (where created_at > now() - interval '1 hour')::int as hourly,
             count(*) filter (where workspace_id = ${ctx.workspace.id})::int as daily
        from ai_usage where created_at > now() - interval '1 day'`;
    if (usage.hourly >= limit("AI_DRAFT_HOURLY_LIMIT", 30)) {
      throw new AiDraftError("over_limit", "The hourly AI draft limit was reached. Try again later.");
    }
    if (usage.daily >= limit("AI_DRAFTS_PER_WORKSPACE_PER_DAY", 50)) {
      throw new AiDraftError("over_limit", "Your workspace reached today's AI draft limit. Try again tomorrow.");
    }
    const token = randomUUID();
    await tx`insert into ai_draft_jobs (key, token, expires_at) values (${key}, ${token}, now() + interval '10 minutes')`;
    await tx`insert into ai_usage (workspace_id, user_id) values (${ctx.workspace.id}, ${ctx.user.id})`;
    return { token };
  });
}

export async function releaseAiDraft(key: string, token: string): Promise<void> {
  await sql`delete from ai_draft_jobs where key = ${key} and token = ${token}`;
}
