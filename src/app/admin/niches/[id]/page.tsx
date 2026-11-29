import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { changeNicheStatus } from "@/app/actions/admin";
import { NicheForm } from "@/components/forms/NicheForm";
import { formatTopics } from "@/server/admin";
import { getNiche, nicheSources } from "@/server/feed";

export const metadata: Metadata = { title: "Industry — Admin" };
export const dynamic = "force-dynamic";

export default async function NichePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const niche = /^[0-9a-f-]{36}$/i.test(id) ? await getNiche(id) : null;
  if (!niche) notFound();
  const sources = await nicheSources(niche.id);

  return (
    <>
      <header className="page-head row">
        <div>
          <p className="muted small">
            <Link href="/admin/niches">Industries</Link> /
          </p>
          <h1>{niche.name}</h1>
          <p className="muted">{niche.status === "archived" ? "Archived: hidden from new workspaces" : "Active"}</p>
        </div>
        <form action={changeNicheStatus}>
          <input type="hidden" name="id" value={niche.id} />
          <input type="hidden" name="status" value={niche.status === "active" ? "archived" : "active"} />
          <button className="button-secondary">{niche.status === "active" ? "Archive" : "Restore"}</button>
        </form>
      </header>

      <NicheForm
        initial={{ id: niche.id, name: niche.name, slug: niche.slug, description: niche.description, topics: formatTopics(niche.topics), settings: niche.settings }}
      />

      <h2 className="section-title">Default sources</h2>
      {sources.length ? (
        <ul className="draft-list">
          {sources.map((s) => (
            <li key={s.id} className="draft-row">
              <div>
                <Link href={`/admin/sources/${s.id}`} className="draft-title">
                  {s.name}
                </Link>
                <p className="muted small">
                  {s.connector === "reference" ? "Reference link" : s.tier} · {s.isDefault ? "followed by default" : "optional"}
                  {s.filters.include?.length ? ` · ${s.filters.include.length} include words` : ""}
                </p>
              </div>
            </li>
          ))}
        </ul>
      ) : (
        <p className="empty-state">No sources yet. Open a source and assign it to this industry.</p>
      )}
    </>
  );
}
