"use client";

import { toPng } from "html-to-image";
import Link from "next/link";
import {
  type ChangeEvent,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  applyAiDraft,
  buildCaption,
  contrastRatio,
  createDraft,
  DISCLAIMER,
  extractStat,
  formatSourceDate,
  FORMATS,
  isDraggable,
  PALETTES,
  TEMPLATES,
} from "@/lib/studio/draft";
import { clearDesign, loadBrand, loadDesign, saveBrand, saveDesign } from "@/lib/studio/storage";
import type {
  AiDraft,
  AiDraftErrorCode,
  Brand,
  Design,
  ElementId,
  FontId,
  FormatId,
  Palette,
  TemplateId,
} from "@/lib/studio/types";
import type { UpdateItem } from "@/lib/types";
import { Canvas, type CanvasInteraction } from "./Canvas";

type QueueTab = "official" | "news" | "enforcement";

const TABS: { id: QueueTab; label: string }[] = [
  { id: "official", label: "Official" },
  { id: "news", label: "News" },
  { id: "enforcement", label: "Enforcement" },
];

const QUEUE_LIMIT = 30;
const THUMB_WIDTH = 92;
const DRAG_THRESHOLD = 4;
const MAX_LOGO_BYTES = 500_000;

const ELEMENT_LABELS: Record<ElementId, string> = {
  badge: "Label",
  stat: "Big figure",
  headline: "Headline",
  body: "Details",
  handle: "Your handle",
  source: "Source",
  disclaimer: "Disclaimer",
};

function tabOf(item: UpdateItem): QueueTab {
  if (item.sourceTier === "news") return "news";
  return item.tags.includes("enforcement") ? "enforcement" : "official";
}

function ScaledCanvas({
  design,
  item,
  brand,
  width,
  stageRef,
  interaction,
}: {
  design: Design;
  item: UpdateItem;
  brand: Brand;
  width: number;
  stageRef?: React.Ref<HTMLDivElement>;
  interaction?: CanvasInteraction;
}) {
  const format = FORMATS[design.format];
  const scale = width / format.width;
  return (
    <div className="canvas-frame" style={{ width, height: format.height * scale }}>
      <div className="canvas-scale" style={{ transform: `scale(${scale})` }}>
        <Canvas design={design} item={item} brand={brand} stageRef={stageRef} interaction={interaction} />
      </div>
    </div>
  );
}

