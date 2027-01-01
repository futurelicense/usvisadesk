import type { Metadata } from "next";
import Link from "next/link";
import { planStatus } from "@/components/admin/plan-status";
import { ago } from "@/lib/format";
import { listWorkspaces } from "@/server/admin-dashboard";

export const metadata: Metadata = { title: "Workspaces — Admin" };
export const dynamic = "force-dynamic";

const FILTERS = [
  { key: "", label: "All" },
  { key: "active", label: "Paying" },
  { key: "trialing", label: "In trial" },
  { key: "past_due", label: "Payment failed" },
  { key: "ended", label: "Ended" },
];

export default async function AdminWorkspacesPage({ searchParams }: { searchParams: Promise<{ q?: string; status?: string }> }) {
  const { q = "", status = "" } = await searchParams;
  const all = await listWorkspaces(q.slice(0, 100), 300);
  const rows = status ? all.filter((w) => planStatus(w).key === status) : all;
  return (
    <>
      <header className="page-head">
        <h1>Workspaces</h1>
        <p className="muted">
          {rows.length} workspace{rows.length === 1 ? "" : "s"}
          {q ? ` matching “${q}”` : ""}
        </p>
      </header>
      <nav className="adm-filters" aria-label="Filter by plan">
        {FILTERS.map((f) => {
          const href = `/admin/workspaces?${new URLSearchParams({ ...(q ? { q } : {}), ...(f.key ? { status: f.key } : {}) })}`;
          return (
            <Link key={f.key} href={href} aria-current={status === f.key ? "page" : undefined}>
              {f.label}
            </Link>
          );
        })}
      </nav>
      <form className="adm-search" role="search">
        <label>
          <span className="visually-hidden">Search workspaces</span>
          <input type="search" name="q" defaultValue={q} placeholder="Search by workspace name" />
        </label>
        {status ? <input type="hidden" name="status" value={status} /> : null}
        <button type="submit" className="s-btn">
          Search
        </button>
      </form>
      <div className="table-wrap">
        <table className="data-table">
          <thead>
            <tr>
              <th scope="col">Workspace</th>
              <th scope="col">Plan</th>
              <th scope="col">Industries</th>
              <th scope="col">People</th>
              <th scope="col">Shared (30 days)</th>
              <th scope="col">Last active</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((w) => {
              const plan = planStatus(w);
              return (
                <tr key={w.id}>
                  <td>
                    <Link href={`/admin/workspaces/${w.id}`}>
                      <strong>{w.name}</strong>
                    </Link>
                    <div className="muted small">Created {ago(new Date(w.createdAt))}</div>
                  </td>
                  <td>
                    <span className={`badge badge-${plan.tone}`}>{plan.label}</span>
                  </td>
                  <td className="small">{w.industries.join(", ") || <span className="muted">None</span>}</td>
                  <td>{w.members}</td>
                  <td>{w.shared30}</td>
                  <td>{w.lastActivity ? ago(new Date(w.lastActivity)) : <span className="muted">—</span>}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
        {rows.length ? null : <p className="muted adm-empty">No workspaces match.</p>}
      </div>
    </>
  );
}
