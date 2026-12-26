"use client";

import { type ChangeEvent, type KeyboardEvent, useActionState, useEffect, useMemo, useState } from "react";
import { completeOnboarding, type FormState } from "@/app/actions/workspace";
import { Canvas } from "@/components/studio/Canvas";
import { templatesFor, type IndustrySettings } from "@/lib/industry";
import { createDraft, FORMATS, PALETTES } from "@/lib/studio/draft";
import type { Brand, FontId } from "@/lib/studio/types";
import type { UpdateItem } from "@/lib/types";

export interface IndustryOption {
  id: string;
  name: string;
  description: string;
  topics: string[];
  settings: IndustrySettings;
  sources: { id: string; name: string; tier: string; isDefault: boolean; reference: boolean; host: string }[];
}

interface PreviewItem extends UpdateItem {
  sourceIds: string[];
}

const STEPS = ["Follow", "Sources", "Your brand"] as const;
const MAX_LANES = 6;
const MAX_LOGO_BYTES = 500_000;
const PREVIEW_WIDTH = 340;

const FONT_LABELS: Record<FontId, string> = { editorial: "Editorial serif", modern: "Modern sans", classic: "Classic" };

function paletteOf(label: string) {
  return (PALETTES.find((p) => p.label === label) ?? PALETTES[0]).palette;
}

function timeAgo(iso: string): string {
  const hours = Math.round((Date.now() - new Date(iso).getTime()) / 3_600_000);
  if (hours < 1) return "just now";
  if (hours < 48) return `${hours}h ago`;
  return `${Math.round(hours / 24)}d ago`;
}

