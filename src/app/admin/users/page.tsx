import type { Metadata } from "next";
import Link from "next/link";
import { UserActions } from "@/components/admin/AdminActions";
import { ago } from "@/lib/format";
import { listUsers } from "@/server/admin-dashboard";
import { requireAdmin } from "@/server/auth";

export const metadata: Metadata = { title: "Users — Admin" };
export const dynamic = "force-dynamic";

export default async function AdminUsersPage({ searchParams }: { searchParams: Promise<{ q?: string; filter?: string }> }) {
  const me = await requireAdmin();
  const { q = "", filter } = await searchParams;
  const all = await listUsers(q.slice(0, 100), 200);
  const users = filter === "suspended" ? all.filter((u) => u.suspended) : all;
  return (
    <>
      <header className="page-head">
        <h1>Users</h1>
        <p className="muted">
          {users.length === 200 ? "The newest 200" : users.length} account{users.length === 1 ? "" : "s"}
          {q ? ` matching “${q}”` : ""}
          {filter === "suspended" ? ", suspended only" : ""}
        </p>
      </header>
      <form className="adm-search" role="search">
        <label>
          <span className="visually-hidden">Search by name, email or workspace</span>
          <input type="search" name="q" defaultValue={q} placeholder="Search by name, email or workspace" />
        </label>
        <label className="adm-check">
          <input type="checkbox" name="filter" value="suspended" defaultChecked={filter === "suspended"} /> Suspended only
        </label>
        <button type="submit" className="s-btn">
          Search
        </button>
      </form>
      <div className="table-wrap">
        <table className="data-table">
          <thead>
            <tr>
              <th scope="col">Person</th>
              <th scope="col">Workspace</th>
              <th scope="col">Joined</th>
              <th scope="col">Last seen</th>
              <th scope="col">Status</th>
              <th scope="col">
                <span className="visually-hidden">Actions</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {users.map((u) => (
              <tr key={u.id}>
                <td>
                  <strong>{u.name}</strong>
                  <div className="muted small">{u.email}</div>
                </td>
                <td>{u.workspace ? <Link href={`/admin/workspaces/${u.workspace.id}`}>{u.workspace.name}</Link> : <span className="muted">No workspace yet</span>}</td>
                <td>{ago(new Date(u.createdAt))}</td>
                <td>{u.lastSeenAt ? ago(new Date(u.lastSeenAt)) : <span className="muted">—</span>}</td>
                <td>
                  {u.suspended ? <span className="badge badge-bad">Suspended</span> : u.isAdmin ? <span className="badge badge-idle">Admin</span> : <span className="badge badge-ok">Active</span>}
                  {u.sessions ? <div className="muted small">Signed in on {u.sessions}</div> : null}
                </td>
                <td>
                  <UserActions userId={u.id} suspended={u.suspended} isAdmin={u.isAdmin} isSelf={u.id === me.id} back="/admin/users" />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {users.length ? null : <p className="muted adm-empty">No one matches.</p>}
      </div>
    </>
  );
}
