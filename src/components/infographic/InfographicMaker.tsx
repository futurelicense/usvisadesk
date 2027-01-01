"use client";

import { toBlob } from "html-to-image";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { PlanButton } from "@/components/schedule/PlanButton";
import { PostDirectButton } from "@/components/social/PostDirectButton";
import { toJpeg } from "@/components/social/upload";
import { Icon } from "@/components/shell/icons";
import {
  amountOf,
  INFO_CHARTS,
  INFO_COLORS,
  INFO_TEMPLATES,
  MAX_ROWS,
  normalizeSpec,
  type InfoColor,
  type InfoSpec,
  type InfoTemplate,
} from "@/lib/infographic";
import { InfoCanvas, type InfoBlock } from "./InfoCanvas";
import { celebrateResponse } from "@/components/shell/celebrate";

const SIZE = 1080;
const SAVE_DELAY_MS = 800;
const UNDO_LIMIT = 50;

interface Props {
  initial: InfoSpec;
  id: string | null;
  updateId: string | null;
  lane?: string;
  sourceLabel: string | null;
  aiEnabled: boolean;
  /** Opened from a reminder: the plan to finish when this is shared. */
  postPlan?: string | null;
}

async function readJson<T>(res: Response): Promise<T | null> {
  try {
    return (await res.json()) as T;
  } catch {
    return null;
  }
}

