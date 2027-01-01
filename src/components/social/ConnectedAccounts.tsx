"use client";

import { useEffect, useState } from "react";
import { toast } from "@/components/shell/celebrate";
import { Icon } from "@/components/shell/icons";
import { PLATFORM_LABEL, PLATFORM_SHORT, PLATFORMS, type Platform, type PlatformStatus, type SocialAccountView } from "@/lib/social";

const ABOUT: Record<Platform, string> = {
  youtube: "Post reels as Shorts to your channel.",
  tiktok: "Post reels to your TikTok profile.",
  instagram: "Post reels and photos. Needs a Business or Creator account.",
};

/** How to make an app on each platform, in the order the developer sites ask for things. */
const GUIDE: Record<Platform, { site: string; url: string; steps: string[]; note: string; idLabel: string; secretLabel: string }> = {
  youtube: {
    site: "Google Cloud Console",
    url: "https://console.cloud.google.com/apis/library/youtube.googleapis.com",
    steps: [
      "Create a project and turn on the YouTube Data API v3.",
      "Set up the OAuth consent screen. While it's in testing, add everyone who'll connect as a test user.",
      "Create an OAuth client ID of type “Web application” and add the redirect URI below.",
    ],
    note: "Until Google audits your project, videos it uploads stay private. While the consent screen is in testing, connections expire after 7 days. Each project gets about 100 uploads a day.",
    idLabel: "Client ID",
    secretLabel: "Client secret",
  },
  tiktok: {
    site: "TikTok for Developers",
    url: "https://developers.tiktok.com/apps",
    steps: [
      "Create an app and add Login Kit and the Content Posting API, with Direct Post turned on.",
      "Add the redirect URI below under Login Kit.",
      "Copy the client key and client secret.",
    ],
    note: "Until TikTok audits your app, posts can only be private (“Only me”) and at most 5 accounts can post through it each day.",
    idLabel: "Client key",
    secretLabel: "Client secret",
  },
  instagram: {
    site: "Meta for Developers",
    url: "https://developers.facebook.com/apps",
    steps: [
      "Create an app and add the Instagram product, choosing “API setup with Instagram login”.",
      "Under business login settings, add the redirect URI below.",
      "Copy the Instagram app ID and Instagram app secret (not the Facebook app's).",
    ],
    note: "While the app is in development, only Instagram accounts added as testers can connect.",
    idLabel: "Instagram app ID",
    secretLabel: "Instagram app secret",
  },
};

interface Props {
  initial: SocialAccountView[];
  platforms: Record<Platform, PlatformStatus>;
  notice: { tone: "ok" | "warn"; text: string } | null;
  /** The site's address, for the redirect URI the owner registers. */
  origin: string;
  canManageApps: boolean;
}

const connectHref = (p: Platform) => `/api/social/${p}/connect?next=${encodeURIComponent("/workspace#connections")}`;

