import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ExtendTrial, UserActions } from "@/components/admin/AdminActions";
import { planStatus } from "@/components/admin/plan-status";
import { ago } from "@/lib/format";
import { PLATFORM_SHORT } from "@/lib/social";
import { workspaceDetail } from "@/server/admin-dashboard";
import { requireAdmin } from "@/server/auth";

export const metadata: Metadata = { title: "Workspace — Admin" };
export const dynamic = "force-dynamic";

const day = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" }) : "—");

export default async function AdminWorkspacePage({ params }: { params: Promise<{ id: string }> }) {
  const me = await requireAdmin();
  const { id } = await params;
  const w = await workspaceDetail(id);
  if (!w) notFound();
  const plan = planStatus(w);
  const back = `/admin/workspaces/${w.id}`;

  return (
    <>
      <header className="page-head">
        <p className="breadcrumb">
          <Link href="/admin/workspaces">Workspaces</Link> /
        </p>
        <h1>{w.name}</h1>
        <p className="muted">
          Created {day(w.createdAt)} · {w.industries.join(", ") || "No industries"}
        </p>
      </header>

      <div className="adm-detail">
        <section className="panel">
          <h2>Plan</h2>
          <p>
            <span className={`badge badge-${plan.tone}`}>{plan.label}</span>
          </p>
          <dl className="adm-dl">
            <dt>Trial ends</dt>
            <dd>{day(w.trialEndsAt)}</dd>
            <dt>Paid until</dt>
            <dd>{day(w.periodEnd)}</dd>
          </dl>
          <ExtendTrial workspaceId={w.id} />
          <p className="muted small">Adds days from the trial&apos;s end, or from today if it has ended. Logged with your name.</p>
        </section>

        <section className="panel">
          <h2>Activity</h2>
          <dl className="adm-dl">
            <dt>Shared, last 30 days</dt>
            <dd>{w.shared30}</dd>
            <dt>Posts made</dt>
            <dd>{w.counts.drafts}</dd>
            <dt>Infographics</dt>
            <dd>{w.counts.infographics}</dd>
            <dt>Saved updates</dt>
            <dd>{w.counts.saved}</dd>
            <dt>Planned posts</dt>
            <dd>{w.counts.plans}</dd>
            <dt>AI drafts, last 24h</dt>
            <dd>{w.counts.aiToday}</dd>
            <dt>Voiceover, last 24h</dt>
            <dd>{w.counts.voiceToday.toLocaleString("en-GB")} characters</dd>
          </dl>
        </section>
      </div>

      <section className="panel">
        <h2>People</h2>
        <ul className="adm-people">
          {w.members_.map((m) => (
            <li key={m.id}>
              <span>
                <strong>{m.name}</strong> <span className="muted small">{m.role}</span>
                <div className="muted small">
                  {m.email} · last seen {m.lastSeenAt ? ago(new Date(m.lastSeenAt)) : "never"}
                </div>
              </span>
              {m.suspended ? <span className="badge badge-bad">Suspended</span> : null}
              <UserActions userId={m.id} suspended={m.suspended} isAdmin={false} isSelf={m.id === me.id} back={back} />
            </li>
          ))}
        </ul>
      </section>

      <section className="panel">
        <h2>Connected accounts</h2>
        {w.accounts.length ? (
          <ul className="adm-people">
            {w.accounts.map((a) => (
              <li key={a.id}>
                <span className={`pd-badge ${a.platform}`}>{PLATFORM_SHORT[a.platform]}</span>
                <span>
                  <strong>{a.name}</strong>
                  {a.handle ? <span className="muted small"> @{a.handle.replace(/^@/, "")}</span> : null}
                  {a.lastError ? <div className="muted small">{a.lastError}</div> : null}
                </span>
                <span className={`badge badge-${a.status === "active" ? "ok" : "warn"}`}>{a.status === "active" ? "Connected" : "Needs reconnecting"}</span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="muted">None.</p>
        )}
        {w.posts.length ? (
          <>
            <h3>Recent direct posts</h3>
            <ul className="adm-log">
              {w.posts.map((p) => (
                <li key={p.id}>
                  <span className={`pd-badge ${p.platform}`}>{PLATFORM_SHORT[p.platform]}</span>{" "}
                  <span className={`badge badge-${p.status === "published" ? "ok" : p.status === "failed" ? "bad" : "idle"}`}>{p.status}</span>{" "}
                  {p.remoteUrl ? (
                    <a href={p.remoteUrl} target="_blank" rel="noopener noreferrer">
                      Open
                    </a>
                  ) : (
                    <span className="muted small">{p.error}</span>
                  )}
                  <time dateTime={p.createdAt}>{ago(new Date(p.createdAt))}</time>
                </li>
              ))}
            </ul>
          </>
        ) : null}
      </section>

      <section className="panel">
        <h2>Payments</h2>
        {w.payments.length ? (
          <ul className="adm-log">
            {w.payments.map((p) => (
              <li key={p.id}>
                {p.kind}
                {p.amount != null ? ` · ₦${Math.round(p.amount / 100).toLocaleString("en-NG")}` : ""}
                <time dateTime={p.receivedAt}>{day(p.receivedAt)}</time>
              </li>
            ))}
          </ul>
        ) : (
          <p className="muted">No payments yet.</p>
        )}
      </section>
    </>
  );
}
