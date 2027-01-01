"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { buzz, toast } from "@/components/shell/celebrate";
import { Icon } from "@/components/shell/icons";
import {
  ACCEPTS,
  CAPTION_LIMIT,
  checkOptions,
  PLATFORM_LABEL,
  PLATFORM_SHORT,
  TIKTOK_PRIVACY_LABEL,
  TITLE_LIMIT,
  type Platform,
  type PostOptions,
  type SocialAccountView,
  type SocialPostView,
  type TikTokCreatorInfo,
  type TikTokPrivacy,
} from "@/lib/social";
import { uploadMedia } from "./upload";

export interface PostTarget {
  draftId?: string | null;
  infographicId?: string | null;
}

interface Props {
  kind: "video" | "image";
  /** Makes the file to post: an MP4 reel or a JPEG. Reports progress 0..1. */
  makeFile: (onProgress: (p: number) => void) => Promise<Blob>;
  /** Saves the post if needed and says what it is. */
  ensureItem: () => Promise<PostTarget | null>;
  caption: string;
  title: string;
  planId?: string | null;
  /** Why posting is blocked right now (e.g. the accuracy check), or null. */
  blocked?: string | null;
  /** Reel length in seconds, checked against TikTok's limit for the account. */
  lengthSec?: number;
  onPublished?: () => void;
}

type Phase = { step: "idle" } | { step: "making"; p: number } | { step: "uploading"; p: number } | { step: "sending" } | { step: "watching" };

const initialOptions = (platform: Platform, caption: string, title: string): PostOptions => ({
  caption: caption.slice(0, CAPTION_LIMIT[platform]),
  ...(platform === "youtube" ? { title: title.slice(0, TITLE_LIMIT) } : {}),
  allowComments: false,
  allowDuet: false,
  allowStitch: false,
  brandOrganic: false,
  brandedContent: false,
  aiGenerated: false,
});

const STATUS_TEXT: Record<SocialPostView["status"], string> = {
  queued: "Waiting to upload…",
  processing: "Uploaded, the platform is processing it…",
  published: "Posted",
  failed: "Didn't post",
};

