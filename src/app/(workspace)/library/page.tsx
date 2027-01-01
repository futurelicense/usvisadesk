import type { Metadata } from "next";
import Link from "next/link";
import { removeDraft, removeInfographic, toggleBookmark } from "@/app/actions/workspace";
import { InfoMini } from "@/components/library/InfoMini";
import { Planner } from "@/components/schedule/Planner";
import { Icon } from "@/components/shell/icons";
import { contentFingerprint } from "@/lib/studio/design";
import { getStoredUpdate } from "@/server/feed";
import { listInfographics } from "@/server/infographics";
import { listPlans } from "@/server/schedule";
import { listDrafts, requireWorkspace, savedUpdateIds } from "@/server/workspace";
import "./library.css";

export const metadata: Metadata = { title: "Library" };
export const dynamic = "force-dynamic";

const SHOWS = [
  { id: "all", label: "All" },
  { id: "planned", label: "Planned" },
  { id: "drafts", label: "Drafts" },
  { id: "published", label: "Published" },
  { id: "saved", label: "Saved" },
] as const;
type Show = (typeof SHOWS)[number]["id"];

function when(iso: string, now: Date): string {
  const d = new Date(iso);
  const days = Math.floor((now.getTime() - d.getTime()) / 86_400_000);
  const hours = Math.round((now.getTime() - d.getTime()) / 3_600_000);
  if (hours < 1) return "Just now";
  if (hours < 24) return `${hours}h ago`;
  if (days < 2) return "Yesterday";
  return d.toLocaleDateString("en-US", { month: "short", day: "numeric" });
}

type Entry =
  | { kind: "post"; at: string; id: string; title: string; excerpt: string; published: boolean; verified: boolean; original: boolean }
  | { kind: "infographic"; at: string; id: string; title: string; published: boolean; spec: Parameters<typeof InfoMini>[0]["spec"] }
  | { kind: "saved"; at: string; id: string; title: string; source: string; official: boolean; url: string };