export default function Studio({
  items,
  initialItemId,
}: {
  items: UpdateItem[];
  initialItemId?: string;
}) {
  const [brand, setBrand] = useState<Brand>(loadBrand);
  const initialItem = useMemo(
    () => items.find((i) => i.id === initialItemId) ?? items.find((i) => tabOf(i) === "official") ?? items[0],
    [items, initialItemId],
  );
  const [tab, setTab] = useState<QueueTab>(initialItem ? tabOf(initialItem) : "official");
  const [itemId, setItemId] = useState(initialItem?.id);
  const [design, setDesign] = useState<Design | null>(() =>
    initialItem ? (loadDesign(initialItem.id) ?? createDraft(initialItem, brand)) : null,
  );
  const [selected, setSelected] = useState<ElementId | null>(null);
  const [editing, setEditing] = useState<ElementId | null>(null);
  const [checked, setChecked] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [exporting, setExporting] = useState(false);
  const [overflowing, setOverflowing] = useState(false);
  const [stageWidth, setStageWidth] = useState(560);
  const [drafting, setDrafting] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);
  const [needsPaste, setNeedsPaste] = useState(false);
  const [pastedText, setPastedText] = useState("");
  const [thinDraft, setThinDraft] = useState<AiDraft | null>(null);
  const [beforeAi, setBeforeAi] = useState<Design | null>(null);

  const item = items.find((i) => i.id === itemId);
  const currentItemRef = useRef(itemId);
  const stageRef = useRef<HTMLDivElement>(null);
  const workspaceRef = useRef<HTMLDivElement>(null);
  const dragRef = useRef<{
    id: ElementId;
    pointerX: number;
    pointerY: number;
    startX: number;
    startY: number;
    moved: boolean;
    wasSelected: boolean;
  } | null>(null);

  const queue = useMemo(
    () => items.filter((i) => tabOf(i) === tab).slice(0, QUEUE_LIMIT),
    [items, tab],
  );

  // Fit the canvas to the space available, whatever the screen size.
  useEffect(() => {
    const node = workspaceRef.current;
    if (!node) return;
    const observer = new ResizeObserver(([entry]) => setStageWidth(entry.contentRect.width));
    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  const format = design ? FORMATS[design.format] : FORMATS.square;
  const viewWidth = Math.max(240, Math.min(stageWidth, 640, (620 * format.width) / format.height + 120));
  const viewScale = viewWidth / format.width;

  useEffect(() => {
    if (design) saveDesign(design);
  }, [design]);

  // Warn when text no longer fits between the header and the source line.
  useEffect(() => {
    const frame = requestAnimationFrame(() => {
      const main = stageRef.current?.querySelector<HTMLElement>(".canvas-main");
      setOverflowing(main?.dataset.overflow === "true");
    });
    return () => cancelAnimationFrame(frame);
  }, [design, brand]);

  function update(patch: Partial<Design>) {
    setChecked(false);
    setDesign((d) => (d ? { ...d, ...patch } : d));
  }

  function clearAiState() {
    setDrafting(false);
    setAiError(null);
    setNeedsPaste(false);
    setPastedText("");
    setThinDraft(null);
    setBeforeAi(null);
  }

  async function draftWithAi(text?: string) {
    if (!item || !design) return;
    const requestedId = item.id;
    setDrafting(true);
    setAiError(null);
    setThinDraft(null);
    try {
      const res = await fetch("/api/studio/draft", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ itemId: requestedId, pastedText: text }),
      });
      const data = (await res.json().catch(() => null)) as
        | { ok: true; draft: AiDraft }
        | { ok: false; code: AiDraftErrorCode; error: string }
        | null;
      if (currentItemRef.current !== requestedId) return; // They moved on to another item.
      if (!data) throw new Error(`The AI draft failed (HTTP ${res.status}).`);
      if (!data.ok) {
        if (data.code === "needs_text") setNeedsPaste(true);
        else setAiError(data.error);
        return;
      }
      if (!data.draft.sufficient) {
        setThinDraft(data.draft);
        setNeedsPaste(true);
        return;
      }
      setBeforeAi(design);
      setNeedsPaste(false);
      setChecked(false);
      setDesign((d) => (d && d.itemId === requestedId ? applyAiDraft(d, data.draft) : d));
    } catch (error) {
      if (currentItemRef.current === requestedId) {
        setAiError(error instanceof Error ? error.message : "The AI draft failed.");
      }
    } finally {
      if (currentItemRef.current === requestedId) setDrafting(false);
    }
  }

  function undoAiDraft() {
    if (!beforeAi) return;
    setDesign(beforeAi);
    setBeforeAi(null);
    setChecked(false);
  }

  function openItem(next: UpdateItem) {
    currentItemRef.current = next.id;
    clearAiState();
    setItemId(next.id);
    setDesign(loadDesign(next.id) ?? createDraft(next, brand));
    setSelected(null);
    setEditing(null);
    setChecked(false);
    setNotice(null);
  }

  function setText(id: ElementId, text: string) {
    if (id === "handle") {
      const nextBrand = { ...brand, handle: text.trim() };
      setBrand(nextBrand);
      saveBrand(nextBrand);
    } else if (id === "disclaimer") {
      // The disclaimer can be reworded, but not removed.
      update({ disclaimer: text.trim() || DISCLAIMER });
    } else if (id !== "source") {
      update({ [id]: text.trim() });
    }
  }

  function moveBy(id: ElementId, dx: number, dy: number) {
    if (!design || !isDraggable(id)) return;
    const current = design.offsets[id] ?? { x: 0, y: 0 };
    update({ offsets: { ...design.offsets, [id]: { x: current.x + dx, y: current.y + dy } } });
  }

  const interaction: CanvasInteraction = {
    selected,
    editing,
    onCommitText: (id, text) => {
      setText(id, text);
      setEditing(null);
    },
    onPointerDown: (id, event: ReactPointerEvent<HTMLElement>) => {
      if (editing === id || !design) return;
      event.stopPropagation();
      if (editing) (document.activeElement as HTMLElement | null)?.blur();
      const offset = design.offsets[id] ?? { x: 0, y: 0 };
      dragRef.current = {
        id,
        pointerX: event.clientX,
        pointerY: event.clientY,
        startX: offset.x,
        startY: offset.y,
        moved: false,
        wasSelected: selected === id,
      };
      setSelected(id);
      event.currentTarget.setPointerCapture(event.pointerId);
    },
  };

  function onStagePointerMove(event: ReactPointerEvent<HTMLDivElement>) {
    const drag = dragRef.current;
    if (!drag || !design || !isDraggable(drag.id)) return;
    const dx = (event.clientX - drag.pointerX) / viewScale;
    const dy = (event.clientY - drag.pointerY) / viewScale;
    if (!drag.moved && Math.hypot(dx, dy) < DRAG_THRESHOLD / viewScale) return;
    drag.moved = true;
    update({
      offsets: {
        ...design.offsets,
        [drag.id]: {
          // Keep the element on the graphic.
          x: Math.max(-format.width / 2, Math.min(format.width / 2, Math.round(drag.startX + dx))),
          y: Math.max(-format.height / 2, Math.min(format.height / 2, Math.round(drag.startY + dy))),
        },
      },
    });
  }

  function onStagePointerUp() {
    const drag = dragRef.current;
    dragRef.current = null;
    // A second click on a selected element edits its text.
    if (drag && !drag.moved && drag.wasSelected && drag.id !== "source") {
      setEditing(drag.id);
      requestAnimationFrame(() => {
        const node = stageRef.current?.querySelector<HTMLElement>(`[data-element="${drag.id}"]`);
        if (!node) return;
        node.focus();
        window.getSelection()?.selectAllChildren(node);
      });
    }
  }

  function onStageKeyDown(event: ReactKeyboardEvent<HTMLDivElement>) {
    if (editing) {
      if (event.key === "Escape") (document.activeElement as HTMLElement | null)?.blur();
      return;
    }
    if (!selected) return;
    const step = event.shiftKey ? 20 : 4;
    const moves: Record<string, [number, number]> = {
      ArrowLeft: [-step, 0],
      ArrowRight: [step, 0],
      ArrowUp: [0, -step],
      ArrowDown: [0, step],
    };
    const move = moves[event.key];
    if (!move) return;
    event.preventDefault();
    moveBy(selected, move[0], move[1]);
  }

  function changeTemplate(template: TemplateId) {
    if (!design || !item) return;
    const wasDefaultBadge = design.badge === TEMPLATES[design.template].badge;
    update({
      template,
      badge: wasDefaultBadge ? TEMPLATES[template].badge : design.badge,
      stat: design.stat || extractStat(template, item),
    });
  }

  function changePalette(palette: Palette) {
    update({ palette });
  }

  function saveAsBrand() {
    if (!design) return;
    const next = { ...brand, palette: design.palette, font: design.font };
    setBrand(next);
    setNotice(saveBrand(next) ? "Saved as your brand. New drafts will use it." : "Couldn't save in this browser.");
  }

  function updateBrand(patch: Partial<Brand>) {
    const next = { ...brand, ...patch };
    setBrand(next);
    if (!saveBrand(next)) setNotice("Couldn't save your brand in this browser.");
  }

  function onLogo(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (!file) return;
    if (file.size > MAX_LOGO_BYTES) {
      setNotice("That logo is over 500 KB. Please use a smaller file.");
      return;
    }
    const reader = new FileReader();
    reader.onload = () => updateBrand({ logo: String(reader.result) });
    reader.readAsDataURL(file);
  }

  function resetDraft() {
    if (!item) return;
    clearDesign(item.id);
    setDesign(createDraft(item, brand));
    setSelected(null);
    setChecked(false);
    clearAiState();
  }

  async function exportPng() {
    const node = stageRef.current;
    if (!node || !design || !item) return;
    setExporting(true);
    setSelected(null);
    setEditing(null);
    setNotice(null);
    try {
      await new Promise((resolve) => requestAnimationFrame(resolve));
      const dataUrl = await toPng(node, {
        width: format.width,
        height: format.height,
        pixelRatio: 1,
        cacheBust: true,
        filter: (el) => !(el instanceof HTMLElement && el.dataset.exportIgnore === "true"),
      });
      const link = document.createElement("a");
      link.download = `usvisa-${design.template}-${design.format}-${item.id}.png`;
      link.href = dataUrl;
      link.click();
      setNotice("PNG downloaded.");
    } catch {
      setNotice("Export failed. Please try again.");
    } finally {
      setExporting(false);
    }
  }

  async function copyCaption() {
    if (!design || !item) return;
    try {
      await navigator.clipboard.writeText(buildCaption(design, item));
      setNotice("Caption copied.");
    } catch {
      setNotice("Couldn't copy. Your browser blocked clipboard access.");
    }
  }

  const textFields: { id: "badge" | "stat" | "headline" | "body" | "disclaimer"; rows: number }[] = [
    { id: "headline", rows: 3 },
    { id: "body", rows: 4 },
    { id: "stat", rows: 1 },
    { id: "badge", rows: 1 },
    { id: "disclaimer", rows: 2 },
  ];

  return (
    <main className="studio">
      <header className="studio-bar">
        <div className="studio-title">
          <Link href="/" className="studio-back">
            ← USVisa Desk
          </Link>
          <h1>Studio</h1>
        </div>
        <p>Pick an update, adjust the draft, check it against the source, and download.</p>
      </header>

      <div className="studio-grid">
        <aside className="studio-queue" aria-label="Draft queue">
          <div className="queue-tabs" role="group" aria-label="Filter drafts">
            {TABS.map((t) => (
              <button
                key={t.id}
                type="button"
                aria-pressed={tab === t.id}
                className={tab === t.id ? "active" : undefined}
                onClick={() => setTab(t.id)}
              >
                {t.label}
              </button>
            ))}
          </div>
          {queue.length === 0 ? <p className="queue-empty">No updates here yet.</p> : null}
          <ul>
            {queue.map((q) => (
              <li key={q.id}>
                <button
                  type="button"
                  className={`queue-card${q.id === itemId ? " active" : ""}`}
                  aria-current={q.id === itemId}
                  onClick={() => openItem(q)}
                >
                  <span className="queue-thumb" aria-hidden>
                    <ScaledCanvas
                      design={{ ...createDraft(q, brand), format: "square" }}
                      item={q}
                      brand={brand}
                      width={THUMB_WIDTH}
                    />
                  </span>
                  <span className="queue-text">
                    <strong>{q.title}</strong>
                    <small>
                      {q.sourceName.split(" · ")[0]} · {formatSourceDate(q.publishedAt)}
                    </small>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </aside>

        <section className="studio-stage" aria-label="Design canvas">
          {design && item ? (
            <>
              <div className="stage-tools" role="group" aria-label="Format">
                {(Object.keys(FORMATS) as FormatId[]).map((f) => (
                  <button
                    key={f}
                    type="button"
                    aria-pressed={design.format === f}
                    className={design.format === f ? "active" : undefined}
                    onClick={() => update({ format: f })}
                  >
                    {FORMATS[f].label}
                  </button>
                ))}
              </div>
              <div ref={workspaceRef} className="stage-space">
                <div
                  className="stage-pointer"
                  tabIndex={0}
                  onPointerMove={onStagePointerMove}
                  onPointerUp={onStagePointerUp}
                  onPointerDown={() => {
                    if (!dragRef.current) setSelected(null);
                  }}
                  onKeyDown={onStageKeyDown}
                >
                  <ScaledCanvas
                    design={design}
                    item={item}
                    brand={brand}
                    width={viewWidth}
                    stageRef={stageRef}
                    interaction={interaction}
                  />
                </div>
              </div>
              <p className="stage-hint">
                Drag to move. Click a selected element to edit its text. Arrow keys nudge it.
              </p>
              {contrastRatio(design.palette.background, design.palette.ink) < 4.5 ? (
                <p className="stage-warning" role="alert">
                  The text color is hard to read on this background. Try a stronger contrast.
                </p>
              ) : null}
              {overflowing ? (
                <p className="stage-warning" role="alert">
                  The text doesn&apos;t fit. Shorten it or reduce its size before downloading.
                </p>
              ) : null}
            </>
          ) : (
            <p className="queue-empty">Refresh the feeds to get your first drafts.</p>
          )}
        </section>

        {design && item ? (
          <aside className="studio-panel" aria-label="Design settings">
            <section>
              <h2>Check the source</h2>
              <a className="source-link" href={item.url} target="_blank" rel="noopener noreferrer">
                {item.title} ↗
              </a>
              <p className="panel-note">
                {item.sourceName} · {formatSourceDate(item.publishedAt)}
              </p>
            </section>

            <section aria-live="polite">
              <h2>AI draft</h2>
              <p className="panel-note">
                Reads the source and writes a neutral summary for you to check.
              </p>
              <div className="button-row">
                <button
                  type="button"
                  className="ai-button"
                  disabled={drafting}
                  onClick={() => draftWithAi()}
                >
                  {drafting ? "Drafting…" : design.ai ? "Redo AI draft" : "Draft with AI"}
                </button>
                {beforeAi ? (
                  <button type="button" className="ghost" onClick={undoAiDraft}>
                    Undo AI draft
                  </button>
                ) : null}
              </div>

              {aiError ? (
                <p className="ai-flag" role="alert">
                  {aiError}
                </p>
              ) : null}

              {thinDraft ? (
                <p className="ai-flag">
                  The source doesn&apos;t say enough to draft from, so nothing was changed.
                  {thinDraft.missingInfo ? ` Missing: ${thinDraft.missingInfo}` : ""}
                </p>
              ) : null}

              {needsPaste ? (
                <div className="ai-paste">
                  <label className="field">
                    <span>
                      {thinDraft
                        ? "Paste more of the source"
                        : "We can't read this article automatically. Open it and paste the text here."}
                    </span>
                    <textarea
                      rows={6}
                      value={pastedText}
                      onChange={(e) => setPastedText(e.target.value)}
                    />
                  </label>
                  <div className="button-row">
                    <button
                      type="button"
                      className="ai-button"
                      disabled={drafting || !pastedText.trim()}
                      onClick={() => draftWithAi(pastedText)}
                    >
                      Draft from pasted text
                    </button>
                  </div>
                </div>
              ) : null}

              {design.ai ? (
                <div className="ai-checks">
                  {design.ai.unverifiedFigures.length ? (
                    <p className="ai-flag" role="alert">
                      <strong>Not found in the source:</strong> {design.ai.unverifiedFigures.join(", ")}.
                      Confirm or remove these before posting.
                    </p>
                  ) : (
                    <p className="ai-ok">Every figure and date was found in the source text.</p>
                  )}
                  {design.ai.sourceQuote ? (
                    <blockquote className={design.ai.quoteVerified ? undefined : "ai-quote-bad"}>
                      {design.ai.quoteVerified ? "From the source: " : "Couldn't find this quote in the source: "}
                      &ldquo;{design.ai.sourceQuote}&rdquo;
                    </blockquote>
                  ) : null}
                  {design.ai.truncated ? (
                    <p className="ai-flag">
                      This document is very long, so the draft only covers its first part.
                    </p>
                  ) : null}
                  {design.ai.missingInfo ? (
                    <p className="panel-note">
                      <strong>Not stated in the source:</strong> {design.ai.missingInfo}
                    </p>
                  ) : null}
                </div>
              ) : null}
            </section>

            <section>
              <h2>Template</h2>
              <div className="chip-row">
                {(Object.keys(TEMPLATES) as TemplateId[]).map((t) => (
                  <button
                    key={t}
                    type="button"
                    aria-pressed={design.template === t}
                    className={design.template === t ? "active" : undefined}
                    onClick={() => changeTemplate(t)}
                  >
                    {TEMPLATES[t].label}
                  </button>
                ))}
              </div>
            </section>

            <section>
              <h2>Text</h2>
              {textFields.map(({ id, rows }) => (
                <label key={id} className="field">
                  <span>{ELEMENT_LABELS[id]}</span>
                  <textarea
                    rows={rows}
                    value={design[id]}
                    placeholder={id === "stat" ? TEMPLATES[design.template].statHint : undefined}
                    onChange={(e) => update({ [id]: e.target.value })}
                    onBlur={id === "disclaimer" ? (e) => setText(id, e.target.value) : undefined}
                  />
                </label>
              ))}
              {design.caption !== undefined ? (
                <label className="field">
                  <span>Caption</span>
                  <textarea
                    rows={4}
                    value={design.caption}
                    onChange={(e) => update({ caption: e.target.value })}
                  />
                </label>
              ) : null}
              {selected && selected !== "source" ? (
                <label className="field">
                  <span>{ELEMENT_LABELS[selected]} size</span>
                  <input
                    type="range"
                    min={0.6}
                    max={1.6}
                    step={0.05}
                    value={design.scale[selected] ?? 1}
                    onChange={(e) =>
                      update({ scale: { ...design.scale, [selected]: Number(e.target.value) } })
                    }
                  />
                </label>
              ) : null}
            </section>

            <section>
              <h2>Color</h2>
              <div className="chip-row">
                {PALETTES.map((p) => (
                  <button
                    key={p.label}
                    type="button"
                    className="palette-chip"
                    aria-label={`${p.label} palette`}
                    title={p.label}
                    onClick={() => changePalette(p.palette)}
                    style={{ background: p.palette.background, color: p.palette.accent }}
                  >
                    Aa
                  </button>
                ))}
              </div>
              <div className="color-row">
                {(["background", "ink", "accent"] as const).map((key) => (
                  <label key={key} className="color-field">
                    <input
                      type="color"
                      value={design.palette[key]}
                      onChange={(e) => changePalette({ ...design.palette, [key]: e.target.value })}
                    />
                    <span>{key === "ink" ? "Text" : key === "accent" ? "Accent" : "Background"}</span>
                  </label>
                ))}
              </div>
              <label className="field">
                <span>Font</span>
                <select
                  value={design.font}
                  onChange={(e) => update({ font: e.target.value as FontId })}
                >
                  <option value="editorial">Editorial serif</option>
                  <option value="modern">Modern sans</option>
                  <option value="classic">Classic</option>
                </select>
              </label>
            </section>

            <section>
              <h2>Your brand</h2>
              <label className="field">
                <span>Handle or firm name</span>
                <input
                  type="text"
                  value={brand.handle}
                  placeholder="@yourfirm"
                  onChange={(e) => updateBrand({ handle: e.target.value })}
                />
              </label>
              <label className="field">
                <span>Logo (PNG or SVG, up to 500 KB)</span>
                <input type="file" accept="image/png,image/svg+xml,image/jpeg" onChange={onLogo} />
              </label>
              <div className="button-row">
                {brand.logo ? (
                  <button type="button" className="ghost" onClick={() => updateBrand({ logo: null })}>
                    Remove logo
                  </button>
                ) : null}
                <button type="button" className="ghost" onClick={saveAsBrand}>
                  Use these colors for new drafts
                </button>
              </div>
            </section>

            <section className="panel-export">
              <h2>Download</h2>
              <label className="approve">
                <input
                  type="checkbox"
                  checked={checked}
                  onChange={(e) => setChecked(e.target.checked)}
                />
                <span>I checked this graphic against the source.</span>
              </label>
              <button
                type="button"
                className="primary"
                disabled={!checked || exporting || overflowing}
                onClick={exportPng}
              >
                {exporting ? "Preparing…" : `Download ${format.width}×${format.height} PNG`}
              </button>
              <div className="button-row">
                <button type="button" className="ghost" onClick={copyCaption}>
                  Copy caption
                </button>
                <button type="button" className="ghost" onClick={resetDraft}>
                  Reset draft
                </button>
              </div>
              <p className="panel-status" role="status">
                {notice}
              </p>
            </section>
          </aside>
        ) : null}
      </div>
    </main>
  );
}
