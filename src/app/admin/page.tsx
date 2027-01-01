import type { Metadata } from "next";
import Link from "next/link";
import { Bars } from "@/components/admin/Bars";
import { ago } from "@/lib/format";
import { overview, recentActions } from "@/server/admin-dashboard";

export const metadata: Metadata = { title: "Overview — Admin" };
export const dynamic = "force-dynamic";

const naira = (kobo: number) => `₦${Math.round(kobo / 100).toLocaleString("en-NG")}`;

const ACTION_TEXT: Record<string, string> = {
  extend_trial: "extended a trial",
  suspend_user: "suspended an account",
  restore_user: "restored an account",
  sign_out_user: "signed someone out",
};

function Stat({ label, value, note, tone, href }: { label: string; value: string | number; note?: string; tone?: "ok" | "warn" | "bad"; href?: string }) {
  const body = (
    <>
      <span className="adm-stat-label">{label}</span>
      <strong className="adm-stat-value">{value}</strong>
      {note ? <span className="adm-stat-note">{note}</span> : null}
    </>
  );
  return href ? (
    <Link href={href} className={`adm-stat${tone ? ` ${tone}` : ""}`}>
      {body}
    </Link>
  ) : (
    <div className={`adm-stat${tone ? ` ${tone}` : ""}`}>{body}</div>
  );
}

export default async function AdminOverviewPage() {
  const [o, actions] = await Promise.all([overview(), recentActions(8)]);
  const attention = [
    o.sources.failing ? { text: `${o.sources.failing} source${o.sources.failing === 1 ? " is" : "s are"} failing`, href: "/admin/sources" } : null,
    o.sources.stale ? { text: `${o.sources.stale} source${o.sources.stale === 1 ? " is" : "s are"} stale`, href: "/admin/sources" } : null,
    o.posting.failed7 ? { text: `${o.posting.failed7} direct post${o.posting.failed7 === 1 ? "" : "s"} failed this week`, href: "/admin/posting" } : null,
    o.posting.expiredAccounts ? { text: `${o.posting.expiredAccounts} connected account${o.posting.expiredAccounts === 1 ? " needs" : "s need"} reconnecting`, href: "/admin/posting" } : null,
    o.billing.pastDue ? { text: `${o.billing.pastDue} workspace${o.billing.pastDue === 1 ? " has" : "s have"} a failed payment`, href: "/admin/workspaces?status=past_due" } : null,
    o.posting.youtubeToday >= o.posting.youtubeCap * 0.8 ? { text: `YouTube uploads at ${o.posting.youtubeToday} of ${o.posting.youtubeCap} today`, href: "/admin/posting" } : null,
  ].filter(Boolean) as { text: string; href: string }[];

  return (
    <>
      <header className="page-head">
        <h1>Overview</h1>
        <p className="muted">How Syntra is doing right now. Figures are live.</p>
      </header>

      <section className={`adm-attention${attention.length ? "" : " clear"}`} aria-label="Needs attention">
        {attention.length ? (
          <ul>
            {attention.map((a) => (
              <li key={a.text}>
                <Link href={a.href}>{a.text}</Link>
              </li>
            ))}
          </ul>
        ) : (
          <p>Nothing needs attention.</p>
        )}
      </section>

      <h2 className="adm-h2">People</h2>
      <div className="adm-stats">
        <Stat label="Accounts" value={o.users.total} note={`+${o.users.new7} this week`} href="/admin/users" />
        <Stat label="Active this week" value={o.users.active7} note={o.users.total ? `${Math.round((o.users.active7 / o.users.total) * 100)}% of accounts` : undefined} />
        <Stat label="Workspaces" value={o.workspaces.total} note={`+${o.workspaces.new7} this week`} href="/admin/workspaces" />
        <Stat label="Suspended" value={o.users.suspended} tone={o.users.suspended ? "warn" : undefined} href="/admin/users?filter=suspended" />
      </div>

      <h2 className="adm-h2">Money</h2>
      <div className="adm-stats">
        <Stat label="Paying" value={o.billing.paying} note={`${naira(o.billing.mrrKobo)} a month`} tone="ok" href="/admin/workspaces?status=active" />
        <Stat label="In trial" value={o.billing.trialing} href="/admin/workspaces?status=trialing" />
        <Stat label="Payment failed" value={o.billing.pastDue} tone={o.billing.pastDue ? "bad" : undefined} href="/admin/workspaces?status=past_due" />
        <Stat label="Trial or plan ended" value={o.billing.ended} href="/admin/workspaces?status=ended" />
        <Stat label="Received, last 30 days" value={naira(o.billing.revenue30Kobo)} note={o.billing.enabled ? undefined : "Payments are off (no Paystack key)"} />
      </div>

      <div className="adm-charts">
        <Bars data={o.signups} label="New accounts, last 14 days" />
        <Bars data={o.shares} label="Posts shared, last 14 days" />
      </div>

      <h2 className="adm-h2">Content and posting</h2>
      <div className="adm-stats">
        <Stat label="Shared this week" value={o.content.shared7} note={`${o.content.drafts7} posts and ${o.content.infographics7} infographics made`} />
        <Stat label="Planned" value={o.content.planned} note={o.content.dueUnposted ? `${o.content.dueUnposted} past due, not posted` : undefined} />
        <Stat
          label="Posted directly this week"
          value={o.posting.published7}
          note={o.posting.waiting ? `${o.posting.waiting} in progress` : `${o.posting.accounts} connected accounts`}
          tone={o.posting.failed7 ? "warn" : undefined}
          href="/admin/posting"
        />
        <Stat label="YouTube uploads today" value={`${o.posting.youtubeToday} / ${o.posting.youtubeCap}`} tone={o.posting.youtubeToday >= o.posting.youtubeCap * 0.8 ? "warn" : undefined} />
      </div>

      <h2 className="adm-h2">Running costs and feeds</h2>
      <div className="adm-stats">
        <Stat label="AI drafts, last 24h" value={o.usage.aiToday} />
        <Stat label="Voiceover characters, last 24h" value={o.usage.voiceCharsToday.toLocaleString("en-GB")} note={`≈ $${((o.usage.voiceCharsToday / 1_000_000) * 16).toFixed(2)} at Azure rates`} />
        <Stat label="Live sources" value={o.sources.active} href="/admin/sources" />
        <Stat
          label="Sources with problems"
          value={o.sources.failing + o.sources.stale}
          note={`${o.sources.failing} failing, ${o.sources.stale} stale`}
          tone={o.sources.failing ? "bad" : o.sources.stale ? "warn" : "ok"}
          href="/admin/sources"
        />
      </div>

      <h2 className="adm-h2">Recent admin actions</h2>
      {actions.length ? (
        <ul className="adm-log">
          {actions.map((a) => (
            <li key={a.id}>
              <strong>{a.admin_email ?? "A removed admin"}</strong> {ACTION_TEXT[a.action] ?? a.action}
              {typeof a.detail.email === "string" ? ` · ${a.detail.email}` : typeof a.detail.name === "string" ? ` · ${a.detail.name}` : ""}
              {typeof a.detail.days === "number" ? ` (+${a.detail.days} days)` : ""}
              {typeof a.detail.reason === "string" && a.detail.reason ? ` · “${a.detail.reason}”` : ""}
              <time dateTime={a.createdAt}>{ago(new Date(a.createdAt))}</time>
            </li>
          ))}
        </ul>
      ) : (
        <p className="muted">No admin actions yet. Extending trials and suspending accounts are logged here.</p>
      )}
    </>
  );
}