/** Settings → Connected accounts: link YouTube, TikTok and Instagram for direct posting. */
export function ConnectedAccounts({ initial, platforms: initialPlatforms, notice, origin, canManageApps }: Props) {
  const [accounts, setAccounts] = useState(initial);
  const [platforms, setPlatforms] = useState(initialPlatforms);
  const [busy, setBusy] = useState<string | null>(null);

  // Tidy the address after a connection round trip.
  useEffect(() => {
    if (!notice) return;
    const url = new URL(window.location.href);
    url.searchParams.delete("connected");
    url.searchParams.delete("social_error");
    window.history.replaceState(null, "", url.pathname + url.search + url.hash);
  }, [notice]);

  async function disconnect(a: SocialAccountView) {
    if (!window.confirm(`Disconnect ${a.name}? Syntra will no longer be able to post there.`)) return;
    setBusy(a.id);
    const res = await fetch(`/api/social/accounts/${a.id}`, { method: "DELETE" }).catch(() => null);
    setBusy(null);
    if (res?.ok) {
      setAccounts((all) => all.filter((x) => x.id !== a.id));
      toast("Disconnected", a.name);
    } else toast("That didn't work", "Try again in a moment.");
  }

  /** After keys change, accounts made with the old keys need reconnecting; reload their state. */
  async function keysChanged(p: Platform, status: PlatformStatus) {
    setPlatforms((all) => ({ ...all, [p]: status }));
    const res = await fetch("/api/social/accounts").catch(() => null);
    const data = res?.ok ? ((await res.json()) as { accounts: SocialAccountView[] }) : null;
    if (data) setAccounts(data.accounts);
  }

  return (
    <section className="panel" id="connections" aria-labelledby="connections-title">
      <h2 id="connections-title">Connected accounts</h2>
      <p className="muted">Post reels and photos straight from the Studio. You choose every post; nothing goes out on its own.</p>
      {notice ? (
        <p className={`connect-notice ${notice.tone}`} role="status">
          {notice.text}
        </p>
      ) : null}
      <ul className="connect-list">
        {PLATFORMS.map((p) => {
          const mine = accounts.filter((a) => a.platform === p);
          const status = platforms[p];
          const { ready, missing } = status;
          return (
            <li key={p} className="connect-platform">
              <div className="connect-head">
                <span className={`pd-badge ${p}`}>{PLATFORM_LABEL[p]}</span>
                <small className="muted">{ABOUT[p]}</small>
                {status.own ? <span className="connect-chip">Your app</span> : null}
                {ready ? (
                  <a className="s-btn" href={connectHref(p)}>
                    <Icon name="plus" size={16} /> {mine.length ? "Add another" : "Connect"}
                  </a>
                ) : (
                  <span className="connect-off" title={missing}>
                    Not set up yet
                  </span>
                )}
              </div>
              {mine.length ? (
                <ul className="connect-accounts">
                  {mine.map((a) => (
                    <li key={a.id}>
                      {a.avatarUrl ? (
                        // Platform avatars come from their CDNs.
                        // eslint-disable-next-line @next/next/no-img-element
                        <img src={a.avatarUrl} alt="" width={32} height={32} referrerPolicy="no-referrer" />
                      ) : (
                        <span className="connect-avatar">{a.name.slice(0, 1).toUpperCase()}</span>
                      )}
                      <span className="connect-name">
                        <strong>{a.name}</strong>
                        <small className={a.status === "active" ? "muted" : "warn"}>
                          {a.status === "active"
                            ? `${a.handle ? `@${a.handle.replace(/^@/, "")}` : "Connected"}${a.ownApp ? " · through your app" : ""}`
                            : (a.lastError ?? "Needs reconnecting")}
                        </small>
                      </span>
                      {a.status !== "active" && ready ? (
                        <a className="s-btn primary" href={connectHref(p)}>
                          Reconnect
                        </a>
                      ) : null}
                      <button type="button" className="s-btn ghost" disabled={busy === a.id} onClick={() => void disconnect(a)}>
                        Disconnect
                      </button>
                    </li>
                  ))}
                </ul>
              ) : null}
              {!ready ? <p className="connect-missing muted">{missing}</p> : null}
              <OwnApp platform={p} status={status} origin={origin} canManage={canManageApps} onChange={(s) => void keysChanged(p, s)} />
            </li>
          );
        })}
      </ul>
    </section>
  );
}

