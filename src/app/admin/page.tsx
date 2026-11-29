import type { Metadata } from "next";
import Link from "next/link";
import { changeSourceStatus, refreshNow } from "@/app/actions/admin";
import { ago } from "@/lib/format";
import { listSources, type SourceHealth } from "@/server/admin";

export const metadata: Metadata = { title: "Sources — Admin" };
export const dynamic = "force-dynamic";

function health(s: SourceHealth): { label: string; tone: "ok" | "warn" | "bad" | "idle" } {
  if (s.connector === "reference") return { label: "Link", tone: "idle" };
  if (s.status === "draft") return { label: "Draft", tone: "idle" };
  if (s.status === "paused") return { label: "Paused", tone: "idle" };
  if (s.running) return { label: "Refreshing", tone: "ok" };
  if (s.lastError) return { label: "Failing", tone: "bad" };
  if (!s.lastSuccessAt) return { label: "Not run yet", tone: "warn" };
  if (Date.now() - s.lastSuccessAt.getTime() > s.refreshMinutes * 3 * 60000) return { label: "Stale", tone: "warn" };
  return { label: "Healthy", tone: "ok" };
}

export default async function AdminSourcesPage() {
  const sources = await listSources();
  const fetched = sources.filter((s) => s.connector !== "reference");
  const problems = fetched.filter((s) => ["bad", "warn"].includes(health(s).tone)).length;

  return (
    <>
      <header className="page-head row">
        <div>
          <h1>Sources</h1>
          <p className="muted">
            {fetched.length} feeds, {sources.length - fetched.length} reference links
            {problems ? ` · ${problems} need attention` : " · all healthy"}
          </p>
        </div>
        <Link href="/admin/sources/new" className="button-primary">
          Add source
        </Link>
      </header>

      <div className="table-wrap">
        <table className="data-table">
          <thead>
            <tr>
              <th scope="col">Source</th>
              <th scope="col">Status</th>
              <th scope="col">Last attempt</th>
              <th scope="col">Last success</th>
              <th scope="col">Latest item</th>
              <th scope="col">New</th>
              <th scope="col">Industries</th>
              <th scope="col">
                <span className="visually-hidden">Actions</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {sources.map((s) => {
              const h = health(s);
              return (
                <tr key={s.id}>
                  <td>
                    <Link href={`/admin/sources/${s.id}`} className="strong-link">
                      {s.name}
                    </Link>
                    <div className="muted small">
                      {s.connector === "reference"
                        ? "Reference link, shown as a pinned resource"
                        : `${s.connector === "federal_register" ? "Federal Register" : "RSS"} · ${s.tier} · every ${s.refreshMinutes} min`}
                    </div>
                    {s.lastError ? <div className="error-text small">{s.lastError}</div> : null}
                  </td>
                  <td>
                    <span className={`badge badge-${h.tone}`}>{h.label}</span>
                  </td>
                  <td>{s.connector === "reference" ? "—" : ago(s.lastAttemptAt)}</td>
                  <td>{s.connector === "reference" ? "—" : ago(s.lastSuccessAt)}</td>
                  <td>{s.latestItemAt ? s.latestItemAt.toLocaleDateString("en-US") : "—"}</td>
                  <td>{s.lastNewItems ?? "—"}</td>
                  <td className="small">{s.niches.map((n) => n.name).join(", ") || <span className="muted">None</span>}</td>
                  <td>
                    {s.connector === "reference" ? (
                      <Link href={`/admin/sources/${s.id}`} className="link-button">
                        Edit
                      </Link>
                    ) : (
                    <div className="row-actions">
                      {s.status === "active" ? (
                        <form action={refreshNow}>
                          <input type="hidden" name="id" value={s.id} />
                          <button className="link-button">Refresh</button>
                        </form>
                      ) : null}
                      {s.status === "active" ? (
                        <form action={changeSourceStatus}>
                          <input type="hidden" name="id" value={s.id} />
                          <input type="hidden" name="status" value="paused" />
                          <button className="link-button">Pause</button>
                        </form>
                      ) : (
                        <form action={changeSourceStatus}>
                          <input type="hidden" name="id" value={s.id} />
                          <input type="hidden" name="status" value="active" />
                          <button className="link-button">{s.status === "draft" ? "Enable" : "Resume"}</button>
                        </form>
                      )}
                    </div>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </>
  );
}