/** "Post directly" to connected YouTube, TikTok and Instagram accounts. */
export function PostDirect({ kind, makeFile, ensureItem, caption, title, planId, blocked, lengthSec, onPublished }: Props) {
  const [accounts, setAccounts] = useState<SocialAccountView[] | null>(null);
  const [platforms, setPlatforms] = useState<Record<Platform, boolean>>({ youtube: false, tiktok: false, instagram: false });
  const [chosen, setChosen] = useState<string[]>([]);
  const [options, setOptions] = useState<Record<string, PostOptions>>({});
  const [creators, setCreators] = useState<Record<string, TikTokCreatorInfo | { error: string }>>({});
  const [commercial, setCommercial] = useState<Record<string, boolean>>({});
  const [phase, setPhase] = useState<Phase>({ step: "idle" });
  const [error, setError] = useState<string | null>(null);
  const [posts, setPosts] = useState<SocialPostView[]>([]);
  const celebrated = useRef(false);

  useEffect(() => {
    let live = true;
    fetch("/api/social/accounts", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : { accounts: [], platforms: {} }))
      .then((d: { accounts: SocialAccountView[]; platforms: Partial<Record<Platform, boolean>> }) => {
        if (!live) return;
        setAccounts(d.accounts);
        setPlatforms({ youtube: false, tiktok: false, instagram: false, ...d.platforms });
      })
      .catch(() => live && setAccounts([]));
    return () => {
      live = false;
    };
  }, []);

  const usable = useMemo(() => (accounts ?? []).filter((a) => platforms[a.platform] && ACCEPTS[a.platform].includes(kind)), [accounts, platforms, kind]);
  const other = (accounts ?? []).filter((a) => platforms[a.platform] && !ACCEPTS[a.platform].includes(kind));

  async function toggle(a: SocialAccountView) {
    if (chosen.includes(a.id)) return setChosen(chosen.filter((id) => id !== a.id));
    setChosen([...chosen, a.id]);
    setOptions((o) => (o[a.id] ? o : { ...o, [a.id]: initialOptions(a.platform, caption, title) }));
    if (a.platform === "tiktok" && !creators[a.id]) {
      const res = await fetch(`/api/social/accounts/${a.id}/creator`, { cache: "no-store" }).catch(() => null);
      const data = res ? ((await res.json().catch(() => null)) as { creator?: TikTokCreatorInfo; error?: string } | null) : null;
      setCreators((c) => ({ ...c, [a.id]: data?.creator ?? { error: data?.error ?? "TikTok didn't answer. Try again." } }));
    }
  }

  const set = (id: string, patch: Partial<PostOptions>) => setOptions((o) => ({ ...o, [id]: { ...o[id], ...patch } }));

  const picked = usable.filter((a) => chosen.includes(a.id));
  const problems = picked
    .map((a) => {
      const o = options[a.id];
      const creator = creators[a.id];
      if (a.platform === "tiktok") {
        if (!creator) return "Loading the TikTok account…";
        if ("error" in creator) return creator.error;
        if (lengthSec && lengthSec > creator.maxDurationSec) return `This TikTok account can post videos up to ${creator.maxDurationSec}s.`;
        if (commercial[a.id] && !o.brandOrganic && !o.brandedContent) return "Say whether the TikTok promotes your brand or a third party, or turn off “Promotional content”.";
      }
      return o ? checkOptions(a.platform, kind, o, a.platform === "tiktok" && creator && !("error" in creator) ? creator : null) : null;
    })
    .filter(Boolean) as string[];

  const poll = useCallback(async (ids: string[]) => {
    for (let i = 0; i < 240; i++) {
      await new Promise((r) => setTimeout(r, i < 5 ? 2500 : 5000));
      const res = await fetch(`/api/social/posts?ids=${ids.join(",")}`, { cache: "no-store" }).catch(() => null);
      if (!res?.ok) continue;
      const { posts: next } = (await res.json()) as { posts: SocialPostView[] };
      setPosts(next);
      if (next.some((p) => p.status === "published") && !celebrated.current) {
        celebrated.current = true;
        buzz([14, 60, 22]);
        onPublished?.();
      }
      if (next.every((p) => p.status === "published" || p.status === "failed")) break;
    }
    setPhase({ step: "idle" });
  }, [onPublished]);

  async function post() {
    setError(null);
    celebrated.current = false;
    try {
      const target = await ensureItem();
      if (!target?.draftId && !target?.infographicId) throw new Error("Save the post first.");
      setPhase({ step: "making", p: 0 });
      const blob = await makeFile((p) => setPhase({ step: "making", p }));
      setPhase({ step: "uploading", p: 0 });
      const mediaId = await uploadMedia(blob, kind, (p) => setPhase({ step: "uploading", p }));
      setPhase({ step: "sending" });
      const res = await fetch("/api/social/posts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mediaId,
          draftId: target.draftId ?? null,
          infographicId: target.infographicId ?? null,
          planId: planId ?? null,
          targets: picked.map((a) => ({ accountId: a.id, options: options[a.id] })),
        }),
      });
      const data = (await res.json().catch(() => null)) as { posts?: SocialPostView[]; error?: string } | null;
      if (!res.ok || !data?.posts) throw new Error(data?.error ?? "Posting didn't start. Try again.");
      setPosts(data.posts);
      setChosen([]);
      setPhase({ step: "watching" });
      toast("Posting started", "You can leave this page; it carries on.");
      void poll(data.posts.map((p) => p.id));
    } catch (err) {
      setError((err as Error).message);
      setPhase({ step: "idle" });
    }
  }

  if (accounts === null) return <div className="pd pd-loading" aria-hidden="true" />;
  const anyConfigured = Object.values(platforms).some(Boolean);
  if (!anyConfigured) return null;

  const busy = phase.step !== "idle" && phase.step !== "watching";
  return (
    <div className="pd">
      {usable.length ? (
        <ul className="pd-accounts">
          {usable.map((a) => {
            const on = chosen.includes(a.id);
            const o = options[a.id];
            const creator = creators[a.id];
            return (
              <li key={a.id} className={`pd-account${on ? " on" : ""}${a.status !== "active" ? " expired" : ""}`}>
                <label className="pd-pick">
                  <input type="checkbox" checked={on} disabled={a.status !== "active" || busy} onChange={() => void toggle(a)} />
                  <span className={`pd-badge ${a.platform}`}>{PLATFORM_SHORT[a.platform]}</span>
                  <span className="pd-name">
                    <strong>{a.platform === "tiktok" && creator && !("error" in creator) ? creator.nickname : a.name}</strong>
                    <small>{a.status !== "active" ? "Needs reconnecting in Settings" : a.handle ? `@${a.handle.replace(/^@/, "")}` : PLATFORM_LABEL[a.platform]}</small>
                  </span>
                </label>
                {on && o ? (
                  <div className="pd-options">
                    {a.platform === "youtube" ? (
                      <>
                        <label className="pd-field">
                          <span>Title</span>
                          <input value={o.title ?? ""} maxLength={TITLE_LIMIT} onChange={(e) => set(a.id, { title: e.target.value })} />
                        </label>
                        <fieldset className="pd-choice">
                          <legend>Who can watch</legend>
                          {(["public", "unlisted", "private"] as const).map((p) => (
                            <label key={p}>
                              <input type="radio" name={`yt-privacy-${a.id}`} checked={o.privacy === p} onChange={() => set(a.id, { privacy: p })} />
                              {p === "public" ? "Public" : p === "unlisted" ? "Unlisted" : "Private"}
                            </label>
                          ))}
                        </fieldset>
                        <fieldset className="pd-choice">
                          <legend>Made for kids?</legend>
                          <label>
                            <input type="radio" name={`yt-kids-${a.id}`} checked={o.madeForKids === false} onChange={() => set(a.id, { madeForKids: false })} />
                            No
                          </label>
                          <label>
                            <input type="radio" name={`yt-kids-${a.id}`} checked={o.madeForKids === true} onChange={() => set(a.id, { madeForKids: true })} />
                            Yes
                          </label>
                        </fieldset>
                      </>
                    ) : null}
                    {a.platform === "tiktok" ? (
                      creator && !("error" in creator) ? (
                        <>
                          <label className="pd-field">
                            <span>Who can view this video</span>
                            <select value={o.privacy ?? ""} onChange={(e) => set(a.id, { privacy: e.target.value as TikTokPrivacy })}>
                              <option value="" disabled>
                                Choose…
                              </option>
                              {creator.privacyOptions.map((p) => (
                                <option key={p} value={p} disabled={p === "SELF_ONLY" && o.brandedContent}>
                                  {TIKTOK_PRIVACY_LABEL[p] ?? p}
                                  {p === "SELF_ONLY" && o.brandedContent ? " (not for branded content)" : ""}
                                </option>
                              ))}
                            </select>
                          </label>
                          <fieldset className="pd-choice">
                            <legend>Allow others to</legend>
                            <label className={creator.commentDisabled ? "off" : undefined}>
                              <input type="checkbox" disabled={creator.commentDisabled} checked={Boolean(o.allowComments) && !creator.commentDisabled} onChange={(e) => set(a.id, { allowComments: e.target.checked })} />
                              Comment
                            </label>
                            <label className={creator.duetDisabled ? "off" : undefined}>
                              <input type="checkbox" disabled={creator.duetDisabled} checked={Boolean(o.allowDuet) && !creator.duetDisabled} onChange={(e) => set(a.id, { allowDuet: e.target.checked })} />
                              Duet
                            </label>
                            <label className={creator.stitchDisabled ? "off" : undefined}>
                              <input type="checkbox" disabled={creator.stitchDisabled} checked={Boolean(o.allowStitch) && !creator.stitchDisabled} onChange={(e) => set(a.id, { allowStitch: e.target.checked })} />
                              Stitch
                            </label>
                          </fieldset>
                          <label className="pd-toggle">
                            <input
                              type="checkbox"
                              checked={Boolean(commercial[a.id])}
                              onChange={(e) => {
                                setCommercial((c) => ({ ...c, [a.id]: e.target.checked }));
                                if (!e.target.checked) set(a.id, { brandOrganic: false, brandedContent: false });
                              }}
                            />
                            <span>
                              <strong>Promotional content</strong>
                              <small>Turn on if this video promotes yourself, a brand, product or service.</small>
                            </span>
                          </label>
                          {commercial[a.id] ? (
                            <div className="pd-choice stacked">
                              <label>
                                <input type="checkbox" checked={Boolean(o.brandOrganic)} onChange={(e) => set(a.id, { brandOrganic: e.target.checked })} />
                                <span>
                                  Your brand <small>Labelled “Promotional content”.</small>
                                </span>
                              </label>
                              <label>
                                <input
                                  type="checkbox"
                                  checked={Boolean(o.brandedContent)}
                                  onChange={(e) => set(a.id, { brandedContent: e.target.checked, ...(e.target.checked && o.privacy === "SELF_ONLY" ? { privacy: undefined } : {}) })}
                                />
                                <span>
                                  Branded content <small>Labelled “Paid partnership”.</small>
                                </span>
                              </label>
                            </div>
                          ) : null}
                          <p className="pd-consent">
                            By posting, you agree to TikTok&apos;s{" "}
                            {o.brandedContent ? (
                              <>
                                <a href="https://www.tiktok.com/legal/page/global/bc-policy/en" target="_blank" rel="noopener noreferrer">
                                  Branded Content Policy
                                </a>{" "}
                                and{" "}
                              </>
                            ) : null}
                            <a href="https://www.tiktok.com/legal/page/global/music-usage-confirmation/en" target="_blank" rel="noopener noreferrer">
                              Music Usage Confirmation
                            </a>
                            . It can take a few minutes to appear on the profile.
                          </p>
                        </>
                      ) : (
                        <p className="pd-note">{creator ? creator.error : "Loading the TikTok account…"}</p>
                      )
                    ) : null}
                    {a.platform === "instagram" ? <p className="pd-note">Posts as a {kind === "video" ? "Reel, also shown in the feed" : "photo"}.</p> : null}
                    <label className="pd-field">
                      <span>
                        Caption <small>{o.caption.length}/{CAPTION_LIMIT[a.platform]}</small>
                      </span>
                      <textarea rows={3} maxLength={CAPTION_LIMIT[a.platform]} value={o.caption} onChange={(e) => set(a.id, { caption: e.target.value })} />
                    </label>
                    {a.platform !== "instagram" && kind === "video" ? (
                      <label className="pd-toggle small">
                        <input type="checkbox" checked={Boolean(o.aiGenerated)} onChange={(e) => set(a.id, { aiGenerated: e.target.checked })} />
                        <span>Label as AI-generated (e.g. it has an AI voiceover)</span>
                      </label>
                    ) : null}
                  </div>
                ) : null}
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="pd-note">
          {other.length
            ? `${other.map((a) => PLATFORM_SHORT[a.platform]).join(" and ")} take${other.length === 1 ? "s" : ""} reels only. Switch to Reel to post there.`
            : "Connect YouTube, TikTok or Instagram to post from here."}{" "}
          <Link href="/workspace#connections">Connected accounts</Link>
        </p>
      )}

      {picked.length ? (
        <>
          {blocked ? <p className="pd-note warn">{blocked}</p> : problems[0] ? <p className="pd-note warn">{problems[0]}</p> : null}
          <button type="button" className="primary pd-go" disabled={busy || Boolean(blocked) || problems.length > 0} onClick={() => void post()}>
            {phase.step === "making"
              ? kind === "video"
                ? `Making the reel… ${Math.round(phase.p * 100)}%`
                : "Preparing the image…"
              : phase.step === "uploading"
                ? `Uploading… ${Math.round(phase.p * 100)}%`
                : phase.step === "sending"
                  ? "Starting…"
                  : `Post to ${picked.length === 1 ? PLATFORM_SHORT[picked[0].platform] : `${picked.length} accounts`}`}
          </button>
        </>
      ) : null}
      {error ? (
        <p className="pd-note warn" role="alert">
          {error}
        </p>
      ) : null}

      {posts.length ? (
        <ul className="pd-results" aria-live="polite">
          {posts.map((p) => (
            <li key={p.id} className={`pd-result ${p.status}`}>
              <span className={`pd-badge ${p.platform}`}>{PLATFORM_SHORT[p.platform]}</span>
              <span className="pd-result-text">
                <strong>{STATUS_TEXT[p.status]}</strong>
                <small>{p.status === "failed" ? p.error : p.accountName}</small>
              </span>
              {p.status === "published" && p.remoteUrl ? (
                <a className="s-btn" href={p.remoteUrl} target="_blank" rel="noopener noreferrer">
                  Open <Icon name="external" size={14} />
                </a>
              ) : p.status === "queued" || p.status === "processing" ? (
                <span className="pd-spin" aria-hidden="true" />
              ) : null}
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
