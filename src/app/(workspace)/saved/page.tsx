import type { Metadata } from "next";
import { UpdateCard } from "@/components/UpdateCard";
import { getStoredUpdate } from "@/server/feed";
import { requireWorkspace, savedUpdateIds } from "@/server/workspace";
import "../updates/updates.css";

export const metadata: Metadata = { title: "Saved updates — USVisa Desk" };
export const dynamic = "force-dynamic";

export default async function SavedPage() {
  const { workspace, niche } = await requireWorkspace("/saved");
  const ids = await savedUpdateIds(workspace.id);
  // Saved items stay available even after they drop out of the feed's date window.
  const items = (await Promise.all(ids.map((id) => getStoredUpdate(id, niche)))).filter((i) => i !== null);

  return (
    <>
      <header className="page-head">
        <h1>Saved updates</h1>
        <p className="muted">Bookmarks for this workspace. Saving an update doesn&apos;t create a draft.</p>
      </header>
      {items.length ? (
        <div className="u-cards">
          {items.map((item) => (
            <UpdateCard key={item.id} item={item} saved topics={niche.topics} />
          ))}
        </div>
      ) : (
        <p className="empty-state">Nothing saved yet. Use Save on any update to keep it here.</p>
      )}
    </>
  );
}