/** Setup in four steps, with live previews of the feed and of a post in the workspace's brand. */
export function OnboardingForm({ industries, next, userName }: { industries: IndustryOption[]; next?: string; userName: string }) {
  const [state, action, pending] = useActionState<FormState, FormData>(completeOnboarding, {});
  const [step, setStep] = useState(0);
  const [name, setName] = useState("");
  // Industries in the order picked: the first one is the primary industry.
  const [picked, setPicked] = useState<string[]>([]);
  const [laneId, setLaneId] = useState<string | null>(null);
  // Choices are kept per industry, so switching back and forth doesn't lose them.
  const [selected, setSelected] = useState<Record<string, string[]>>({});
  const [handle, setHandle] = useState("");
  const [paletteChoice, setPaletteChoice] = useState<string | null>(null);
  const [font, setFont] = useState<FontId>("editorial");
  const [logo, setLogo] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [previews, setPreviews] = useState<Record<string, PreviewItem[] | "error">>({});

  const industry = industries.find((i) => i.id === picked[0]) ?? null;
  const lanes = picked.map((id) => industries.find((i) => i.id === id)).filter((i): i is IndustryOption => !!i);
  const lane = lanes.find((l) => l.id === laneId) ?? lanes[0] ?? null;
  const industryId = lane?.id ?? null;
  const chosenFor = (ind: IndustryOption) => selected[ind.id] ?? ind.sources.filter((s) => s.isDefault).map((s) => s.id);
  const chosen = useMemo(() => (lane ? chosenFor(lane) : []), [lane, selected]); // eslint-disable-line react-hooks/exhaustive-deps
  const paletteLabel = paletteChoice ?? industry?.settings.defaultPalette ?? PALETTES[0].label;

  // Load the industry's recent headlines once it's chosen.
  useEffect(() => {
    if (!industryId || previews[industryId]) return;
    let active = true;
    (async () => {
      try {
        const res = await fetch(`/api/onboarding/preview?niche=${industryId}`);
        const data = (await res.json()) as { items?: PreviewItem[] };
        if (active) setPreviews((p) => ({ ...p, [industryId]: res.ok && data.items ? data.items : "error" }));
      } catch {
        if (active) setPreviews((p) => ({ ...p, [industryId]: "error" }));
      }
    })();
    return () => {
      active = false;
    };
  }, [industryId, previews]);

  const preview = industryId ? previews[industryId] : undefined;
  const liveItems = useMemo(
    () => (Array.isArray(preview) ? preview.filter((i) => i.sourceIds.some((id) => chosen.includes(id))) : []),
    [preview, chosen],
  );

  const feeds = lane?.sources.filter((s) => !s.reference) ?? [];
  const chosenFeeds = feeds.filter((s) => chosen.includes(s.id));
  const totalFeeds = lanes.reduce((n, l) => n + l.sources.filter((s) => !s.reference && chosenFor(l).includes(s.id)).length, 0);

  function toggle(id: string, on: boolean) {
    if (!lane) return;
    setSelected((s) => ({ ...s, [lane.id]: on ? [...new Set([...chosen, id])] : chosen.filter((x) => x !== id) }));
  }

  function setAll(ids: string[], on: boolean) {
    if (!lane) return;
    setSelected((s) => ({ ...s, [lane.id]: on ? [...new Set([...chosen, ...ids])] : chosen.filter((x) => !ids.includes(x)) }));
  }

  function pick(id: string, on: boolean) {
    setProblem(null);
    setPicked((p) => {
      if (!on) return p.filter((x) => x !== id);
      if (p.length >= MAX_LANES) {
        setProblem(`You can follow up to ${MAX_LANES} industries.`);
        return p;
      }
      return [...p, id];
    });
    if (on && !picked.length) setPaletteChoice(null);
  }

  function makePrimary(id: string) {
    setPicked((p) => [id, ...p.filter((x) => x !== id)]);
  }

  function canLeave(current: number): string | null {
    if (current === 0 && !picked.length) return "Pick at least one industry to continue.";
    if (current === 1 && !totalFeeds) return "Choose at least one source for your feed.";
    if (current === 2 && !name.trim()) return "Name your workspace to continue.";
    return null;
  }

  function go(to: number) {
    if (to > step) {
      for (let s = step; s < to; s++) {
        const reason = canLeave(s);
        if (reason) {
          setStep(s);
          setProblem(reason);
          return;
        }
      }
    }
    setProblem(null);
    setStep(to);
  }

  function onKeyDown(event: KeyboardEvent<HTMLFormElement>) {
    // Enter moves to the next step instead of submitting early.
    if (event.key === "Enter" && step < STEPS.length - 1 && (event.target as HTMLElement).tagName === "INPUT") {
      event.preventDefault();
      go(step + 1);
    }
  }

  function onLogo(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (!file) {
      setLogo(null);
      return;
    }
    if (file.size > MAX_LOGO_BYTES) {
      setProblem("That logo is over 500 KB. Please use a smaller file.");
      event.target.value = "";
      return;
    }
    setProblem(null);
    const reader = new FileReader();
    reader.onload = () => setLogo(String(reader.result));
    reader.readAsDataURL(file);
  }

  // The sample post uses a real recent headline when there is one.
  const brand: Brand = { name: name.trim(), handle: handle.trim(), logo, font, palette: paletteOf(paletteLabel) };
  const sampleItem: UpdateItem | null = industry
    ? (liveItems[0] ?? {
        id: "sample",
        title: `Your latest ${industry.name.toLowerCase()} update appears here`,
        summary: "A short summary from the source goes here, ready for you to edit.",
        url: "",
        publishedAt: new Date().toISOString(),
        sourceName: industry.sources.find((s) => !s.reference)?.name ?? industry.name,
        sourceTier: "official",
        tags: [],
      })
    : null;
  const sampleDesign = industry && sampleItem ? createDraft(sampleItem, brand, industry.settings) : null;
  const sampleScale = PREVIEW_WIDTH / FORMATS.square.width;

  const groups = industry
    ? [
        { title: "Official sources", items: industry.sources.filter((s) => !s.reference && s.tier === "official") },
        { title: "News coverage", items: industry.sources.filter((s) => !s.reference && s.tier === "news") },
        { title: "Pinned links", items: industry.sources.filter((s) => s.reference) },
      ].filter((g) => g.items.length)
    : [];

  return (
    <form action={action} className="ob" onKeyDown={onKeyDown} noValidate>
      <input type="hidden" name="next" value={next ?? ""} />

      <header className="ob-head">
        <p className="ob-kicker s-eyebrow">{userName ? `Welcome, ${userName.split(" ")[0]}` : "Welcome"} · Step {step + 1} of {STEPS.length}</p>
        <div className="ob-progress" aria-hidden>
          <span style={{ width: `${((step + 1) / STEPS.length) * 100}%` }} />
        </div>
        <ol className="ob-steps" aria-label="Setup steps">
          {STEPS.map((label, i) => (
            <li key={label} className={i === step ? "current" : i < step ? "done" : undefined} aria-current={i === step ? "step" : undefined}>
              <button type="button" onClick={() => go(i)} disabled={pending}>
                <span className="ob-step-num">{i < step ? "✓" : i + 1}</span>
                {label}
              </button>
            </li>
          ))}
        </ol>
      </header>

      <section className="ob-step" hidden={step !== 0} aria-labelledby="ob-s2">
        <h2 id="ob-s2">What do you want to follow?</h2>
        <p className="muted">
          Pick one or more industries. Each one becomes a lane on your Today page, with its own sources, topics and post templates.
          The first you pick is your main one.
        </p>
        <p className="ob-count s-mono" aria-live="polite">
          {picked.length ? `${picked.length} picked` : "Pick at least one"}
        </p>
        <div className="ob-industries" role="group" aria-labelledby="ob-s2">
          {industries.map((ind) => {
            const p = paletteOf(ind.settings.defaultPalette);
            const feedCount = ind.sources.filter((s) => !s.reference).length;
            const official = ind.sources.filter((s) => !s.reference && s.tier === "official").length;
            return (
              <label key={ind.id} className={`ob-card${picked.includes(ind.id) ? " selected" : ""}`}>
                <input type="checkbox" checked={picked.includes(ind.id)} onChange={(e) => pick(ind.id, e.target.checked)} />
                {picked.includes(ind.id) ? (
                  <span className="ob-card-order s-mono">
                    {picked[0] === ind.id ? (
                      "Main"
                    ) : (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.preventDefault();
                          makePrimary(ind.id);
                        }}
                      >
                        Make main
                      </button>
                    )}
                  </span>
                ) : null}
                <span className="ob-card-swatch" style={{ background: p.background }} aria-hidden>
                  <span style={{ background: p.accent }} />
                  <span style={{ background: p.ink }} />
                </span>
                <span className="ob-card-name">{ind.name}</span>
                <span className="ob-card-desc">{ind.description}</span>
                <span className="ob-card-meta">
                  {feedCount} sources{official ? ` · ${official} official` : ""}
                  {ind.settings.requireVerification ? " · source checks" : ""}
                </span>
                <span className="ob-chips">
                  {ind.topics.slice(0, 4).map((t) => (
                    <span key={t} className="ob-chip">
                      {t}
                    </span>
                  ))}
                </span>
              </label>
            );
          })}
        </div>
        {picked.map((id) => (
          <input key={id} type="hidden" name="nicheId" value={id} />
        ))}
      </section>

      <section className="ob-step" hidden={step !== 1} aria-labelledby="ob-s3">
        <h2 id="ob-s3">{lanes.length > 1 ? "Your sources" : lane ? `Your ${lane.name} sources` : "Your sources"}</h2>
        <p className="muted">
          We picked the recommended sources for you. Untick any you don&apos;t want; the preview updates as you go.
        </p>
        {lanes.length > 1 ? (
          <div className="ob-lanes" role="tablist" aria-label="Industries">
            {lanes.map((l) => (
              <button key={l.id} type="button" role="tab" aria-selected={lane?.id === l.id} className={`s-chip${lane?.id === l.id ? " active" : ""}`} onClick={() => setLaneId(l.id)}>
                {l.name}
                <span className="s-count">{l.sources.filter((s) => !s.reference && chosenFor(l).includes(s.id)).length}</span>
              </button>
            ))}
          </div>
        ) : null}
        {/* Every picked industry's choices are submitted, not only the one on screen. */}
        {lanes
          .filter((l) => l.id !== lane?.id)
          .flatMap((l) => chosenFor(l).map((sid) => <input key={`${l.id}:${sid}`} type="hidden" name={`sources:${l.id}`} value={sid} />))}
        {lane ? (
          <div className="ob-split">
            <div className="ob-sources">
              <p className="ob-count" aria-live="polite">
                Following {chosenFeeds.length} of {feeds.length} sources
              </p>
              {groups.map((g) => {
                const ids = g.items.map((s) => s.id);
                const all = ids.every((id) => chosen.includes(id));
                return (
                  <fieldset key={g.title} className="ob-group">
                    <legend>
                      {g.title}
                      <button type="button" className="link-button" onClick={() => setAll(ids, !all)}>
                        {all ? "Clear" : "Select all"}
                      </button>
                    </legend>
                    {g.items.map((s) => (
                      <label key={s.id} className={`ob-source${chosen.includes(s.id) ? " on" : ""}`}>
                        <input
                          type="checkbox"
                          name={`sources:${lane.id}`}
                          value={s.id}
                          checked={chosen.includes(s.id)}
                          onChange={(e) => toggle(s.id, e.target.checked)}
                        />
                        <span className="ob-source-name">{s.name}</span>
                        <span className="ob-source-host">{s.host === "news.google.com" ? "News search across publishers" : s.host}</span>
                      </label>
                    ))}
                  </fieldset>
                );
              })}
            </div>
            <aside className="ob-preview" aria-label="Latest headlines from your sources">
              <h3>Latest from your sources</h3>
              {preview === undefined ? (
                <p className="muted">Loading recent headlines…</p>
              ) : preview === "error" ? (
                <p className="muted">Couldn&apos;t load a preview right now. Your feed will still work.</p>
              ) : liveItems.length ? (
                <ul>
                  {liveItems.slice(0, 7).map((i) => (
                    <li key={i.id}>
                      <span className={`tier tier-${i.sourceTier}`}>{i.sourceTier === "official" ? "Official" : "News"}</span>
                      <span className="ob-headline">{i.title}</span>
                      <span className="muted small">
                        {i.sourceName.split(" · ")[0]} · {timeAgo(i.publishedAt)}
                      </span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="muted">
                  {chosenFeeds.length ? "New items will appear here after the first refresh." : "Choose a source to see headlines."}
                </p>
              )}
            </aside>
          </div>
        ) : (
          <p className="muted">Pick an industry first.</p>
        )}
      </section>

      <section className="ob-step" hidden={step !== 2} aria-labelledby="ob-s4">
        <h2 id="ob-s4">Make it yours</h2>
        <p className="muted">This is how your posts will look. You can fine-tune everything in the Studio later.</p>
        <div className="ob-split">
          <div>
            <label className="field ob-name">
              <span>Workspace name</span>
              <input name="workspaceName" value={name} onChange={(e) => setName(e.target.value)} placeholder="Maple Media" maxLength={120} />
              <small className="muted">Usually your firm, brand or team. It appears on your posts unless you add a handle.</small>
            </label>
            <label className="field">
              <span>Handle or name on posts</span>
              <input name="handle" value={handle} onChange={(e) => setHandle(e.target.value)} placeholder="@yourbrand" maxLength={80} />
            </label>
            <fieldset className="ob-group">
              <legend>Colors</legend>
              <input type="hidden" name="palette" value={paletteChoice ?? ""} />
              <div className="ob-palettes">
                {PALETTES.map((p) => (
                  <button
                    key={p.label}
                    type="button"
                    className={`ob-palette${paletteLabel === p.label ? " selected" : ""}`}
                    aria-pressed={paletteLabel === p.label}
                    onClick={() => setPaletteChoice(p.label)}
                  >
                    <span className="ob-palette-swatch" style={{ background: p.palette.background, color: p.palette.accent }}>
                      Aa
                    </span>
                    {p.label}
                    {industry?.settings.defaultPalette === p.label ? <span className="muted small"> · suggested</span> : null}
                  </button>
                ))}
              </div>
            </fieldset>
            <label className="field">
              <span>Font</span>
              <select name="font" value={font} onChange={(e) => setFont(e.target.value as FontId)}>
                {(Object.keys(FONT_LABELS) as FontId[]).map((f) => (
                  <option key={f} value={f}>
                    {FONT_LABELS[f]}
                  </option>
                ))}
              </select>
            </label>
            <label className="field">
              <span>Logo (optional; PNG, JPEG, or SVG up to 500 KB)</span>
              <input name="logo" type="file" accept="image/png,image/jpeg,image/svg+xml" onChange={onLogo} />
            </label>
          </div>
          <aside className="ob-post" aria-label="Sample post">
            {sampleDesign ? (
              <>
                <div className="canvas-frame ob-post-frame" style={{ width: PREVIEW_WIDTH, height: FORMATS.square.height * sampleScale }}>
                  <div className="canvas-scale" style={{ transform: `scale(${sampleScale})` }}>
                    <Canvas design={sampleDesign} item={sampleItem} brand={brand} />
                  </div>
                </div>
                <p className="muted small">
                  {industry ? `${templatesFor(industry.settings).alert.label} template` : ""}
                  {industry?.settings.disclaimer ? " · includes your industry's disclaimer" : ""}
                </p>
              </>
            ) : (
              <p className="muted">Choose an industry to see a sample post.</p>
            )}
          </aside>
        </div>
      </section>

      {problem || state.error ? (
        <p className="form-error" role="alert">
          {problem ?? state.error}
        </p>
      ) : null}

      <div className="ob-nav">
        {step > 0 ? (
          <button type="button" className="button-secondary" onClick={() => go(step - 1)} disabled={pending}>
            Back
          </button>
        ) : (
          <span />
        )}
        {/* Separate keys: reusing one element would turn the click on Continue into a submit. */}
        {step < STEPS.length - 1 ? (
          <button key="continue" type="button" className="button-primary" onClick={() => go(step + 1)}>
            Continue →
          </button>
        ) : (
          <button key="submit" type="submit" className="button-primary" disabled={pending}>
            {pending ? "Setting up your desk…" : "Start my 14-day trial"}
          </button>
        )}
      </div>
    </form>
  );
}