export default async function LibraryPage({ searchParams }: { searchParams: Promise<{ show?: string }> }) {
  const { show: raw } = await searchParams;
  const show: Show = SHOWS.some((s) => s.id === raw) ? (raw as Show) : "all";
  const ctx = await requireWorkspace("/library");
  const [drafts, infographics, savedIds, plans] = await Promise.all([
    listDrafts(ctx.workspace.id),
    listInfographics(ctx.workspace.id),
    savedUpdateIds(ctx.workspace.id),
    listPlans(ctx.workspace.id),
  ]);
  const openPlans = plans.filter((p) => !p.doneAt);
  const planned = new Set(openPlans.map((p) => `${p.kind}:${p.itemId}`));
  const saved = (await Promise.all(savedIds.slice(0, 100).map((id) => getStoredUpdate(id, ctx.niche)))).filter((i) => i !== null);
  const now = new Date();

  const entries: Entry[] = [
    ...drafts.map((d) => ({
      kind: "post" as const,
      at: d.publishedAt ?? d.updatedAt,
      id: d.id,
      title: d.title || "Untitled post",
      excerpt: (d.design.caption ?? d.design.body ?? "").trim(),
      published: Boolean(d.publishedAt),
      verified: d.verifiedHash !== null && d.verifiedHash === contentFingerprint(d.design),
      original: d.origin === "original",
    })),
    ...infographics.map((i) => ({
      kind: "infographic" as const,
      at: i.publishedAt ?? i.updatedAt,
      id: i.id,
      title: i.title,
      published: Boolean(i.publishedAt),
      spec: i.spec,
    })),
    ...saved.map((u) => ({
      kind: "saved" as const,
      at: u.publishedAt,
      id: u.id,
      title: u.title,
      source: u.sourceName.split(" · ")[0],
      official: u.sourceTier === "official",
      url: u.url,
    })),
  ].sort((a, b) => b.at.localeCompare(a.at));

  const visible = entries.filter((e) =>
    show === "planned"
      ? false
      : show === "all"
      ? true
      : show === "saved"
        ? e.kind === "saved"
        : show === "published"
          ? e.kind !== "saved" && e.published
          : e.kind !== "saved" && !e.published,
  );
  const counts: Record<Show, number> = {
    all: entries.length,
    planned: openPlans.length,
    drafts: entries.filter((e) => e.kind !== "saved" && !e.published).length,
    published: entries.filter((e) => e.kind !== "saved" && e.published).length,
    saved: entries.filter((e) => e.kind === "saved").length,
  };

  return (
    <div className="library">
      <header className="l-bar">
        <div className="l-bar-row">
          <h1>Library</h1>
          <nav className="l-tabs" aria-label="Show">
            {SHOWS.map((s) => (
              <Link
                key={s.id}
                href={s.id === "all" ? "/library" : `/library?show=${s.id}`}
                className={`s-chip${show === s.id ? " active" : ""}`}
                aria-current={show === s.id ? "true" : undefined}
              >
                {s.label} <span className="s-count">{counts[s.id]}</span>
              </Link>
            ))}
          </nav>
          <div className="l-new">
            <Link href="/studio?new=1" className="s-btn">
              <Icon name="post" size={16} /> New post
            </Link>
            <Link href="/infographic?new=1" className="s-btn">
              <Icon name="chart" size={16} /> New infographic
            </Link>
          </div>
        </div>
        <div className="s-gradient-rule" />
      </header>

      {show === "planned" ? (
        <Planner initial={plans} />
      ) : visible.length ? (
        <div className="l-grid">
          {visible.map((e) =>
            e.kind === "infographic" ? (
              <article key={`i-${e.id}`} className="l-card">
                <Link href={`/infographic?id=${e.id}`} className="l-cover" aria-label={`Open infographic: ${e.title}`}>
                  <InfoMini spec={e.spec} />
                </Link>
                <div className="l-foot">
                  <span className={`s-tag ${e.published ? "published" : "draft"}`}>{e.published ? "Published" : "Draft"}</span>
                  {planned.has(`infographic:${e.id}`) ? (
                    <Link href="/library?show=planned" className="s-tag planned">
                      <Icon name="clock" size={12} /> Planned
                    </Link>
                  ) : null}
                  <span className="s-mono">{when(e.at, now)}</span>
                  <form action={removeInfographic} className="l-delete">
                    <input type="hidden" name="infographicId" value={e.id} />
                    <button type="submit" className="s-icon-btn" title="Delete infographic">
                      <Icon name="trash" size={16} />
                      <span className="visually-hidden">Delete {e.title}</span>
                    </button>
                  </form>
                </div>
              </article>
            ) : e.kind === "post" ? (
              <article key={`p-${e.id}`} className="l-card l-post">
                <div className="l-head">
                  <span className={`s-tag ${e.published ? "published" : "draft"}`}>{e.published ? "Published" : "Draft"}</span>
                  {planned.has(`draft:${e.id}`) ? (
                    <Link href="/library?show=planned" className="s-tag planned">
                      <Icon name="clock" size={12} /> Planned
                    </Link>
                  ) : null}
                  <span className="s-mono">{when(e.at, now)}</span>
                </div>
                <h2>
                  <Link href={`/studio?draft=${e.id}`}>{e.title}</Link>
                </h2>
                {e.excerpt ? <p className="l-excerpt">{e.excerpt}</p> : null}
                <div className="l-foot">
                  <span className="s-mono l-note">
                    {e.original ? "Original post" : "From an update"} · {e.verified ? "Checked" : "Not checked yet"}
                  </span>
                  <form action={removeDraft} className="l-delete">
                    <input type="hidden" name="draftId" value={e.id} />
                    <button type="submit" className="s-icon-btn" title="Delete post">
                      <Icon name="trash" size={16} />
                      <span className="visually-hidden">Delete {e.title}</span>
                    </button>
                  </form>
                </div>
              </article>
            ) : (
              <article key={`s-${e.id}`} className="l-card l-post">
                <div className="l-head">
                  <span className="s-tag saved">Saved · {e.official ? "Official" : "Reported"}</span>
                  <span className="s-mono">{when(e.at, now)}</span>
                </div>
                <h2>
                  <a href={e.url} target="_blank" rel="noopener noreferrer">
                    {e.title}
                  </a>
                </h2>
                <p className="s-mono l-note">{e.source}</p>
                <div className="l-foot">
                  <Link href={`/studio?update=${e.id}`} className="s-btn">
                    Make a post
                  </Link>
                  <form action={toggleBookmark} className="l-delete">
                    <input type="hidden" name="updateId" value={e.id} />
                    <input type="hidden" name="save" value="0" />
                    <button type="submit" className="s-icon-btn" aria-pressed title="Remove from saved">
                      <Icon name="bookmark-filled" size={16} />
                      <span className="visually-hidden">Remove from saved: {e.title}</span>
                    </button>
                  </form>
                </div>
              </article>
            ),
          )}
        </div>
      ) : (
        <div className="l-empty">
          <span className="s-empty-icon">
            <Icon name="library" />
          </span>
          <h2>{show === "saved" ? "Nothing saved yet." : show === "published" ? "Nothing published yet." : "Your Library is empty."}</h2>
          <p>
            {show === "saved"
              ? "Save any update in Today with the bookmark button to keep it here."
              : show === "published"
                ? "Posts and infographics show up here once you download or share them."
                : "Posts, infographics and saved updates you make in Today collect here."}
          </p>
          <Link href="/updates" className="s-btn primary">
            Go to Today
          </Link>
        </div>
      )}
    </div>
  );
}
