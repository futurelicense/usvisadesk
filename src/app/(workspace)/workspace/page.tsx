import type { Metadata } from "next";
import { WorkspaceForm } from "@/components/forms/WorkspaceForm";
import { nicheSources } from "@/server/feed";
import { followedSourceIds, requireWorkspace } from "@/server/workspace";

export const metadata: Metadata = { title: "Workspace — USVisa Desk" };
export const dynamic = "force-dynamic";

export default async function WorkspacePage() {
  const { workspace, niche } = await requireWorkspace("/workspace");
  const followed = new Set(await followedSourceIds(workspace.id));
  const sources = (await nicheSources(niche.id)).map((s) => ({
    id: s.id,
    name: s.name,
    tier: s.tier,
    reference: s.connector === "reference",
    followed: followed.has(s.id),
    lastError: s.lastError,
  }));

  return (
    <>
      <header className="page-head">
        <h1>Workspace</h1>
        <p className="muted">
          Industry: {niche.name}. Sources are approved by platform admins; choose the ones you follow.
        </p>
      </header>
      <WorkspaceForm name={workspace.name} brand={workspace.brand} sources={sources} />
    </>
  );
}
