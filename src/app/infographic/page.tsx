import type { Metadata } from "next";
import { InfographicMaker } from "@/components/infographic/InfographicMaker";
import { blankSpec, specFromUpdate } from "@/lib/infographic";
import { isAiConfigured } from "@/lib/studio/ai-draft";
import { getStoredUpdate } from "@/server/feed";
import { getInfographic } from "@/server/infographics";
import { laneFor, requireWorkspace } from "@/server/workspace";
import "../platform.css";
import "./infographic.css";

export const metadata: Metadata = { title: "Infographic Maker" };
export const dynamic = "force-dynamic";

const one = (v: string | string[] | undefined) => (typeof v === "string" ? v : undefined);

export default async function InfographicPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const params = await searchParams;
  const id = one(params.id);
  const updateParam = one(params.update);
  const query = new URLSearchParams(
    Object.entries({ id, update: updateParam, lane: one(params.lane), new: one(params.new), post: one(params.post) }).filter(([, v]) => v) as [string, string][],
  ).toString();
  const ctx = await requireWorkspace(`/infographic${query ? `?${query}` : ""}`);
  const lane = laneFor(ctx, one(params.lane));
  const credit = ctx.workspace.brand.name || ctx.workspace.name;

  const saved = id ? await getInfographic(ctx.workspace.id, id) : null;
  const updateId = saved?.updateId ?? updateParam ?? null;
  const update = updateId ? await getStoredUpdate(updateId, lane) : null;
  const spec = saved?.spec ?? (update ? specFromUpdate(update, credit) : blankSpec(credit));
  const sourceLabel = update ? `${update.sourceName.split(" · ")[0]} · ${update.title.slice(0, 60)}${update.title.length > 60 ? "…" : ""}` : null;

  return (
    <InfographicMaker
      key={saved?.id ?? updateId ?? "new"}
      initial={spec}
      id={saved?.id ?? null}
      updateId={update?.id ?? null}
      lane={lane.id === ctx.niche.id ? undefined : lane.slug}
      sourceLabel={sourceLabel}
      aiEnabled={isAiConfigured() && process.env.AI_DRAFTING !== "off"}
      postPlan={saved ? (one(params.post) ?? null) : null}
    />
  );
}
