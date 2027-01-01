import type { Metadata } from "next";
import type { StudioStart } from "@/components/studio/Studio";
import Studio from "@/components/studio/StudioLoader";
import { isAiConfigured } from "@/lib/studio/ai-draft";
import { getStoredUpdate, nicheFeed } from "@/server/feed";
import { followedSourceIds, getDraft, laneFor, latestDraftForUpdate, listDrafts, requireWorkspace } from "@/server/workspace";
import "./studio.css";
import { isVoiceConfigured } from "@/server/voice";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Studio",
  description: "Turn updates into branded social graphics, or create an original post.",
};

const pickParam = (v: string | string[] | undefined) => (typeof v === "string" ? v : undefined);

export default async function StudioPage({
  searchParams,
}: {
  searchParams: Promise<{ item?: string | string[]; update?: string | string[]; draft?: string | string[]; new?: string | string[]; lane?: string | string[]; post?: string | string[] }>;
}) {
  const params = await searchParams;
  // "item" is the link format the original immigration feed used; it still works.
  const updateId = pickParam(params.update) ?? pickParam(params.item);
  const draftParam = pickParam(params.draft);
  const query = new URLSearchParams(
    Object.entries({ update: updateId, draft: draftParam, new: pickParam(params.new), lane: pickParam(params.lane), post: pickParam(params.post) }).filter(([, v]) => v) as [string, string][],
  ).toString();
  const ctx = await requireWorkspace(`/studio${query ? `?${query}` : ""}`);

  // Updates come from the chosen lane, and posts follow that industry's rules.
  const lane = laneFor(ctx, pickParam(params.lane));
  const followed = await followedSourceIds(ctx.workspace.id);
  const [items, drafts] = await Promise.all([
    nicheFeed(lane, { sourceIds: followed, limit: 150 }),
    listDrafts(ctx.workspace.id),
  ]);
  const draftsByUpdate: Record<string, string> = {};
  for (const d of drafts) if (d.updateId && !draftsByUpdate[d.updateId]) draftsByUpdate[d.updateId] = d.id;

  let start: StudioStart = { kind: "empty" };
  if (draftParam) {
    const draft = await getDraft(ctx.workspace.id, draftParam);
    if (draft) {
      const item = draft.updateId ? await getStoredUpdate(draft.updateId, lane) : null;
      start = { kind: "draft", item, draft: { id: draft.id, design: draft.design, verifiedHash: draft.verifiedHash } };
    }
  } else if (updateId) {
    const item = items.find((i) => i.id === updateId) ?? (await getStoredUpdate(updateId, lane));
    if (item) {
      const draft = await latestDraftForUpdate(ctx.workspace.id, item.id);
      start = {
        kind: "update",
        item,
        draft: draft ? { id: draft.id, design: draft.design, verifiedHash: draft.verifiedHash } : null,
      };
    }
  } else if (pickParam(params.new)) {
    start = { kind: "original" };
  }

  return (
    <Studio
      items={items}
      draftsByUpdate={draftsByUpdate}
      initialBrand={ctx.workspace.brand}
      start={start}
      aiEnabled={isAiConfigured() && process.env.AI_DRAFTING !== "off"}
      voiceEnabled={isVoiceConfigured()}
      workspaceName={ctx.workspace.name}
      industry={lane.settings}
      postPlan={draftParam ? (pickParam(params.post) ?? null) : null}
    />
  );
}
