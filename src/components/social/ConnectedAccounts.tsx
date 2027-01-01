"use client";

import { useEffect, useState } from "react";
import { toast } from "@/components/shell/celebrate";
import { Icon } from "@/components/shell/icons";
import { PLATFORM_LABEL, PLATFORMS, type Platform, type SocialAccountView } from "@/lib/social";

const ABOUT: Record<Platform, string> = {
  youtube: "Post reels as Shorts to your channel.",
  tiktok: "Post reels to your TikTok profile.",
  instagram: "Post reels and photos. Needs a Business or Creator account.",
};

interface Props {
  initial: SocialAccountView[];
  platforms: Record<Platform, { ready: boolean; missing: string }>;
  notice: { tone: "ok" | "warn"; text: string } | null;
}

/** Settings → Connected accounts: link YouTube, TikTok and Instagram for direct posting. */
export function ConnectedAccounts({ initial, platforms, notice }: Props) {
  const [accounts, setAccounts] = useState(initial);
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
          const { ready, missing } = platforms[p];
          return (
            <li key={p} className="connect-platform">
              <div className="connect-head">
                <span className={`pd-badge ${p}`}>{PLATFORM_LABEL[p]}</span>
                <small className="muted">{ABOUT[p]}</small>
                {ready ? (
                  <a className="s-btn" href={`/api/social/${p}/connect?next=${encodeURIComponent("/workspace#connections")}`}>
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
                          {a.status === "active" ? (a.handle ? `@${a.handle.replace(/^@/, "")}` : "Connected") : (a.lastError ?? "Needs reconnecting")}
                        </small>
                      </span>
                      {a.status !== "active" && ready ? (
                        <a className="s-btn primary" href={`/api/social/${p}/connect?next=${encodeURIComponent("/workspace#connections")}`}>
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
            </li>
          );
        })}
      </ul>
    </section>
  );
}
