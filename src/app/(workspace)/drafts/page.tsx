import type { Metadata } from "next";
import Link from "next/link";
import { removeDraft } from "@/app/actions/workspace";
import { contentFingerprint } from "@/lib/studio/design";
import { listDrafts, requireWorkspace } from "@/server/workspace";

export const metadata: Metadata = { title: "Drafts — USVisa Desk" };
export const dynamic = "force-dynamic";

const when = (iso: string) =>
  new Date(iso).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZone: "America/New_York" });

export default async function DraftsPage() {
  const { workspace } = await requireWorkspace("/drafts");
  const drafts = await listDrafts(workspace.id);

  return (
    <>
      <header className="page-head">
        <h1>Drafts</h1>
        <p className="muted">
          Posts saved in this workspace. <Link href="/studio?new=1">Create a post from scratch</Link>
        </p>
      </header>
      {drafts.length ? (
        <ul className="draft-list">
          {drafts.map((d) => {
            const verified = d.verifiedHash !== null && d.verifiedHash === contentFingerprint(d.design);
            return (
              <li key={d.id} className="draft-row">
                <div>
                  <Link href={`/studio?draft=${d.id}`} className="draft-title">
                    {d.title || "Untitled post"}
                  </Link>
                  <p className="muted small">
                    {d.origin === "update" ? "From an update" : "Original post"} · edited {when(d.updatedAt)} ·{" "}
                    {verified ? "Checked against source" : "Not checked yet"}
                    {d.design.references.length ? ` · ${d.design.references.length} reference` : ""}
                  </p>
                </div>
                <form action={removeDraft}>
                  <input type="hidden" name="draftId" value={d.id} />
                  <button className="link-button danger">Delete</button>
                </form>
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="empty-state">
          No drafts yet. Start one from an update, or <Link href="/studio?new=1">create a post from scratch</Link>.
        </p>
      )}
    </>
  );
}
