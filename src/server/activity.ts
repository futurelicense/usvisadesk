import { WEEKS, type Activity } from "@/lib/activity";
import { sql } from "./db";

/** Weeks run Monday to Sunday in Lagos time, where most Syntra customers are. */
const TZ = "Africa/Lagos";

export async function getActivity(workspaceId: string): Promise<Activity> {
  const [weekRows, [totals]] = await Promise.all([
    sql<{ offset: number; n: number }[]>`
      with shared as (
        select published_at from drafts where workspace_id = ${workspaceId} and published_at is not null
        union all
        select published_at from infographics where workspace_id = ${workspaceId} and published_at is not null
      )
      select ((date_trunc('week', now() at time zone ${TZ})::date - date_trunc('week', published_at at time zone ${TZ})::date) / 7)::int as offset,
             count(*)::int as n
        from shared
       where published_at > now() - make_interval(weeks => ${WEEKS + 1})
       group by 1`,
    sql<{ published: number; drafts: number; saved: number; infographics: number }[]>`
      select
        (select count(*)::int from drafts where workspace_id = ${workspaceId} and published_at is not null)
          + (select count(*)::int from infographics where workspace_id = ${workspaceId} and published_at is not null) as published,
        (select count(*)::int from drafts where workspace_id = ${workspaceId} and published_at is null) as drafts,
        (select count(*)::int from bookmarks where workspace_id = ${workspaceId}) as saved,
        (select count(*)::int from infographics where workspace_id = ${workspaceId}) as infographics`,
  ]);
  const weeks = Array.from({ length: WEEKS }, () => 0);
  for (const r of weekRows) if (r.offset >= 0 && r.offset < WEEKS) weeks[WEEKS - 1 - r.offset] = r.n;
  return { weeks, ...totals };
}
