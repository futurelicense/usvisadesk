import type { Metadata } from "next";
import Link from "next/link";
import { listNiches, nicheSources } from "@/server/feed";

export const metadata: Metadata = { title: "Industries — Admin" };
export const dynamic = "force-dynamic";

export default async function NichesPage() {
  const niches = await listNiches(true);
  const counts = await Promise.all(niches.map(async (n) => (await nicheSources(n.id)).length));
  return (
    <>
      <header className="page-head row">
        <div>
          <h1>Industries</h1>
          <p className="muted">Each industry has its own sources, topics, disclaimer, AI audience, and template names.</p>
        </div>
        <Link href="/admin/niches/new" className="button-primary">
          Add industry
        </Link>
      </header>
      <ul className="draft-list">
        {niches.map((n, i) => (
          <li key={n.id} className="draft-row">
            <div>
              <Link href={`/admin/niches/${n.id}`} className="draft-title">
                {n.name}
              </Link>
              <p className="muted small">
                {n.status === "archived" ? "Archived · " : ""}
                {counts[i]} sources · {n.topics.length} topics · {n.description}
              </p>
            </div>
          </li>
        ))}
      </ul>
    </>
  );
}