/** Templates on the left, the infographic in the middle, settings for the selected block on the right. */
export function InfographicMaker({ initial, id: initialId, updateId, lane, sourceLabel, aiEnabled, postPlan = null }: Props) {
  const [spec, setSpec] = useState<InfoSpec>(initial);
  const [history, setHistory] = useState<InfoSpec[]>([]);
  const [selected, setSelected] = useState<InfoBlock>("stat");
  const [preview, setPreview] = useState(false);
  const [id, setId] = useState<string | null>(initialId);
  const [save, setSave] = useState<"idle" | "saving" | "saved" | "error">(initialId ? "saved" : "idle");
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [filling, setFilling] = useState(false);
  const [scale, setScale] = useState(0.5);
  const stage = useRef<HTMLDivElement>(null);
  const exportRef = useRef<HTMLDivElement>(null);
  const specRef = useRef(spec);
  const idRef = useRef(initialId);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const dirty = useRef(false);
  const running = useRef<Promise<boolean> | null>(null);

  // Fit the 1080px canvas to the space available.
  useEffect(() => {
    const node = stage.current;
    if (!node) return;
    const observer = new ResizeObserver(([entry]) => {
      const { width, height } = entry.contentRect;
      setScale(Math.max(0.2, Math.min((width - 32) / SIZE, (height - 32) / SIZE, 0.75)));
    });
    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  const saveNow = useCallback(async (): Promise<boolean> => {
    if (timer.current) {
      clearTimeout(timer.current);
      timer.current = null;
    }
    if (running.current) await running.current;
    if (!dirty.current) return true;
    dirty.current = false;
    setSave("saving");
    const run = (async () => {
      try {
        const current = idRef.current;
        const res = await fetch(current ? `/api/infographics/${current}` : "/api/infographics", {
          method: current ? "PATCH" : "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ spec: specRef.current, updateId }),
        });
        const data = await readJson<{ infographic?: { id: string }; error?: string }>(res);
        if (!res.ok || !data?.infographic) throw new Error(data?.error ?? `Couldn't save (HTTP ${res.status}).`);
        if (!current) {
          idRef.current = data.infographic.id;
          setId(data.infographic.id);
          window.history.replaceState(null, "", `/infographic?id=${data.infographic.id}`);
        }
        if (!dirty.current) setSave("saved");
        return true;
      } catch (error) {
        dirty.current = true;
        setSave("error");
        setNotice(error instanceof Error ? error.message : "Couldn't save.");
        return false;
      }
    })();
    running.current = run;
    try {
      return await run;
    } finally {
      running.current = null;
    }
  }, [updateId]);

  const change = useCallback(
    (patch: Partial<InfoSpec>) => {
      setHistory((h) => [...h.slice(-UNDO_LIMIT + 1), specRef.current]);
      const next = normalizeSpec({ ...specRef.current, ...patch });
      specRef.current = next;
      setSpec(next);
      dirty.current = true;
      setSave("idle");
      if (timer.current) clearTimeout(timer.current);
      timer.current = setTimeout(() => void saveNow(), SAVE_DELAY_MS);
    },
    [saveNow],
  );

  function undo() {
    setHistory((h) => {
      const prev = h.at(-1);
      if (!prev) return h;
      specRef.current = prev;
      setSpec(prev);
      dirty.current = true;
      if (timer.current) clearTimeout(timer.current);
      timer.current = setTimeout(() => void saveNow(), SAVE_DELAY_MS);
      return h.slice(0, -1);
    });
  }

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const typing = (e.target as HTMLElement).closest("input, textarea");
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "z" && !typing) {
        e.preventDefault();
        undo();
      }
      if (e.key === "Escape" && preview) setPreview(false);
    };
    const onHide = () => {
      if (dirty.current) void saveNow();
    };
    document.addEventListener("keydown", onKey);
    window.addEventListener("pagehide", onHide);
    return () => {
      document.removeEventListener("keydown", onKey);
      window.removeEventListener("pagehide", onHide);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [preview, saveNow]);

  function pickTemplate(template: InfoTemplate) {
    const patch: Partial<InfoSpec> = { template };
    // Give a new template something to show, from what's already there.
    if (template === "compare" && !spec.rows.length) {
      patch.rows = [
        { label: "This year", value: spec.stat.value || "0", amount: amountOf(spec.stat.value) || 1 },
        { label: "Last year", value: "", amount: 0 },
      ];
      patch.heading = spec.heading || "Comparison";
    }
    if (template === "timeline" && !spec.steps.length) patch.steps = [{ when: "Now", text: spec.stat.label || spec.title }, { when: "Next", text: "" }];
    if (template === "list" && !spec.items.length) patch.items = [spec.stat.label || spec.title || "First point"];
    if (template !== "stat" && !spec.title) patch.title = spec.stat.label;
    change(patch);
    setSelected(template === "stat" ? "stat" : "chart");
  }

  async function render(): Promise<Blob | null> {
    const node = exportRef.current;
    if (!node) return null;
    await new Promise((r) => requestAnimationFrame(r));
    return toBlob(node, { width: SIZE, height: SIZE, pixelRatio: 1, cacheBust: true });
  }

  async function markPublished() {
    dirty.current = dirty.current || !idRef.current;
    if (await saveNow()) {
      if (idRef.current) await celebrateResponse(await fetch(`/api/infographics/${idRef.current}/publish${postPlan ? `?plan=${postPlan}` : ""}`, { method: "POST" }).catch(() => null));
    }
  }

  /** Saves first if needed, so it can be scheduled. */
  async function ensureSaved(): Promise<string | null> {
    dirty.current = dirty.current || !idRef.current;
    await saveNow();
    return idRef.current;
  }

  const fileName = () => `${(spec.stat.label || spec.title || "infographic").toLowerCase().replace(/[^a-z0-9]+/g, "-").slice(0, 50)}.png`;

  async function download() {
    setBusy(true);
    setNotice(null);
    try {
      const blob = await render();
      if (!blob) throw new Error();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = fileName();
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 2000);
      setNotice("PNG downloaded.");
      await markPublished();
    } catch {
      setNotice("The download didn't work. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  async function share() {
    setBusy(true);
    setNotice(null);
    try {
      const blob = await render();
      if (!blob) throw new Error();
      const file = new File([blob], fileName(), { type: "image/png" });
      if (navigator.canShare?.({ files: [file] })) {
        await navigator.share({ files: [file], text: [spec.stat.label || spec.title, spec.source].filter(Boolean).join("\n\n") });
        await markPublished();
      } else if (typeof ClipboardItem !== "undefined" && navigator.clipboard?.write) {
        await navigator.clipboard.write([new ClipboardItem({ "image/png": blob })]);
        setNotice("Image copied. Paste it into WhatsApp, LinkedIn or any post.");
        await markPublished();
      } else {
        setNotice("Sharing isn't available in this browser. Download the PNG instead.");
      }
    } catch (error) {
      if ((error as Error)?.name !== "AbortError") setNotice("Sharing didn't work. Download the PNG instead.");
    } finally {
      setBusy(false);
    }
  }

  async function fillWithAi() {
    if (!updateId) return;
    setFilling(true);
    setNotice(null);
    try {
      const res = await fetch("/api/studio/draft", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ itemId: updateId, niche: lane }),
      });
      const data = await readJson<{ draft?: { headline: string; keyFigure: string; whatChanged: string; whoIsAffected: string; sufficient: boolean }; error?: string }>(res);
      if (!res.ok || !data?.draft) throw new Error(data?.error ?? "The AI draft didn't work this time.");
      if (!data.draft.sufficient) throw new Error("The source doesn't say enough to fill this in. Add the facts by hand.");
      const d = data.draft;
      change({
        title: d.headline,
        stat: { ...spec.stat, value: d.keyFigure || spec.stat.value, label: d.headline },
        items: [d.whatChanged, d.whoIsAffected].filter(Boolean),
      });
      setNotice("Filled from the source. Check every figure before you share.");
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "The AI draft didn't work this time.");
    } finally {
      setFilling(false);
    }
  }

  const rowsEditor = (
    <div className="im-rows">
      {spec.rows.map((r, i) => (
        <div key={i} className="im-row">
          <input aria-label={`Row ${i + 1} label`} value={r.label} placeholder="Label" onChange={(e) => change({ rows: spec.rows.map((x, j) => (j === i ? { ...x, label: e.target.value } : x)) })} />
          <input
            aria-label={`Row ${i + 1} value`}
            value={r.value}
            placeholder="Value"
            onChange={(e) => change({ rows: spec.rows.map((x, j) => (j === i ? { ...x, value: e.target.value, amount: amountOf(e.target.value) } : x)) })}
          />
          <button type="button" className="s-icon-btn" onClick={() => change({ rows: spec.rows.filter((_, j) => j !== i) })} title="Remove row">
            <Icon name="close" size={16} />
            <span className="visually-hidden">Remove row {i + 1}</span>
          </button>
        </div>
      ))}
      {spec.rows.length < MAX_ROWS ? (
        <button type="button" className="s-btn ghost im-add" onClick={() => change({ rows: [...spec.rows, { label: "", value: "", amount: 0 }] })}>
          <Icon name="plus" size={16} /> Add row
        </button>
      ) : null}
      <small>Bar lengths follow the numbers in each value.</small>
    </div>
  );

  const saveLabel = save === "saving" ? "Saving…" : save === "saved" ? "Saved to Library" : save === "error" ? "Not saved" : id ? "Unsaved changes" : "Not saved yet";

  return (
    <div className={`im${preview ? " preview" : ""}`}>
      <header className="im-top">
        <Link href="/library" className="s-icon-btn" title="Back to Library">
          <Icon name="back" />
          <span className="visually-hidden">Back to Library</span>
        </Link>
        <h1>
          <img src="/syntra-mark.png" alt="" width={22} height={22} /> Infographic Maker
        </h1>
        <span className="im-save s-mono" aria-live="polite">
          {saveLabel}
        </span>
        {sourceLabel ? <span className="im-src s-mono">Source: {sourceLabel}</span> : null}
      </header>

      <aside className="im-templates" aria-label="Templates">
        <p className="s-eyebrow">Templates</p>
        {INFO_TEMPLATES.map((t) => (
          <button key={t.id} type="button" className={`im-tpl${spec.template === t.id ? " active" : ""}`} aria-pressed={spec.template === t.id} onClick={() => pickTemplate(t.id)}>
            <span className={`im-tpl-art ${t.id}`} aria-hidden>
              <i />
              <i />
              <i />
            </span>
            <span>{t.label}</span>
          </button>
        ))}
      </aside>

      <main className="im-stage" ref={stage}>
        <div className="im-canvas" style={{ width: SIZE * scale, height: SIZE * scale }}>
          <div className="im-scale" style={{ transform: `scale(${scale})` }}>
            <InfoCanvas spec={spec} selected={preview ? null : selected} onSelect={preview ? undefined : setSelected} clean={preview} />
          </div>
        </div>
        {notice ? (
          <p className="im-notice" role="status">
            {notice}
          </p>
        ) : null}
      </main>

      <aside className="im-panel" aria-label="Settings for the selected block">
        <h2>{selected === "stat" ? (spec.chart === "split" ? "Split callout" : "Stat block") : selected === "chart" ? (spec.template === "timeline" ? "Timeline" : spec.template === "list" ? "List" : "Bars") : "Footer"}</h2>
        <p className="im-panel-sub">Settings for selected block</p>

        <div className="im-group">
          <p className="s-label">Color</p>
          <div className="im-swatches">
            {(Object.keys(INFO_COLORS) as InfoColor[]).map((c) => (
              <button
                key={c}
                type="button"
                className={`im-swatch${spec.color === c ? " active" : ""}`}
                style={{ background: INFO_COLORS[c] }}
                aria-pressed={spec.color === c}
                onClick={() => change({ color: c })}
              >
                <span className="visually-hidden">{c}</span>
              </button>
            ))}
          </div>
        </div>

        <div className="im-group">
          <p className="s-label">Text size</p>
          <div className="im-seg">
            {(["s", "m", "l"] as const).map((s) => (
              <button key={s} type="button" className={spec.size === s ? "active" : undefined} aria-pressed={spec.size === s} onClick={() => change({ size: s })}>
                {s.toUpperCase()}
              </button>
            ))}
          </div>
        </div>

        {spec.template === "stat" && selected !== "footer" ? (
          <div className="im-group">
            <p className="s-label">Chart type</p>
            <div className="im-options">
              {INFO_CHARTS.map((c) => (
                <button key={c.id} type="button" className={spec.chart === c.id ? "active" : undefined} aria-pressed={spec.chart === c.id} onClick={() => change({ chart: c.id })}>
                  {c.label}
                </button>
              ))}
            </div>
          </div>
        ) : null}

        <div className="im-group im-fields">
          <p className="s-label">Content</p>
          {selected === "stat" ? (
            <>
              {spec.chart === "split" ? (
                <>
                  <p className="im-hint">The two numbers come from the first two rows.</p>
                  {rowsEditor}
                </>
              ) : (
                <>
                  <label className="s-field">
                    <span>Number</span>
                    <input value={spec.stat.value} onChange={(e) => change({ stat: { ...spec.stat, value: e.target.value } })} placeholder="€7" />
                  </label>
                  <label className="s-field">
                    <span>Side note</span>
                    <input value={spec.stat.note} onChange={(e) => change({ stat: { ...spec.stat, note: e.target.value } })} placeholder="3-year validity" />
                  </label>
                </>
              )}
              <label className="s-field">
                <span>What it means</span>
                <textarea rows={3} value={spec.stat.label} onChange={(e) => change({ stat: { ...spec.stat, label: e.target.value } })} />
              </label>
              {spec.chart === "hero" ? (
                <button type="button" className="s-btn ghost im-add" onClick={() => { change({ rows: spec.rows.length ? spec.rows : [{ label: "", value: "", amount: 0 }] }); setSelected("chart"); }}>
                  <Icon name="chart" size={16} /> {spec.rows.length ? "Edit comparison bars" : "Add comparison bars"}
                </button>
              ) : null}
            </>
          ) : selected === "chart" ? (
            <>
              {spec.template !== "stat" ? (
                <label className="s-field">
                  <span>Title</span>
                  <textarea rows={2} value={spec.title} onChange={(e) => change({ title: e.target.value })} />
                </label>
              ) : null}
              <label className="s-field">
                <span>Heading</span>
                <input value={spec.heading} onChange={(e) => change({ heading: e.target.value })} placeholder="Fee comparison" />
              </label>
              {spec.template === "timeline" ? (
                <div className="im-rows">
                  {spec.steps.map((s, i) => (
                    <div key={i} className="im-row">
                      <input aria-label={`Step ${i + 1} date`} value={s.when} placeholder="When" onChange={(e) => change({ steps: spec.steps.map((x, j) => (j === i ? { ...x, when: e.target.value } : x)) })} />
                      <input aria-label={`Step ${i + 1} text`} value={s.text} placeholder="What happens" onChange={(e) => change({ steps: spec.steps.map((x, j) => (j === i ? { ...x, text: e.target.value } : x)) })} />
                      <button type="button" className="s-icon-btn" onClick={() => change({ steps: spec.steps.filter((_, j) => j !== i) })} title="Remove step">
                        <Icon name="close" size={16} />
                        <span className="visually-hidden">Remove step {i + 1}</span>
                      </button>
                    </div>
                  ))}
                  {spec.steps.length < MAX_ROWS ? (
                    <button type="button" className="s-btn ghost im-add" onClick={() => change({ steps: [...spec.steps, { when: "", text: "" }] })}>
                      <Icon name="plus" size={16} /> Add step
                    </button>
                  ) : null}
                </div>
              ) : spec.template === "list" ? (
                <div className="im-rows">
                  {spec.items.map((t, i) => (
                    <div key={i} className="im-row one">
                      <input aria-label={`Point ${i + 1}`} value={t} onChange={(e) => change({ items: spec.items.map((x, j) => (j === i ? e.target.value : x)) })} />
                      <button type="button" className="s-icon-btn" onClick={() => change({ items: spec.items.filter((_, j) => j !== i) })} title="Remove point">
                        <Icon name="close" size={16} />
                        <span className="visually-hidden">Remove point {i + 1}</span>
                      </button>
                    </div>
                  ))}
                  {spec.items.length < MAX_ROWS ? (
                    <button type="button" className="s-btn ghost im-add" onClick={() => change({ items: [...spec.items, ""] })}>
                      <Icon name="plus" size={16} /> Add point
                    </button>
                  ) : null}
                </div>
              ) : (
                rowsEditor
              )}
            </>
          ) : (
            <>
              <label className="s-field">
                <span>Source line</span>
                <input value={spec.source} onChange={(e) => change({ source: e.target.value })} />
                <small>Say where the figures come from, so readers can check them.</small>
              </label>
              <label className="s-field">
                <span>Credit</span>
                <input value={spec.credit} onChange={(e) => change({ credit: e.target.value })} placeholder="Your firm or brand" />
              </label>
            </>
          )}
        </div>

        {aiEnabled && updateId ? (
          <button type="button" className="s-btn block im-ai" onClick={() => void fillWithAi()} disabled={filling}>
            <Icon name="sparkle" size={16} /> {filling ? "Reading the source…" : "Fill from the source with AI"}
          </button>
        ) : null}
      </aside>

      <footer className="im-bottom">
        <button type="button" className="s-btn" onClick={undo} disabled={!history.length}>
          <Icon name="undo" size={16} /> Undo
        </button>
        <button type="button" className="s-btn" aria-pressed={preview} onClick={() => setPreview((p) => !p)}>
          <Icon name={preview ? "eye-off" : "eye"} size={16} /> {preview ? "Edit" : "Preview"}
        </button>
        <span className="im-spacer" />
        <PlanButton kind="infographic" itemId={id} ensureItem={ensureSaved} className="im-plan" buttonClass="s-btn" />
        <PostDirectButton
          kind="image"
          makeFile={async () => {
            const blob = await render();
            if (!blob) throw new Error("Couldn't make the image.");
            return toJpeg(blob);
          }}
          ensureItem={async () => {
            const saved = await ensureSaved();
            return saved ? { infographicId: saved } : null;
          }}
          caption={[spec.stat.label || spec.title, spec.source].filter(Boolean).join("\n\n")}
          title={spec.title || spec.stat.label || ""}
          planId={postPlan}
        />
        <button type="button" className="s-btn" onClick={() => void share()} disabled={busy}>
          <Icon name="share" size={16} /> Share
        </button>
        <button type="button" className="s-btn primary" onClick={() => void download()} disabled={busy}>
          <Icon name="download" size={16} /> Download PNG
        </button>
      </footer>

      {/* Full-size copy for export, kept off screen. */}
      <div className="im-export" aria-hidden>
        <div ref={exportRef}>
          <InfoCanvas spec={spec} clean />
        </div>
      </div>
    </div>
  );
}