function OwnApp({
  platform: p,
  status,
  origin,
  canManage,
  onChange,
}: {
  platform: Platform;
  status: PlatformStatus;
  origin: string;
  canManage: boolean;
  onChange: (s: PlatformStatus) => void;
}) {
  const guide = GUIDE[p];
  const redirect = `${origin}/api/social/${p}/callback`;
  const [clientId, setClientId] = useState(status.own?.clientId ?? "");
  const [secret, setSecret] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function send(method: "PUT" | "DELETE") {
    if (method === "DELETE" && !window.confirm(`Stop using your own ${PLATFORM_SHORT[p]} app? Accounts connected through it will need connecting again.`)) return;
    setSaving(true);
    setError(null);
    const res = await fetch(`/api/social/apps/${p}`, {
      method,
      headers: { "Content-Type": "application/json" },
      body: method === "PUT" ? JSON.stringify({ clientId, clientSecret: secret }) : undefined,
    }).catch(() => null);
    setSaving(false);
    const data = res ? ((await res.json().catch(() => ({}))) as { error?: string; status?: PlatformStatus }) : {};
    if (!res?.ok || !data.status) {
      setError(data.error ?? "That didn't save. Try again in a moment.");
      return;
    }
    setSecret("");
    if (method === "DELETE") setClientId("");
    onChange(data.status);
    toast(method === "PUT" ? "App keys saved" : "Using Syntra's app", method === "PUT" ? `Connect your ${PLATFORM_SHORT[p]} account to use them.` : PLATFORM_SHORT[p]);
  }

  async function copy() {
    await navigator.clipboard?.writeText(redirect).catch(() => undefined);
    toast("Copied", "Redirect URI");
  }

  // Open by default when there's no other way to connect.
  const needed = !status.envReady && !status.own;

  return (
    <details className="connect-app" open={needed && canManage ? true : undefined}>
      <summary>
        {status.own ? `Using your own ${PLATFORM_SHORT[p]} app` : `Use your own ${PLATFORM_SHORT[p]} app`}
        <small className="muted">{status.own ? ` · ${status.own.clientId.slice(0, 14)}…` : " · your own limits and approvals"}</small>
      </summary>
      <div className="connect-app-body">
        <p className="muted small">
          Posts go through an app you own on {guide.site}, under your own daily limits and approval, instead of Syntra&apos;s.
          {status.envReady ? " Leave this empty to keep using Syntra's app." : ""}
        </p>
        <ol className="connect-steps">
          <li>
            Open{" "}
            <a href={guide.url} target="_blank" rel="noreferrer noopener">
              {guide.site}
            </a>
            .
          </li>
          {guide.steps.map((s) => (
            <li key={s}>{s}</li>
          ))}
        </ol>
        <div className="connect-redirect">
          <span className="small muted">Redirect URI</span>
          <code>{redirect}</code>
          <button type="button" className="s-btn ghost small" onClick={() => void copy()}>
            Copy
          </button>
        </div>
        <p className="connect-app-note small">{guide.note}</p>
        {canManage ? (
          <form
            className="connect-app-form"
            onSubmit={(e) => {
              e.preventDefault();
              void send("PUT");
            }}
          >
            <label>
              <span>{guide.idLabel}</span>
              <input value={clientId} onChange={(e) => setClientId(e.target.value)} autoComplete="off" spellCheck={false} required />
            </label>
            <label>
              <span>{guide.secretLabel}</span>
              <input
                type="password"
                value={secret}
                onChange={(e) => setSecret(e.target.value)}
                autoComplete="new-password"
                spellCheck={false}
                placeholder={status.own ? "Saved. Leave blank to keep it." : ""}
                required={!status.own || clientId.trim() !== status.own.clientId}
              />
            </label>
            {error ? (
              <p className="connect-app-error" role="alert">
                {error}
              </p>
            ) : null}
            <div className="connect-app-actions">
              <button type="submit" className="s-btn primary" disabled={saving}>
                {saving ? "Saving…" : status.own ? "Update keys" : "Save keys"}
              </button>
              {status.own ? (
                <button type="button" className="s-btn ghost danger" disabled={saving} onClick={() => void send("DELETE")}>
                  Remove
                </button>
              ) : null}
            </div>
            <p className="muted small">The secret is encrypted on the server and never shown again.</p>
          </form>
        ) : (
          <p className="muted small">Only the workspace owner can add or change app keys.</p>
        )}
      </div>
    </details>
  );
}
