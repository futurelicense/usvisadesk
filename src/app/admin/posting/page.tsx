import type { Metadata } from "next";
import Link from "next/link";
import { ago } from "@/lib/format";
import { PLATFORM_LABEL, PLATFORMS, PLATFORM_SHORT } from "@/lib/social";
import { postingHealth } from "@/server/admin-dashboard";
import { hasSecretKey } from "@/server/secret-box";
import { PROVIDERS } from "@/server/social";
import { publicOrigin } from "@/server/social/instagram";

export const metadata: Metadata = { title: "Direct posting — Admin" };
export const dynamic = "force-dynamic";

export default async function AdminPostingPage() {
  const h = await postingHealth();
  const keyReady = hasSecretKey();
  return (
    <>
      <header className="page-head">
        <h1>Direct posting</h1>
        <p className="muted">YouTube, TikTok and Instagram posting over the last 7 days.</p>
      </header>

      <div className="adm-stats">
        {PLATFORMS.map((p) => {
          const row = h.byPlatform.find((r) => r.platform === p);
          const envReady = PROVIDERS[p].envCreds() !== null;
          const ready = keyReady && (p !== "instagram" || publicOrigin() !== null);
          const own = h.ownApps.find((r) => r.platform === p)?.n ?? 0;
          const apps = `${envReady ? "Syntra's app" : "No Syntra app"}${own ? ` · ${own} own app${own === 1 ? "" : "s"}` : ""}`;
          return (
            <div key={p} className={`adm-stat${!ready ? "" : row?.failed ? " warn" : " ok"}`}>
              <span className="adm-stat-label">{PLATFORM_LABEL[p]}</span>
              <strong className="adm-stat-value">{row?.published ?? 0}</strong>
              <span className="adm-stat-note">
                {!keyReady
                  ? "Set SOCIAL_TOKEN_KEY first."
                  : !ready
                    ? "Set APP_URL to the public https address."
                    : `posted · ${row?.failed ?? 0} failed · ${row?.waiting ?? 0} in progress · ${apps}`}
                {keyReady && !envReady ? <small className="muted"> {PROVIDERS[p].missing()}</small> : null}
              </span>
            </div>
          );
        })}
      </div>

      <section className="panel">
        <h2>Recent failures</h2>
        {h.failures.length ? (
          <ul className="adm-log">
            {h.failures.map((f) => (
              <li key={f.id}>
                <span className={`pd-badge ${f.platform}`}>{PLATFORM_SHORT[f.platform]}</span> <Link href={`/admin/workspaces/${f.workspace_id}`}>{f.workspace_name}</Link>
                <span className="muted small"> · {f.error ?? "No reason given"}</span>
                <time dateTime={f.createdAt}>{ago(new Date(f.createdAt))}</time>
              </li>
            ))}
          </ul>
        ) : (
          <p className="muted">No failed posts.</p>
        )}
      </section>

      <section className="panel">
        <h2>Accounts that need reconnecting</h2>
        {h.expired.length ? (
          <ul className="adm-log">
            {h.expired.map((a) => (
              <li key={a.id}>
                <span className={`pd-badge ${a.platform}`}>{PLATFORM_SHORT[a.platform]}</span> {a.name} · <Link href={`/admin/workspaces/${a.workspace_id}`}>{a.workspace_name}</Link>
                {a.last_error ? <span className="muted small"> · {a.last_error}</span> : null}
              </li>
            ))}
          </ul>
        ) : (
          <p className="muted">All connected accounts are working.</p>
        )}
        <p className="muted small">Only the account&apos;s owner can reconnect it, from Settings → Connected accounts.</p>
      </section>
    </>
  );
}
