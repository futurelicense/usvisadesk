import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { changeSourceStatus, refreshNow, saveSourceAssignment } from "@/app/actions/admin";
import { SourceForm } from "@/components/forms/SourceForm";
import type { AssignmentFilters } from "@/lib/catalog";
import { getSource, recentRuns, sourceAssignments } from "@/server/admin";
import { listNiches } from "@/server/feed";
import { ago } from "@/lib/format";

export const metadata: Metadata = { title: "Source — Admin" };
export const dynamic = "force-dynamic";

function FilterFields({ filters }: { filters: AssignmentFilters }) {
  return (
    <div className="field-grid">
      <label className="field">
        <span>Include when any of these appear</span>
        <textarea name="include" rows={3} defaultValue={filters.include?.join(", ")} placeholder="Empty keeps every item" />
      </label>
      <label className="field">
        <span>Match include words in</span>
        <select name="includeIn" defaultValue={filters.includeIn ?? "text"}>
          <option value="text">Title and summary</option>
          <option value="title">Title only</option>
        </select>
      </label>
      <label className="field">
        <span>Exclude when any of these appear</span>
        <textarea name="exclude" rows={3} defaultValue={filters.exclude?.join(", ")} />
      </label>
      <label className="field">
        <span>Only these topics (slugs)</span>
        <input name="topics" defaultValue={filters.topics?.join(", ")} />
      </label>
      <label className="field">
        <span>Only items mentioning these places</span>
        <input name="locations" defaultValue={filters.locations?.join(", ")} placeholder="Texas, California" />
      </label>
    </div>
  );
}

export default async function SourcePage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ created?: string }>;
}) {
  const { id } = await params;
  const { created } = await searchParams;
  const source = await getSource(id);
  if (!source) notFound();
  const [assignments, runs, niches] = await Promise.all([sourceAssignments(id), recentRuns(id), listNiches(true)]);
  const unassigned = niches.filter((n) => !assignments.some((a) => a.nicheId === n.id));

  return (
    <>
      <header className="page-head row">
        <div>
          <p className="muted small">
            <Link href="/admin/sources">Sources</Link> /
          </p>
          <h1>{source.name}</h1>
          <p className="muted">
            {source.status === "draft" ? "Draft, not refreshing" : source.status === "paused" ? "Paused" : "Active"} ·{" "}
            {source.itemCount} stored items
          </p>
        </div>
        <div className="button-row">
          {source.connector !== "reference" && source.status === "active" ? (
            <form action={refreshNow}>
              <input type="hidden" name="id" value={source.id} />
              <button className="button-secondary">Refresh now</button>
            </form>
          ) : null}
          <form action={changeSourceStatus}>
            <input type="hidden" name="id" value={source.id} />
            <input type="hidden" name="status" value={source.status === "active" ? "paused" : "active"} />
            <button className={source.status === "active" ? "button-secondary" : "button-primary"}>
              {source.status === "active" ? "Pause" : source.status === "draft" ? "Enable" : "Resume"}
            </button>
          </form>
        </div>
      </header>

      {created ? (
        <p className="form-ok" role="status">
          Source saved. Assign it to a niche below so its items appear in workspaces.
        </p>
      ) : null}

      {source.connector !== "reference" ? (
        <section className="panel health-grid" aria-label="Health">
          <div>
            <span className="muted small">Last attempt</span>
            <strong>{ago(source.lastAttemptAt)}</strong>
          </div>
          <div>
            <span className="muted small">Last success</span>
            <strong>{ago(source.lastSuccessAt)}</strong>
          </div>
          <div>
            <span className="muted small">Latest item</span>
            <strong>{source.latestItemAt ? source.latestItemAt.toLocaleDateString("en-US") : "—"}</strong>
          </div>
          <div>
            <span className="muted small">New last run</span>
            <strong>{source.lastNewItems ?? "—"}</strong>
          </div>
          <div>
            <span className="muted small">Next run</span>
            <strong>{source.status === "active" && source.nextRunAt ? source.nextRunAt.toLocaleTimeString("en-US") : "—"}</strong>
          </div>
          {source.lastError ? (
            <p className="error-text health-error">
              <strong>Latest error:</strong> {source.lastError}. Items already stored stay available.
            </p>
          ) : null}
        </section>
      ) : null}

      <h2 className="section-title">Industries and filters</h2>
      <p className="muted">The same feed can serve several industries, each with its own filters. Changes apply immediately.</p>
      {assignments.map((a) => (
        <form key={a.nicheId} action={saveSourceAssignment} className="panel">
          <input type="hidden" name="sourceId" value={source.id} />
          <input type="hidden" name="nicheId" value={a.nicheId} />
          <h3 className="panel-title">{a.nicheName}</h3>
          <FilterFields filters={a.filters} />
          <label className="inline-check">
            <input type="checkbox" name="isDefault" defaultChecked={a.isDefault} /> Followed by default in new workspaces
          </label>
          <div className="button-row">
            <button name="intent" value="save" className="button-secondary">
              Save filters
            </button>
            <button name="intent" value="remove" className="link-button danger">
              Remove from this industry
            </button>
          </div>
        </form>
      ))}
      {unassigned.length ? (
        <form action={saveSourceAssignment} className="panel">
          <input type="hidden" name="sourceId" value={source.id} />
          <h3 className="panel-title">Assign to an industry</h3>
          <label className="field">
            <span>Industry</span>
            <select name="nicheId">
              {unassigned.map((n) => (
                <option key={n.id} value={n.id}>
                  {n.name}
                  {n.status === "archived" ? " (archived)" : ""}
                </option>
              ))}
            </select>
          </label>
          <FilterFields filters={{}} />
          <label className="inline-check">
            <input type="checkbox" name="isDefault" defaultChecked /> Followed by default in new workspaces
          </label>
          <button name="intent" value="save" className="button-primary">
            Assign
          </button>
        </form>
      ) : null}

      <h2 className="section-title">Settings</h2>
      <SourceForm
        initial={{
          id: source.id,
          name: source.name,
          slug: source.slug,
          connector: source.connector,
          url: source.url,
          tier: source.tier,
          refreshMinutes: source.refreshMinutes,
          config: source.config,
        }}
      />

      {runs.length ? (
        <>
          <h2 className="section-title">Recent refreshes</h2>
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th scope="col">Started</th>
                  <th scope="col">Trigger</th>
                  <th scope="col">Result</th>
                  <th scope="col">Fetched</th>
                  <th scope="col">New</th>
                  <th scope="col">Error</th>
                </tr>
              </thead>
              <tbody>
                {runs.map((r) => (
                  <tr key={r.id}>
                    <td>{r.startedAt.toLocaleString("en-US")}</td>
                    <td>{r.trigger}</td>
                    <td>
                      <span className={`badge badge-${r.status === "success" ? "ok" : r.status === "failed" ? "bad" : "idle"}`}>
                        {r.status}
                      </span>
                    </td>
                    <td>{r.fetched ?? "—"}</td>
                    <td>{r.newItems ?? "—"}</td>
                    <td className="small">{r.error ?? ""}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      ) : null}
    </>
  );
}
