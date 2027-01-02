"use client";

import { toBlob, toPng } from "html-to-image";
import Link from "next/link";
import {
  type ChangeEvent,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { contentFingerprint, MAX_IMAGES } from "@/lib/studio/design";
import {
  applyAiDraft,
  buildCaption,
  contrastRatio,
  createDraft,
  createOriginalDraft,
  extractStat,
  formatSourceDate,
  FORMATS,
  isDraggable,
  PALETTES,
  referenceLine,
  sourceLine,
} from "@/lib/studio/draft";
import { DEFAULT_MOTION, MOTION_STYLES, planScenes, REEL_FPS, REEL_LENGTHS, type Motion } from "@/lib/studio/reel";
import { defaultNarration, MAX_NARRATION_CHARS, MUSIC_MOODS, NARRATION_PARTS, narrationChars, VOICES, type Narration } from "@/lib/studio/narration";
import { ReelPlayer } from "./ReelPlayer";
import { encodeReel, loadReelAssets, reelLength, type ReelAssets } from "./reel-draw";
import { ReelLookPicker } from "./ReelLookPicker";
import { fetchVoice, mixReelAudio, renderMusic, timeVoice, VoiceRequestError, type ReelTiming } from "./reel-audio";
import { templatesFor, type IndustrySettings } from "@/lib/industry";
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
import { ImagePrepDialog, type PrepSource } from "./ImagePrepDialog";
import { ACCEPTED_TYPES } from "@/lib/studio/image-client";
import type { DesignImage } from "@/lib/studio/types";
import { celebrateResponse } from "@/components/shell/celebrate";
import { PlanButton } from "@/components/schedule/PlanButton";
import { PostDirect } from "@/components/social/PostDirect";
import { toJpeg } from "@/components/social/upload";
import { Icon } from "@/components/shell/icons";

type PanelTab = "write" | "design" | "images" | "share";
const PANEL_TABS: { id: PanelTab; label: string; icon: "post" | "sparkle" | "image" | "share" }[] = [
  { id: "write", label: "Write", icon: "post" },
  { id: "design", label: "Design", icon: "sparkle" },
  { id: "images", label: "Images", icon: "image" },
  { id: "share", label: "Share", icon: "share" },
];

const subscribeResize = (cb: () => void) => {
  window.addEventListener("resize", cb);
  return () => window.removeEventListener("resize", cb);
};

type QueueTab = "official" | "news" | "enforcement";
type SaveState = "idle" | "unsaved" | "saving" | "saved" | "error";

export interface StudioDraft {
  id: string;
  design: Design;
  verifiedHash: string | null;
}

export type StudioStart =
  | { kind: "update"; item: UpdateItem; draft: StudioDraft | null }
  | { kind: "draft"; item: UpdateItem | null; draft: StudioDraft }
  | { kind: "original" }
  | { kind: "empty" };

interface StudioProps {
  items: UpdateItem[];
  /** update id -> latest draft id, so opening an update resumes its draft. */
  draftsByUpdate: Record<string, string>;
  initialBrand: Brand;
  start: StudioStart;
  aiEnabled: boolean;
  /** Azure Speech is set up, so reels can have a voiceover. */
  voiceEnabled?: boolean;
  workspaceName: string;
  /** The workspace's industry: disclaimer, template names, and whether checks are required. */
  industry: IndustrySettings;
  /** Opened from a reminder: the plan to finish when this draft is shared. */
  postPlan?: string | null;
}

const TABS: { id: QueueTab; label: string }[] = [
  { id: "official", label: "Official" },
  { id: "news", label: "News" },
  { id: "enforcement", label: "Enforcement" },
];

const QUEUE_LIMIT = 30;
const THUMB_WIDTH = 92;
const DRAG_THRESHOLD = 4;
const MAX_LOGO_BYTES = 500_000;
const SAVE_DELAY_MS = 700;

const ELEMENT_LABELS: Record<ElementId, string> = {
  badge: "Label",
  stat: "Big figure",
  headline: "Headline",
  body: "Details",
  handle: "Your handle",
  source: "Source",
  disclaimer: "Disclaimer",
};

const SOURCE_KIND_LABEL = {
  retrieved: "Retrieved from the linked publication",
  pasted: "Text you pasted",
  notes: "Your notes",
} as const;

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
  item: UpdateItem | null;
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

async function readJson<T>(res: Response): Promise<T | null> {
  return (await res.json().catch(() => null)) as T | null;
}

export default function Studio({ items, draftsByUpdate, initialBrand, start, aiEnabled, voiceEnabled = false, workspaceName, industry, postPlan = null }: StudioProps) {
  const templates = useMemo(() => templatesFor(industry), [industry]);
  const [brand, setBrand] = useState<Brand>(initialBrand);
  const [item, setItem] = useState<UpdateItem | null>(start.kind === "update" || start.kind === "draft" ? start.item : null);
  const [design, setDesign] = useState<Design | null>(() => {
    if (start.kind === "draft") return start.draft.design;
    if (start.kind === "update") return start.draft?.design ?? createDraft(start.item, initialBrand, industry);
    if (start.kind === "original") return createOriginalDraft(initialBrand, industry);
    return null;
  });
  const [draftId, setDraftId] = useState<string | null>(
    start.kind === "draft" ? start.draft.id : start.kind === "update" ? (start.draft?.id ?? null) : null,
  );
  const [verifiedHash, setVerifiedHash] = useState<string | null>(
    start.kind === "draft" ? start.draft.verifiedHash : start.kind === "update" ? (start.draft?.verifiedHash ?? null) : null,
  );
  const [knownDrafts, setKnownDrafts] = useState(draftsByUpdate);
  const [tab, setTab] = useState<QueueTab>(item ? tabOf(item) : "official");
  const [saveState, setSaveState] = useState<SaveState>(draftId ? "saved" : "idle");
  const [selected, setSelected] = useState<ElementId | null>(null);
  const [editing, setEditing] = useState<ElementId | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [exporting, setExporting] = useState(false);
  const [verifying, setVerifying] = useState(false);
  // Shows the box as clicked while the server records it, instead of lagging behind the click.
  const [pendingCheck, setPendingCheck] = useState(false);
  const [overflowing, setOverflowing] = useState(false);
  const [stageWidth, setStageWidth] = useState(560);
  const [drafting, setDrafting] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);
  const [needsPaste, setNeedsPaste] = useState(false);
  const [pastedText, setPastedText] = useState("");
  const [thinDraft, setThinDraft] = useState<AiDraft | null>(null);
  const [beforeAi, setBeforeAi] = useState<Design | null>(null);
  const [selectedImage, setSelectedImage] = useState<string | null>(null);
  // The tools panel shows one group at a time, so editing never means scrolling far from the canvas.
  // A reminder opens the draft straight on its share step.
  const [panelTab, setPanelTab] = useState<PanelTab>(postPlan && start.kind === "draft" ? "share" : "write");
  const [activePlan, setActivePlan] = useState(start.kind === "draft" ? postPlan : null);
  const [queueOpen, setQueueOpen] = useState(false);
  const [reelProgress, setReelProgress] = useState<number | null>(null);
  const [lastReel, setLastReel] = useState<{ blob: Blob; name: string; design: Design } | null>(null);
  // Sound for the reel: the voiceover (made on request, since it costs money) and the music.
  const [timing, setTiming] = useState<(ReelTiming & { key: string }) | null>(null);
  const [voiceBusy, setVoiceBusy] = useState(false);
  const [voiceError, setVoiceError] = useState<string | null>(null);
  const voiceClipsRef = useRef<{ key: string; clips: Awaited<ReturnType<typeof fetchVoice>> } | null>(null);
  const reelAssets = useRef<ReelAssets | null>(null);
  const [lookAssets, setLookAssets] = useState<ReelAssets | null>(null);
  const viewportHeight = useSyncExternalStore(subscribeResize, () => window.innerHeight, () => 900);
  const narrow = useSyncExternalStore(subscribeResize, () => window.innerWidth < 760, () => false);
  const [prep, setPrep] = useState<{ source: PrepSource; purpose: "background" | "layer"; replace?: string } | null>(null);
  const imageDrag = useRef<{
    id: string;
    mode: "move" | "resize";
    pointerX: number;
    pointerY: number;
    start: DesignImage;
  } | null>(null);

  // Refs used by the save queue, which runs outside React's render cycle.
  const designRef = useRef(design);
  const draftIdRef = useRef(draftId);
  const subjectRef = useRef(item?.id ?? (design?.origin === "original" ? "original" : ""));
  const subjectCount = useRef(0);
  const saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const saving = useRef<Promise<boolean> | null>(null);
  const resave = useRef(false);
  const dirty = useRef(false);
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

  useEffect(() => {
    designRef.current = design;
  }, [design]);
  useEffect(() => {
    draftIdRef.current = draftId;
  }, [draftId]);

  const queue = useMemo(() => items.filter((i) => tabOf(i) === tab).slice(0, QUEUE_LIMIT), [items, tab]);
  // Industries without enforcement news don't need an empty Enforcement tab.
  const tabs = useMemo(
    () => TABS.filter((t) => t.id !== "enforcement" || tab === "enforcement" || items.some((i) => tabOf(i) === "enforcement")),
    [items, tab],
  );

  // Fit the canvas to the space available, whatever the screen size.
  const hasDesign = design !== null;
  useEffect(() => {
    const node = workspaceRef.current;
    if (!node) return;
    const observer = new ResizeObserver(([entry]) => setStageWidth(entry.contentRect.width));
    observer.observe(node);
    return () => observer.disconnect();
  }, [hasDesign]);

  // When an element is picked on the canvas, bring its field into view in the panel.
  useEffect(() => {
    if (!selected || panelTab !== "write") return;
    const field = document.getElementById(`studio-field-${selected}`);
    if (!field) return;
    // Scroll only the panel, never the page, so the canvas stays put.
    const panel = field.closest<HTMLElement>(".panel-body");
    if (panel && panel.scrollHeight > panel.clientHeight) {
      const top = field.getBoundingClientRect().top - panel.getBoundingClientRect().top + panel.scrollTop - 12;
      panel.scrollTo({ top, behavior: "smooth" });
    }
    field.classList.remove("flash");
    void field.offsetWidth;
    field.classList.add("flash");
  }, [selected, panelTab]);

  const format = design ? FORMATS[design.format] : FORMATS.square;
  // Keep the whole post in view: on phones it shares the screen with the tools below it.
  // Reels are tall, so on phones they get a little more of the screen.
  const reelOn = Boolean(design?.motion?.enabled);
  const maxHeight = narrow ? Math.max(220, viewportHeight * (reelOn ? 0.5 : 0.4)) : Math.max(320, viewportHeight - (reelOn ? 290 : 230));
  const viewWidth = Math.max(200, Math.min(stageWidth - (narrow ? 0 : 48), 720, (maxHeight * format.width) / format.height));
  const viewScale = viewWidth / format.width;

  // Warn when text no longer fits between the header and the source line.
  useEffect(() => {
    const frame = requestAnimationFrame(() => {
      const main = stageRef.current?.querySelector<HTMLElement>(".canvas-main");
      setOverflowing(main?.dataset.overflow === "true");
    });
    return () => cancelAnimationFrame(frame);
  }, [design, brand]);

  const fingerprint = design ? contentFingerprint(design) : "";
  // Unlocked only when the saved confirmation matches what's on screen now.
  const verified = Boolean(verifiedHash) && verifiedHash === fingerprint;
  // Some industries don't require the check; it's still offered and recorded.
  const canExport = verified || !industry.requireVerification;

  // Keeps the lane in the address, so a reload uses the same industry's settings.
  const setUrl = useCallback((query: string) => {
    const lane = new URLSearchParams(window.location.search).get("lane");
    const withLane = lane && !query.includes("lane=") ? `${query}${query ? "&" : "?"}lane=${encodeURIComponent(lane)}` : query;
    window.history.replaceState(null, "", `/studio${withLane}`);
  }, []);

  // Saving --------------------------------------------------------------------

  const saveOnce = useCallback(
    async (subject: string): Promise<boolean> => {
      const current = designRef.current;
      if (!current) return true;
      setSaveState("saving");
      try {
        const id = draftIdRef.current;
        const res = await fetch(id ? `/api/drafts/${id}` : "/api/drafts", {
          method: id ? "PATCH" : "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ design: current }),
        });
        const data = await readJson<{ draft?: { id: string }; error?: string }>(res);
        if (!res.ok || !data?.draft) throw new Error(data?.error ?? `Couldn't save (HTTP ${res.status}).`);
        if (subjectRef.current !== subject) return false; // They opened something else meanwhile.
        if (!id) {
          const newId = data.draft.id;
          draftIdRef.current = newId;
          setDraftId(newId);
          setUrl(`?draft=${newId}`);
          if (current.origin === "update") setKnownDrafts((k) => ({ ...k, [current.itemId]: newId }));
        }
        // An edit made during the save leaves a timer pending even if designRef hasn't caught up.
        dirty.current = designRef.current !== current || saveTimer.current !== null;
        setSaveState(dirty.current ? "unsaved" : "saved");
        return true;
      } catch (error) {
        if (subjectRef.current === subject) {
          setSaveState("error");
          setNotice(error instanceof Error ? error.message : "Couldn't save the draft.");
        }
        return false;
      }
    },
    [setUrl],
  );

  /**
   * Saves the current design. A draft is created on the first save, which happens only once
   * the editor changes something, so opening an update doesn't create a draft by itself.
   * Edits made while a save is in flight are saved right after it.
   */
  const flush = useCallback(async (): Promise<boolean> => {
    if (saveTimer.current) {
      clearTimeout(saveTimer.current);
      saveTimer.current = null;
    }
    if (saving.current) {
      resave.current = true;
      return saving.current;
    }
    const subject = subjectRef.current;
    const run = (async () => {
      do {
        resave.current = false;
        if (!(await saveOnce(subject))) return false;
      } while ((resave.current || dirty.current) && subjectRef.current === subject);
      return true;
    })();
    saving.current = run;
    try {
      return await run;
    } finally {
      saving.current = null;
    }
  }, [saveOnce]);

  const scheduleSave = useCallback(() => {
    dirty.current = true;
    setSaveState("unsaved");
    if (saveTimer.current) clearTimeout(saveTimer.current);
    saveTimer.current = setTimeout(() => void flush(), SAVE_DELAY_MS);
  }, [flush]);

  // Save on the way out, so the last edit isn't lost.
  useEffect(() => {
    const onHide = () => {
      if (saveTimer.current) void flush();
    };
    window.addEventListener("pagehide", onHide);
    return () => window.removeEventListener("pagehide", onHide);
  }, [flush]);

  function update(patch: Partial<Design>) {
    setDesign((d) => (d ? { ...d, ...patch } : d));
    scheduleSave();
  }

  // Opening things ------------------------------------------------------------

  function clearAiState() {
    setDrafting(false);
    setAiError(null);
    setNeedsPaste(false);
    setPastedText("");
    setThinDraft(null);
    setBeforeAi(null);
  }

  async function switchTo(next: { item: UpdateItem | null; design: Design; draftId: string | null; verifiedHash: string | null }) {
    if (dirty.current || saving.current || saveTimer.current) {
      if (!(await flush())) {
        // A save that keeps failing (a deleted draft, say) mustn't trap the editor here.
        const discard = window.confirm("This draft couldn't be saved. Discard the unsaved changes and open the other one?");
        if (!discard) return false;
      }
    }
    if (saveTimer.current) {
      clearTimeout(saveTimer.current);
      saveTimer.current = null;
    }
    // A reminder's plan belongs to the draft it opened.
    setActivePlan(null);
    dirty.current = false;
    subjectCount.current += 1;
    subjectRef.current = next.item?.id ?? `original-${subjectCount.current}`;
    designRef.current = next.design;
    draftIdRef.current = next.draftId;
    clearAiState();
    setItem(next.item);
    setDesign(next.design);
    setDraftId(next.draftId);
    setVerifiedHash(next.verifiedHash);
    setSaveState(next.draftId ? "saved" : "idle");
    setSelected(null);
    setEditing(null);
    setNotice(null);
    return true;
  }

  async function openItem(next: UpdateItem) {
    setQueueOpen(false);
    if (next.id === item?.id) return;
    const existing = knownDrafts[next.id];
    if (existing) {
      const res = await fetch(`/api/drafts/${existing}`);
      const data = await readJson<{ draft?: StudioDraft }>(res);
      if (res.ok && data?.draft) {
        if (!(await switchTo({ item: next, design: data.draft.design, draftId: data.draft.id, verifiedHash: data.draft.verifiedHash }))) return;
        setUrl(`?draft=${data.draft.id}`);
        return;
      }
    }
    if (!(await switchTo({ item: next, design: createDraft(next, brand, industry), draftId: null, verifiedHash: null }))) return;
    setUrl(`?update=${next.id}`);
  }

  async function newOriginal() {
    if (!(await switchTo({ item: null, design: createOriginalDraft(brand, industry), draftId: null, verifiedHash: null }))) return;
    setUrl("?new=1");
  }

  // AI ------------------------------------------------------------------------

  async function draftWithAi(text?: string) {
    if (!design) return;
    const subject = subjectRef.current;
    const isOriginal = design.origin === "original";
    setDrafting(true);
    setAiError(null);
    setThinDraft(null);
    try {
      const res = await fetch("/api/studio/draft", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(
          isOriginal
            ? {
                mode: "original",
                notes: design.notes || undefined,
                pastedText: design.referenceText || undefined,
                referenceUrl: design.references[0]?.url,
              }
            : { mode: "update", itemId: design.itemId, pastedText: text },
        ),
      });
      const data = await readJson<{ ok: true; draft: AiDraft } | { ok: false; code: AiDraftErrorCode; error: string }>(res);
      if (subjectRef.current !== subject) return; // They moved on to another item.
      if (!data) throw new Error(`The AI draft failed (HTTP ${res.status}).`);
      if (!data.ok) {
        if (data.code === "needs_text") setNeedsPaste(true);
        else setAiError(data.error);
        return;
      }
      if (!data.draft.sufficient) {
        setThinDraft(data.draft);
        if (!isOriginal) setNeedsPaste(true);
        return;
      }
      setBeforeAi(design);
      setNeedsPaste(false);
      setDesign((d) => (d ? applyAiDraft(d, data.draft) : d));
      scheduleSave();
    } catch (error) {
      if (subjectRef.current === subject) setAiError(error instanceof Error ? error.message : "The AI draft failed.");
    } finally {
      if (subjectRef.current === subject) setDrafting(false);
    }
  }

  function undoAiDraft() {
    if (!beforeAi) return;
    setDesign(beforeAi);
    setBeforeAi(null);
    scheduleSave();
  }

  // Editing -------------------------------------------------------------------

  function setText(id: ElementId, text: string) {
    if (id === "handle") {
      updateBrand({ handle: text.trim() });
    } else if (id === "disclaimer") {
      // The disclaimer can be reworded, but not removed.
      update({ disclaimer: text.trim() || industry.disclaimer });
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
      setSelectedImage(null);
      if (id !== "source") setPanelTab("write");
      event.currentTarget.setPointerCapture(event.pointerId);
    },
    selectedImage,
    onImagePointerDown: (id, event) => startImageDrag(id, "move", event),
    onImageResizeDown: (id, event) => startImageDrag(id, "resize", event),
  };

  // Images ----------------------------------------------------------------------

  function startImageDrag(id: string, mode: "move" | "resize", event: ReactPointerEvent<HTMLElement>) {
    const image = design?.images.find((i) => i.id === id);
    if (!image) return;
    event.stopPropagation();
    if (editing) (document.activeElement as HTMLElement | null)?.blur();
    setSelected(null);
    setSelectedImage(id);
    setPanelTab("images");
    imageDrag.current = { id, mode, pointerX: event.clientX, pointerY: event.clientY, start: image };
    event.currentTarget.setPointerCapture(event.pointerId);
  }

  function updateImage(id: string, patch: Partial<DesignImage>) {
    setDesign((d) => (d ? { ...d, images: d.images.map((i) => (i.id === id ? { ...i, ...patch } : i)) } : d));
  }

  function removeImage(id: string) {
    setDesign((d) => (d ? { ...d, images: d.images.filter((i) => i.id !== id) } : d));
    setSelectedImage(null);
  }

  function pickImage(event: ChangeEvent<HTMLInputElement>, purpose: "background" | "layer") {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (file) setPrep({ source: { file }, purpose });
  }

  function onImageReady(result: { assetId: string; width: number; height: number }) {
    const job = prep;
    setPrep(null);
    if (!job || !design) return;
    if (job.purpose === "background") {
      update({ background: { assetId: result.assetId, dim: design.background?.dim ?? 0.35, focusY: design.background?.focusY ?? 50 } });
      return;
    }
    const aspect = result.height / result.width;
    if (job.replace) {
      updateImage(job.replace, { assetId: result.assetId, aspect });
      return;
    }
    // New pictures start at 45% of the post's width, centered.
    const width = Math.round(format.width * 0.45);
    const image: DesignImage = {
      id: `img-${Date.now().toString(36)}`,
      assetId: result.assetId,
      x: Math.round((format.width - width) / 2),
      y: Math.round((format.height - width * aspect) / 2),
      width,
      aspect,
      opacity: 1,
      front: true,
    };
    update({ images: [...design.images, image] });
    setSelected(null);
    setSelectedImage(image.id);
    setPanelTab("images");
  }

  function onStagePointerMove(event: ReactPointerEvent<HTMLDivElement>) {
    const img = imageDrag.current;
    if (img) {
      const dx = (event.clientX - img.pointerX) / viewScale;
      const dy = (event.clientY - img.pointerY) / viewScale;
      if (img.mode === "move") {
        updateImage(img.id, {
          // Keep at least a corner of the picture on the post.
          x: Math.round(Math.max(-img.start.width + 60, Math.min(format.width - 60, img.start.x + dx))),
          y: Math.round(Math.max(-img.start.width * img.start.aspect + 60, Math.min(format.height - 60, img.start.y + dy))),
        });
      } else {
        updateImage(img.id, { width: Math.round(Math.max(60, Math.min(format.width * 2, img.start.width + dx))) });
      }
      return;
    }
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
    imageDrag.current = null;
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
    const step = event.shiftKey ? 20 : 4;
    if (selectedImage && design) {
      const image = design.images.find((i) => i.id === selectedImage);
      if (!image) return;
      if (event.key === "Delete" || event.key === "Backspace") {
        event.preventDefault();
        removeImage(image.id);
        return;
      }
      const delta: Record<string, [number, number]> = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] };
      const d = delta[event.key];
      if (!d) return;
      event.preventDefault();
      updateImage(image.id, { x: image.x + d[0], y: image.y + d[1] });
      return;
    }
    if (!selected) return;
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
    if (!design) return;
    const wasDefaultBadge = design.badge === templates[design.template].badge;
    update({
      template,
      badge: wasDefaultBadge ? templates[template].badge : design.badge,
      stat: design.stat || (item ? extractStat(template, item) : ""),
    });
  }

  function changePalette(palette: Palette) {
    update({ palette });
  }

  function setReference(index: number, patch: { url?: string; label?: string }) {
    if (!design) return;
    const refs = [...design.references];
    while (refs.length <= index) refs.push({ url: "", label: "" });
    refs[index] = { ...refs[index], ...patch };
    update({ references: refs.filter((r, i) => r.url || r.label || i === index) });
  }

  // Brand -----------------------------------------------------------------------

  const brandTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  function updateBrand(patch: Partial<Brand>) {
    const next = { ...brand, ...patch };
    setBrand(next);
    if (brandTimer.current) clearTimeout(brandTimer.current);
    brandTimer.current = setTimeout(async () => {
      const res = await fetch("/api/workspace/brand", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ brand: next }),
      });
      if (!res.ok) setNotice("Couldn't save your brand.");
    }, SAVE_DELAY_MS);
  }

  function saveAsBrand() {
    if (!design) return;
    updateBrand({ palette: design.palette, font: design.font });
    setNotice("Saved as your workspace brand. New drafts will use it.");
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
    setDesign(item ? createDraft(item, brand, industry) : createOriginalDraft(brand, industry));
    setSelected(null);
    clearAiState();
    if (draftIdRef.current) scheduleSave();
  }

  // Verification and export -----------------------------------------------------

  async function setVerified(checked: boolean) {
    if (!design) return;
    setPendingCheck(checked);
    setVerifying(true);
    setNotice(null);
    try {
      // Saving first means the confirmation always refers to stored content.
      if (!(await flush())) throw new Error("Save failed. Retry saving before confirming this draft.");
      const id = draftIdRef.current;
      if (!id) throw new Error("Couldn't save the draft, so it can't be confirmed yet.");
      const res = await fetch(`/api/drafts/${id}/verify`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ verified: checked, fingerprint: contentFingerprint(designRef.current!) }),
      });
      const data = await readJson<{ verifiedHash?: string | null; error?: string }>(res);
      if (!res.ok) throw new Error(data?.error ?? "Couldn't record the check.");
      setVerifiedHash(data?.verifiedHash ?? null);
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "Couldn't record the check.");
    } finally {
      setVerifying(false);
    }
  }

  const motion: Motion = design?.motion ?? DEFAULT_MOTION;
  const reel = Boolean(design?.motion?.enabled);
  const reelSource = design ? (item ? sourceLine(item) : referenceLine(design)) : "";
  const narration: Narration = useMemo(
    () => design?.narration ?? (design ? defaultNarration(design, brand.handle || brand.name, reelSource) : defaultNarration({ headline: "", stat: "", badge: "", body: "" }, "", "")),
    [design, brand.handle, brand.name, reelSource],
  );
  const narrated = reel && motion.narrated && voiceEnabled;
  // What the current sound was made from; when it changes, the sound is out of date.
  const voiceKey = JSON.stringify([narration, motion.voice, design?.stat ?? "", design?.body ?? ""]);
  const soundKey = narrated ? `voice:${voiceKey}:${motion.music}` : `music:${motion.music}:${motion.length}:${design?.stat ?? ""}:${design?.body ?? ""}`;
  const soundFresh = timing?.key === soundKey;
  const reelContent = useMemo(
    () => (design ? { design, brand, motion, source: reelSource, timing: soundFresh ? timing : null } : null),
    [design, brand, motion, reelSource, timing, soundFresh],
  );

  // Music alone is free and made on the device, so it follows the settings automatically.
  useEffect(() => {
    if (!reel || narrated || !design) return;
    let live = true;
    const key = soundKey;
    const scenes = planScenes({ stat: design.stat, body: design.body }, motion.length);
    void renderMusic(motion.music, motion.length)
      .then((music) => (music ? mixReelAudio(motion.length, [], music) : null))
      .then((audio) => {
        if (live) setTiming(audio ? { key, length: motion.length, scenes, cues: [], audio } : { key, length: motion.length, scenes, cues: [], audio: null });
      })
      .catch(() => null);
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- soundKey covers what matters
  }, [reel, narrated, soundKey]);

  /** Makes (or reuses) the voiceover, then times the reel to it. */
  async function makeVoiceover(): Promise<(ReelTiming & { key: string }) | null> {
    if (!design) return null;
    setVoiceBusy(true);
    setVoiceError(null);
    try {
      const kinds = planScenes({ stat: design.stat, body: design.body }, 10).map((s) => s.kind);
      const clips = voiceClipsRef.current?.key === voiceKey ? voiceClipsRef.current.clips : await fetchVoice(narration, motion.voice, kinds);
      voiceClipsRef.current = { key: voiceKey, clips };
      const timed = timeVoice({ stat: design.stat, body: design.body }, clips);
      const music = await renderMusic(motion.music, timed.length);
      const audio = await mixReelAudio(timed.length, timed.placed, music);
      const next = { key: soundKey, length: timed.length, scenes: timed.scenes, cues: timed.cues, audio };
      setTiming(next);
      return next;
    } catch (e) {
      setVoiceError(e instanceof VoiceRequestError ? e.message : "The voiceover couldn't be made. Try again.");
      return null;
    } finally {
      setVoiceBusy(false);
    }
  }

  // Changing only the music re-mixes the voice already made, at no cost.
  useEffect(() => {
    if (!narrated || !design || soundFresh || voiceBusy) return;
    if (voiceClipsRef.current?.key !== voiceKey) return;
    void makeVoiceover();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only when the music changes
  }, [motion.music]);

  function setNarrationPart(part: keyof Narration, value: string) {
    update({ narration: { ...narration, [part]: value } });
  }

  function setMotion(patch: Partial<Motion>) {
    update({ motion: { ...motion, ...patch } });
  }

  function setMode(next: "still" | "reel") {
    if (next === "reel") update({ motion: { ...motion, enabled: true }, format: "story" });
    else setMotion({ enabled: false });
    setSelected(null);
    setSelectedImage(null);
  }

  const publishUrl = (id: string) => `/api/drafts/${id}/publish${activePlan ? `?plan=${activePlan}` : ""}`;

  /** The reel as an MP4 for direct posting; platforms don't take WebM. */
  async function reelForPosting(onProgress: (p: number) => void): Promise<Blob> {
    if (!design || !reelContent) throw new Error("Switch to Reel first.");
    const assets = reelAssets.current ?? (await loadReelAssets(design, brand));
    let content = reelContent;
    if (narrated && !soundFresh) {
      const made = await makeVoiceover();
      if (!made) throw new Error("The voiceover couldn't be made.");
      content = { ...reelContent, timing: made };
    }
    const { blob, extension } = await encodeReel(content, assets, REEL_FPS, onProgress);
    if (extension !== "mp4") throw new Error("This browser can only make WebM videos, which these platforms don't take. Use Chrome, Edge or Safari.");
    return blob;
  }

  /** The still post as a JPEG, which Instagram needs. */
  async function imageForPosting(): Promise<Blob> {
    const node = stageRef.current;
    if (!node || !design) throw new Error("Nothing to post.");
    setSelected(null);
    setSelectedImage(null);
    setEditing(null);
    await new Promise((resolve) => requestAnimationFrame(resolve));
    const png = await toBlob(node, {
      width: format.width,
      height: format.height,
      pixelRatio: 1,
      cacheBust: true,
      filter: (el) => !(el instanceof HTMLElement && el.dataset.exportIgnore === "true"),
    });
    if (!png) throw new Error("Couldn't make the image.");
    return toJpeg(png);
  }

  async function exportReel() {
    if (!design || !canExport || !reelContent) return;
    setNotice(null);
    setReelProgress(0);
    try {
      const assets = reelAssets.current ?? (await loadReelAssets(design, brand));
      let content = reelContent;
      if (narrated && !soundFresh) {
        const made = await makeVoiceover();
        if (!made) throw new Error("voice");
        content = { ...reelContent, timing: made };
      }
      const { blob, extension, audio } = await encodeReel(content, assets, REEL_FPS, setReelProgress);
      const name = `reel-${design.template}-${draftIdRef.current?.slice(0, 8) ?? "draft"}.${extension}`;
      // Kept so "Share reel" can send it without making it again (sharing needs a fresh tap).
      setLastReel({ blob, name, design });
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.download = name;
      link.href = url;
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 30_000);
      setNotice(
        extension === "mp4" && audio === "opus"
          ? "Reel downloaded as MP4. This browser can't make the usual AAC sound, so a few apps may reject the audio; Chrome on Windows, Mac or Android, or Safari, avoids this."
          : extension === "mp4"
          ? "Reel downloaded as MP4. Post it to Reels, TikTok, Shorts or WhatsApp Status."
          : "Reel downloaded as WebM. This browser can't make MP4; use Chrome, Edge or Safari for an MP4 most apps accept.",
      );
      if (draftIdRef.current) void fetch(publishUrl(draftIdRef.current), { method: "POST" }).catch(() => null).then(celebrateResponse);
    } catch (e) {
      setNotice(
        e instanceof Error && e.message === "unsupported"
          ? "This browser can't make videos. Try the latest Chrome, Edge or Safari."
          : e instanceof Error && e.message === "no-audio"
            ? "This browser can't add sound to videos. Try the latest Chrome, Edge or Safari, or turn the voice and music off."
            : e instanceof Error && e.message === "voice"
              ? "The voiceover couldn't be made, so the reel wasn't downloaded."
              : "The reel couldn't be made. Please try again.",
      );
    } finally {
      setReelProgress(null);
    }
  }

  /** Saves the draft if it isn't yet, so it can be scheduled. */
  async function ensureDraft(): Promise<string | null> {
    if (!draftIdRef.current) dirty.current = true;
    await flush();
    return draftIdRef.current;
  }

  const canShareFiles = typeof navigator !== "undefined" && typeof navigator.canShare === "function";

  /** Opens the phone's share sheet with the file and caption. Falls back to a download. */
  async function shareFile(blob: Blob, name: string): Promise<boolean> {
    if (!design) return false;
    const file = new File([blob], name, { type: blob.type });
    if (!navigator.canShare?.({ files: [file] })) return false;
    try {
      await navigator.share({ files: [file], text: buildCaption(design, item) });
      setNotice("Shared.");
      if (draftIdRef.current) void fetch(publishUrl(draftIdRef.current), { method: "POST" }).catch(() => null).then(celebrateResponse);
    } catch (error) {
      if ((error as Error)?.name !== "AbortError") setNotice("Sharing didn't work. Download it instead.");
    }
    return true;
  }

  async function sharePng() {
    const node = stageRef.current;
    if (!node || !design || !canExport) return;
    setExporting(true);
    setSelected(null);
    setSelectedImage(null);
    setEditing(null);
    setNotice(null);
    try {
      await new Promise((resolve) => requestAnimationFrame(resolve));
      const blob = await toBlob(node, {
        width: format.width,
        height: format.height,
        pixelRatio: 1,
        cacheBust: true,
        filter: (el) => !(el instanceof HTMLElement && el.dataset.exportIgnore === "true"),
      });
      if (!blob) throw new Error();
      if (!(await shareFile(blob, `post-${design.template}-${design.format}.png`))) setNotice("This browser can't share files. Download the PNG instead.");
    } catch {
      setNotice("Sharing didn't work. Download the PNG instead.");
    } finally {
      setExporting(false);
    }
  }

  async function exportPng() {
    const node = stageRef.current;
    if (!node || !design || !canExport) return;
    setExporting(true);
    setSelected(null);
    setSelectedImage(null);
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
      link.download = `post-${design.template}-${design.format}-${draftIdRef.current?.slice(0, 8) ?? "draft"}.png`;
      link.href = dataUrl;
      link.click();
      setNotice("PNG downloaded.");
      // The Library lists downloaded posts as published.
      if (draftIdRef.current) void fetch(publishUrl(draftIdRef.current), { method: "POST" }).catch(() => null).then(celebrateResponse);
    } catch {
      setNotice("Export failed. Please try again.");
    } finally {
      setExporting(false);
    }
  }

  async function copyCaption() {
    if (!design || !canExport) return;
    try {
      await navigator.clipboard.writeText(buildCaption(design, item));
      setNotice("Caption copied.");
      if (draftIdRef.current) void fetch(publishUrl(draftIdRef.current), { method: "POST" }).catch(() => null).then(celebrateResponse);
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

  const saveLabel: Record<SaveState, string> = {
    idle: "Not saved yet. Your first change saves a draft.",
    unsaved: "Unsaved changes…",
    saving: "Saving…",
    saved: "Saved to Library",
    error: "Not saved",
  };
  const isOriginal = design?.origin === "original";
  const aiSource = design?.ai?.source;

  return (
    <main className="studio">
      <header className="studio-bar">
        <div className="studio-title">
          <Link href="/updates" className="studio-home" title="Back to Today">
            {/* eslint-disable-next-line @next/next/no-img-element -- small static mark */}
            <img src="/syntra-mark.png" alt="" width={28} height={28} />
            <span className="visually-hidden">Back to Today</span>
          </Link>
          <div>
            <h1>Studio</h1>
            <span className="studio-workspace">{workspaceName}</span>
          </div>
          <button type="button" className="studio-queue-toggle" aria-expanded={queueOpen} aria-controls="studio-queue" onClick={() => setQueueOpen((o) => !o)}>
            <Icon name="today" size={16} /> Updates
          </button>
        </div>
        <div className="studio-bar-actions">
          {design ? (
            <span className={`save-state save-${saveState}`} role="status">
              {saveLabel[saveState]}
            </span>
          ) : null}
          <Link href="/library" className="studio-back">
            Library
          </Link>
          <button type="button" className="ai-button" onClick={() => void newOriginal()}>
            Create post
          </button>
        </div>
      </header>

      <div className="studio-grid">
        {queueOpen ? <div className="studio-scrim" onClick={() => setQueueOpen(false)} aria-hidden /> : null}
        <aside id="studio-queue" className={`studio-queue${queueOpen ? " open" : ""}`} aria-label="Updates to post about">
          <div className="queue-head">
            <strong>Updates to post about</strong>
            <button type="button" className="queue-close" onClick={() => setQueueOpen(false)}>
              <Icon name="close" size={18} title="Close" />
            </button>
          </div>
          <div className="queue-tabs" role="group" aria-label="Filter updates">
            {tabs.map((t) => (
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
                  className={`queue-card${q.id === item?.id ? " active" : ""}`}
                  aria-current={q.id === item?.id}
                  onClick={() => void openItem(q)}
                >
                  <span className="queue-thumb" aria-hidden>
                    <ScaledCanvas design={{ ...createDraft(q, brand, industry), format: "square" }} item={q} brand={brand} width={THUMB_WIDTH} />
                  </span>
                  <span className="queue-text">
                    <strong>{q.title}</strong>
                    <small>
                      {q.sourceName.split(" · ")[0]} · {formatSourceDate(q.publishedAt)}
                      {knownDrafts[q.id] ? " · draft" : ""}
                    </small>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </aside>

        <section className="studio-stage" aria-label="Design canvas">
          {design ? (
            <>
              <div className="stage-top">
              <div className="stage-mode" role="radiogroup" aria-label="Make a">
                <button type="button" role="radio" aria-checked={!reel} className={!reel ? "active" : undefined} onClick={() => setMode("still")}>
                  <Icon name="image" size={15} /> Still
                </button>
                <button type="button" role="radio" aria-checked={reel} className={reel ? "active" : undefined} onClick={() => setMode("reel")}>
                  <span className="reel-dot" aria-hidden /> Reel
                </button>
              </div>
              {reel ? (
                <span className="stage-zoom s-mono">
                  9:16 · {reelContent ? Math.round(reelLength(reelContent)) : motion.length}s{narrated ? " · voice" : ""}
                </span>
              ) : (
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
                    <span className={`format-glyph format-${f}`} aria-hidden />
                    {FORMATS[f].label}
                  </button>
                ))}
              </div>
              <span className="stage-zoom s-mono" title="Preview size">
                {Math.round(viewScale * 100)}%
              </span>
              </>
              )}
              </div>
              <div ref={workspaceRef} className="stage-space">
                {reel && reelContent ? (
                  <ReelPlayer
                    content={reelContent}
                    width={viewWidth}
                    onAssets={(a) => {
                      reelAssets.current = a;
                      setLookAssets(a);
                    }}
                  />
                ) : (
                <div
                  className="stage-pointer"
                  tabIndex={0}
                  onPointerMove={onStagePointerMove}
                  onPointerUp={onStagePointerUp}
                  onPointerDown={() => {
                    if (!dragRef.current && !imageDrag.current) {
                      setSelected(null);
                      setSelectedImage(null);
                    }
                  }}
                  onKeyDown={onStageKeyDown}
                >
                  <ScaledCanvas design={design} item={item} brand={brand} width={viewWidth} stageRef={stageRef} interaction={interaction} />
                </div>
                )}
              </div>
              {!reel && selected && selected !== "source" ? (
                <div className="stage-context" role="toolbar" aria-label={`${ELEMENT_LABELS[selected]} tools`}>
                  <strong>{ELEMENT_LABELS[selected]}</strong>
                  <label>
                    <span>Size</span>
                    <input
                      type="range"
                      min={0.6}
                      max={1.6}
                      step={0.05}
                      value={design.scale[selected] ?? 1}
                      aria-label={`${ELEMENT_LABELS[selected]} size`}
                      onChange={(e) => update({ scale: { ...design.scale, [selected]: Number(e.target.value) } })}
                    />
                  </label>
                  {design.offsets[selected]?.x || design.offsets[selected]?.y ? (
                    <button type="button" onClick={() => update({ offsets: { ...design.offsets, [selected]: { x: 0, y: 0 } } })}>
                      Reset position
                    </button>
                  ) : null}
                  <button
                    type="button"
                    className="ctx-primary"
                    onClick={() => {
                      setPanelTab("write");
                      requestAnimationFrame(() => document.querySelector<HTMLTextAreaElement>(`#studio-field-${selected} textarea`)?.focus());
                    }}
                  >
                    Edit text
                  </button>
                </div>
              ) : null}
              {(() => {
                const img = design.images.find((i) => i.id === selectedImage);
                if (!img || reel) return null;
                return (
                  <div className="stage-context" role="toolbar" aria-label="Picture tools">
                    <strong>Picture</strong>
                    <label>
                      <span>Size</span>
                      <input
                        type="range"
                        min={60}
                        max={format.width * 1.5}
                        value={img.width}
                        aria-label="Picture size"
                        onChange={(e) => updateImage(img.id, { width: Number(e.target.value) })}
                      />
                    </label>
                    <label>
                      <span>Opacity</span>
                      <input
                        type="range"
                        min={0.1}
                        max={1}
                        step={0.05}
                        value={img.opacity}
                        aria-label="Picture opacity"
                        onChange={(e) => updateImage(img.id, { opacity: Number(e.target.value) })}
                      />
                    </label>
                    <button type="button" onClick={() => updateImage(img.id, { front: !img.front })}>
                      {img.front ? "Send back" : "Bring front"}
                    </button>
                    <button type="button" className="ctx-danger" onClick={() => removeImage(img.id)}>
                      <Icon name="trash" size={16} title="Remove picture" />
                    </button>
                  </div>
                );
              })()}
              <p className="stage-hint">
                {narrated && !soundFresh
                  ? "Press “Make voiceover” in Write to hear the reel with its voice. The preview is silent until then."
                  : reel
                  ? "Your words, colors and pictures become a short video. Pictures in front of the text sit below it in the reel. Edit in the tabs; the reel updates as you type."
                  : narrow
                    ? "Tap to select, drag to move, tap again to type."
                    : "Click to select, drag to move, click again to type. Arrow keys nudge."}
                {selectedImage ? " Drag the round handle to resize; Delete removes the picture." : ""}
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
            <div className="queue-empty">
              <p>Pick an update on the left, or start an original post.</p>
              <button type="button" className="ai-button" onClick={() => void newOriginal()}>
                Create post
              </button>
            </div>
          )}
        </section>

        {design ? (
          <aside className="studio-panel" aria-label="Design tools">
            <div className="panel-tabs" role="tablist" aria-label="Tools">
              {PANEL_TABS.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  role="tab"
                  id={`panel-tab-${t.id}`}
                  aria-selected={panelTab === t.id}
                  aria-controls="studio-panel-body"
                  className={panelTab === t.id ? "active" : undefined}
                  onClick={() => setPanelTab(t.id)}
                >
                  <Icon name={t.icon} size={16} />
                  <span>{t.label}</span>
                  {t.id === "share" && canExport ? <i className="panel-tab-ok" aria-label="ready" /> : null}
                  {t.id === "images" && design.images.length + (design.background ? 1 : 0) > 0 ? (
                    <i className="panel-tab-count">{design.images.length + (design.background ? 1 : 0)}</i>
                  ) : null}
                </button>
              ))}
            </div>
            <div className="panel-body" id="studio-panel-body" role="tabpanel" aria-labelledby={`panel-tab-${panelTab}`}>
              {panelTab === "write" && narrated ? (
                <section>
                  <h2>Narration</h2>
                  <p className="panel-note">What the voice reads over each scene. It starts from your post, so it says nothing you haven&apos;t checked.</p>
                  {NARRATION_PARTS.map((p) => (
                    <label key={p.id} className="field">
                      <span>{p.label}</span>
                      <textarea
                        aria-label={`Narration: ${p.label}`}
                        rows={p.id === "details" ? 4 : 2}
                        value={narration[p.id]}
                        onChange={(e) => setNarrationPart(p.id, e.target.value)}
                      />
                    </label>
                  ))}
                  <p className={`panel-note${narrationChars(narration) > MAX_NARRATION_CHARS ? " over" : ""}`}>
                    About {Math.round(narrationChars(narration) / 15)} seconds of speech · {narrationChars(narration)} / {MAX_NARRATION_CHARS} characters
                  </p>
                  <div className="button-row">
                    <button type="button" className="ai-button" disabled={voiceBusy || narrationChars(narration) > MAX_NARRATION_CHARS} onClick={() => void makeVoiceover()}>
                      {voiceBusy ? "Making the voiceover…" : soundFresh ? "Voiceover is up to date" : timing ? "Update voiceover" : "Make voiceover"}
                    </button>
                    <button type="button" className="ghost" onClick={() => update({ narration: undefined })}>
                      Reset to post text
                    </button>
                  </div>
                  {voiceError ? (
                    <p className="ai-flag" role="alert">
                      {voiceError}
                    </p>
                  ) : null}
                </section>
              ) : null}
              {panelTab === "write" ? (
                isOriginal ? (
                  <>
                    {isOriginal ? (
                      <section>
                        <h2>Your post</h2>
                        <label className="field">
                          <span>Headline, rough notes, or full copy</span>
                          <textarea
                            aria-label="Headline, rough notes, or full copy"
                            rows={5}
                            value={design.notes}
                            placeholder="We're hosting a free Q&A on June 12 at 6 pm…"
                            onChange={(e) => update({ notes: e.target.value })}
                          />
                        </label>
                        <label className="field">
                          <span>Reference link (optional)</span>
                          <input
                            aria-label="Reference link (optional)"
                            type="url"
                            value={design.references[0]?.url ?? ""}
                            placeholder="https://"
                            onChange={(e) => setReference(0, { url: e.target.value.trim() })}
                          />
                        </label>
                        {design.references[0]?.url ? (
                          <label className="field">
                            <span>Reference name shown on the graphic (optional)</span>
                            <input
                              type="text"
                              value={design.references[0]?.label ?? ""}
                              placeholder="uscis.gov"
                              onChange={(e) => setReference(0, { label: e.target.value })}
                            />
                          </label>
                        ) : null}
                        <label className="field">
                          <span>Reference text (optional, pasted)</span>
                          <textarea
                            aria-label="Reference text (optional, pasted)"
                            rows={3}
                            value={design.referenceText}
                            onChange={(e) => update({ referenceText: e.target.value })}
                          />
                        </label>
                        <p className="panel-note">Write the post yourself in Text below, or let AI organize these notes.</p>
                      </section>
                    ) : item ? (
                      <section>
                        <h2>Check the source</h2>
                        <a className="source-link" href={item.url} target="_blank" rel="noopener noreferrer">
                          {item.title} ↗
                        </a>
                        <p className="panel-note">
                          {item.sourceName} · {formatSourceDate(item.publishedAt)}
                        </p>
                        {item.summary ? <p className="panel-note">{item.summary}</p> : null}
                      </section>
                    ) : null}
                    <section aria-live="polite">
                      <h2>AI draft</h2>
                      {aiEnabled ? (
                        <>
                          <p className="panel-note">
                            {isOriginal
                              ? "Organizes your notes into a headline, details, and caption without adding facts."
                              : "Reads the source and writes a neutral summary for you to check."}
                          </p>
                          <div className="button-row">
                            <button
                              type="button"
                              className="ai-button"
                              disabled={drafting || (isOriginal && !design.notes.trim() && !design.referenceText.trim())}
                              onClick={() => void draftWithAi()}
                            >
                              {drafting ? "Drafting…" : isOriginal ? "Structure with AI" : design.ai ? "Redo AI draft" : "Draft with AI"}
                            </button>
                            {beforeAi ? (
                              <button type="button" className="ghost" onClick={undoAiDraft}>
                                Undo AI draft
                              </button>
                            ) : null}
                          </div>
                        </>
                      ) : (
                        <p className="panel-note">AI drafting is off for this workspace. Everything else works without it.</p>
                      )}

                      {aiError ? (
                        <p className="ai-flag" role="alert">
                          {aiError}
                        </p>
                      ) : null}

                      {thinDraft ? (
                        <p className="ai-flag">
                          {isOriginal ? "The notes" : "The source"} doesn&apos;t say enough to draft from, so nothing was changed.
                          {thinDraft.missingInfo ? ` Missing: ${thinDraft.missingInfo}` : ""}
                        </p>
                      ) : null}

                      {needsPaste && !isOriginal ? (
                        <div className="ai-paste">
                          <label className="field">
                            <span>
                              {thinDraft ? "Paste more of the source" : "We can't read this article automatically. Open it and paste the text here."}
                            </span>
                            <textarea rows={6} value={pastedText} onChange={(e) => setPastedText(e.target.value)} />
                          </label>
                          <div className="button-row">
                            <button
                              type="button"
                              className="ai-button"
                              disabled={drafting || !pastedText.trim()}
                              onClick={() => void draftWithAi(pastedText)}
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
                              <strong>Not found in the source:</strong> {design.ai.unverifiedFigures.join(", ")}. Confirm or remove these
                              before posting.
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
                            <p className="ai-flag">This document is very long, so the draft only covers its first part.</p>
                          ) : null}
                          {design.ai.missingInfo ? (
                            <p className="panel-note">
                              <strong>Not stated in the source:</strong> {design.ai.missingInfo}
                            </p>
                          ) : null}
                          {aiSource ? (
                            <details className="ai-material">
                              <summary>
                                Material used: <span className={`material-kind material-${aiSource.kind}`}>{SOURCE_KIND_LABEL[aiSource.kind]}</span>
                                {aiSource.url ? ` (${new URL(aiSource.url).hostname.replace(/^www\./, "")})` : ""} ·{" "}
                                {aiSource.text.length.toLocaleString("en-US")} characters
                              </summary>
                              <pre>{aiSource.text}</pre>
                            </details>
                          ) : null}
                        </div>
                      ) : null}
                    </section>
                    <section>
                      <h2>Text</h2>
                      {textFields.map(({ id, rows }) => (
                        <label key={id} className="field" id={`studio-field-${id}`}>
                          <span>{ELEMENT_LABELS[id]}</span>
                          <textarea
                            // A control inside its label would otherwise include its own text in its name.
                            aria-label={ELEMENT_LABELS[id]}
                            rows={rows}
                            value={design[id]}
                            placeholder={id === "stat" ? templates[design.template].statHint : undefined}
                            onChange={(e) => update({ [id]: e.target.value })}
                            onBlur={id === "disclaimer" ? (e) => setText(id, e.target.value) : undefined}
                          />
                        </label>
                      ))}
                      <label className="field" id="studio-field-caption">
                        <span>Caption</span>
                        <textarea
                          aria-label="Caption"
                          rows={4}
                          value={design.caption ?? ""}
                          placeholder="Leave empty to use the headline and details"
                          onChange={(e) => update({ caption: e.target.value || undefined })}
                        />
                      </label>
                    </section>
                  </>
                ) : (
                  <>
                    <section aria-live="polite">
                      <h2>AI draft</h2>
                      {aiEnabled ? (
                        <>
                          <p className="panel-note">
                            {isOriginal
                              ? "Organizes your notes into a headline, details, and caption without adding facts."
                              : "Reads the source and writes a neutral summary for you to check."}
                          </p>
                          <div className="button-row">
                            <button
                              type="button"
                              className="ai-button"
                              disabled={drafting || (isOriginal && !design.notes.trim() && !design.referenceText.trim())}
                              onClick={() => void draftWithAi()}
                            >
                              {drafting ? "Drafting…" : isOriginal ? "Structure with AI" : design.ai ? "Redo AI draft" : "Draft with AI"}
                            </button>
                            {beforeAi ? (
                              <button type="button" className="ghost" onClick={undoAiDraft}>
                                Undo AI draft
                              </button>
                            ) : null}
                          </div>
                        </>
                      ) : (
                        <p className="panel-note">AI drafting is off for this workspace. Everything else works without it.</p>
                      )}

                      {aiError ? (
                        <p className="ai-flag" role="alert">
                          {aiError}
                        </p>
                      ) : null}

                      {thinDraft ? (
                        <p className="ai-flag">
                          {isOriginal ? "The notes" : "The source"} doesn&apos;t say enough to draft from, so nothing was changed.
                          {thinDraft.missingInfo ? ` Missing: ${thinDraft.missingInfo}` : ""}
                        </p>
                      ) : null}

                      {needsPaste && !isOriginal ? (
                        <div className="ai-paste">
                          <label className="field">
                            <span>
                              {thinDraft ? "Paste more of the source" : "We can't read this article automatically. Open it and paste the text here."}
                            </span>
                            <textarea rows={6} value={pastedText} onChange={(e) => setPastedText(e.target.value)} />
                          </label>
                          <div className="button-row">
                            <button
                              type="button"
                              className="ai-button"
                              disabled={drafting || !pastedText.trim()}
                              onClick={() => void draftWithAi(pastedText)}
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
                              <strong>Not found in the source:</strong> {design.ai.unverifiedFigures.join(", ")}. Confirm or remove these
                              before posting.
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
                            <p className="ai-flag">This document is very long, so the draft only covers its first part.</p>
                          ) : null}
                          {design.ai.missingInfo ? (
                            <p className="panel-note">
                              <strong>Not stated in the source:</strong> {design.ai.missingInfo}
                            </p>
                          ) : null}
                          {aiSource ? (
                            <details className="ai-material">
                              <summary>
                                Material used: <span className={`material-kind material-${aiSource.kind}`}>{SOURCE_KIND_LABEL[aiSource.kind]}</span>
                                {aiSource.url ? ` (${new URL(aiSource.url).hostname.replace(/^www\./, "")})` : ""} ·{" "}
                                {aiSource.text.length.toLocaleString("en-US")} characters
                              </summary>
                              <pre>{aiSource.text}</pre>
                            </details>
                          ) : null}
                        </div>
                      ) : null}
                    </section>
                    <section>
                      <h2>Text</h2>
                      {textFields.map(({ id, rows }) => (
                        <label key={id} className="field" id={`studio-field-${id}`}>
                          <span>{ELEMENT_LABELS[id]}</span>
                          <textarea
                            // A control inside its label would otherwise include its own text in its name.
                            aria-label={ELEMENT_LABELS[id]}
                            rows={rows}
                            value={design[id]}
                            placeholder={id === "stat" ? templates[design.template].statHint : undefined}
                            onChange={(e) => update({ [id]: e.target.value })}
                            onBlur={id === "disclaimer" ? (e) => setText(id, e.target.value) : undefined}
                          />
                        </label>
                      ))}
                      <label className="field" id="studio-field-caption">
                        <span>Caption</span>
                        <textarea
                          aria-label="Caption"
                          rows={4}
                          value={design.caption ?? ""}
                          placeholder="Leave empty to use the headline and details"
                          onChange={(e) => update({ caption: e.target.value || undefined })}
                        />
                      </label>
                    </section>
                    {isOriginal ? (
                      <section>
                        <h2>Your post</h2>
                        <label className="field">
                          <span>Headline, rough notes, or full copy</span>
                          <textarea
                            aria-label="Headline, rough notes, or full copy"
                            rows={5}
                            value={design.notes}
                            placeholder="We're hosting a free Q&A on June 12 at 6 pm…"
                            onChange={(e) => update({ notes: e.target.value })}
                          />
                        </label>
                        <label className="field">
                          <span>Reference link (optional)</span>
                          <input
                            aria-label="Reference link (optional)"
                            type="url"
                            value={design.references[0]?.url ?? ""}
                            placeholder="https://"
                            onChange={(e) => setReference(0, { url: e.target.value.trim() })}
                          />
                        </label>
                        {design.references[0]?.url ? (
                          <label className="field">
                            <span>Reference name shown on the graphic (optional)</span>
                            <input
                              type="text"
                              value={design.references[0]?.label ?? ""}
                              placeholder="uscis.gov"
                              onChange={(e) => setReference(0, { label: e.target.value })}
                            />
                          </label>
                        ) : null}
                        <label className="field">
                          <span>Reference text (optional, pasted)</span>
                          <textarea
                            aria-label="Reference text (optional, pasted)"
                            rows={3}
                            value={design.referenceText}
                            onChange={(e) => update({ referenceText: e.target.value })}
                          />
                        </label>
                        <p className="panel-note">Write the post yourself in Text below, or let AI organize these notes.</p>
                      </section>
                    ) : item ? (
                      <section>
                        <h2>Check the source</h2>
                        <a className="source-link" href={item.url} target="_blank" rel="noopener noreferrer">
                          {item.title} ↗
                        </a>
                        <p className="panel-note">
                          {item.sourceName} · {formatSourceDate(item.publishedAt)}
                        </p>
                        {item.summary ? <p className="panel-note">{item.summary}</p> : null}
                      </section>
                    ) : null}
                  </>
                )
              ) : null}
              {panelTab === "design" ? (
                <>
                  {reel ? (
                    <section>
                      <h2>Reel look</h2>
                      {reelContent ? <ReelLookPicker content={reelContent} assets={lookAssets} onChange={(look) => setMotion({ look })} /> : null}
                    </section>
                  ) : null}
                  {reel ? (
                    <section>
                      <h2>Motion</h2>
                      <div className="motion-styles" role="radiogroup" aria-label="Motion style">
                        {MOTION_STYLES.map((m) => (
                          <button
                            key={m.id}
                            type="button"
                            role="radio"
                            aria-checked={motion.style === m.id}
                            className={motion.style === m.id ? "active" : undefined}
                            onClick={() => setMotion({ style: m.id })}
                          >
                            <strong>{m.label}</strong>
                            <small>{m.hint}</small>
                          </button>
                        ))}
                      </div>
                      <div className="field">
                        <span>Voiceover</span>
                        {voiceEnabled ? (
                          <label className="toggle-row">
                            <input type="checkbox" checked={motion.narrated} onChange={(e) => setMotion({ narrated: e.target.checked })} />
                            <span>A voice reads the post, and the reel follows it</span>
                          </label>
                        ) : (
                          <p className="panel-note">Voiceovers aren&apos;t set up for this workspace yet.</p>
                        )}
                      </div>
                      {narrated ? (
                        <>
                          <label className="field">
                            <span>Voice</span>
                            <select value={motion.voice} onChange={(e) => setMotion({ voice: e.target.value })}>
                              {VOICES.map((v) => (
                                <option key={v.id} value={v.id}>
                                  {v.label} · {v.accent}
                                </option>
                              ))}
                            </select>
                          </label>
                          <label className="toggle-row">
                            <input type="checkbox" checked={motion.captions} onChange={(e) => setMotion({ captions: e.target.checked })} />
                            <span>Captions that follow the voice</span>
                          </label>
                        </>
                      ) : null}
                      <div className="field">
                        <span>Music</span>
                        <div className="chip-row" role="radiogroup" aria-label="Music">
                          {MUSIC_MOODS.map((m) => (
                            <button
                              key={m.id}
                              type="button"
                              role="radio"
                              aria-checked={motion.music === m.id}
                              className={motion.music === m.id ? "active" : undefined}
                              onClick={() => setMotion({ music: m.id })}
                            >
                              {m.label}
                            </button>
                          ))}
                        </div>
                        <p className="panel-note">Original music made for each reel, so it&apos;s safe to post anywhere.</p>
                      </div>
                      {narrated ? null : (
                      <div className="field">
                        <span>Length</span>
                        <div className="chip-row" role="radiogroup" aria-label="Reel length">
                          {REEL_LENGTHS.map((l) => (
                            <button
                              key={l}
                              type="button"
                              role="radio"
                              aria-checked={motion.length === l}
                              className={motion.length === l ? "active" : undefined}
                              onClick={() => setMotion({ length: l })}
                            >
                              {l} seconds
                            </button>
                          ))}
                        </div>
                      </div>
                      )}
                    </section>
                  ) : null}
                  <section>
                    <h2>Template</h2>
                    <div className="chip-row">
                      {(Object.keys(templates) as TemplateId[]).map((t) => (
                        <button
                          key={t}
                          type="button"
                          aria-pressed={design.template === t}
                          className={design.template === t ? "active" : undefined}
                          onClick={() => changeTemplate(t)}
                        >
                          {templates[t].label}
                        </button>
                      ))}
                    </div>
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
                      <select value={design.font} onChange={(e) => update({ font: e.target.value as FontId })}>
                        <option value="editorial">Editorial serif</option>
                        <option value="modern">Modern sans</option>
                        <option value="classic">Classic</option>
                      </select>
                    </label>
                  </section>
                  <section>
                    <h2>Workspace brand</h2>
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
                      <span>Logo (PNG, JPEG, or SVG, up to 500 KB)</span>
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
                </>
              ) : null}
              {panelTab === "images" ? (
                <>
                  <section>
                    <h2>Images</h2>
                    <div className="field">
                      <span>Background photo</span>
                      {design.background ? (
                        <>
                          <label className="field">
                            <span>Darken for readable text: {Math.round(design.background.dim * 100)}%</span>
                            <input
                              type="range"
                              min={0}
                              max={0.85}
                              step={0.05}
                              value={design.background.dim}
                              onChange={(e) => update({ background: { ...design.background!, dim: Number(e.target.value) } })}
                            />
                          </label>
                          <label className="field">
                            <span>Photo position</span>
                            <input
                              type="range"
                              min={0}
                              max={100}
                              value={design.background.focusY}
                              aria-label="Photo position, top to bottom"
                              onChange={(e) => update({ background: { ...design.background!, focusY: Number(e.target.value) } })}
                            />
                          </label>
                          <div className="button-row">
                            <label className="ghost file-button">
                              Replace
                              <input type="file" accept={ACCEPTED_TYPES.join(",")} onChange={(e) => pickImage(e, "background")} />
                            </label>
                            <button type="button" className="ghost" onClick={() => update({ background: undefined })}>
                              Remove
                            </button>
                          </div>
                        </>
                      ) : (
                        <label className="ghost file-button">
                          Add background photo
                          <input type="file" accept={ACCEPTED_TYPES.join(",")} onChange={(e) => pickImage(e, "background")} />
                        </label>
                      )}
                    </div>

                    <div className="field">
                      <span>Pictures on the post</span>
                      {design.images.length ? (
                        <ul className="image-list">
                          {design.images.map((img, n) => (
                            <li key={img.id} className={selectedImage === img.id ? "active" : undefined}>
                              <button
                                type="button"
                                className="image-thumb"
                                aria-label={`Select picture ${n + 1}`}
                                aria-pressed={selectedImage === img.id}
                                onClick={() => {
                                  setSelected(null);
                                  setSelectedImage(img.id);
                                }}
                              >
                                {/* eslint-disable-next-line @next/next/no-img-element -- workspace image */}
                                <img src={`/api/assets/${img.assetId}`} alt="" />
                              </button>
                              <span>Picture {n + 1}</span>
                              <button type="button" className="ghost small" onClick={() => removeImage(img.id)} aria-label={`Remove picture ${n + 1}`}>
                                Remove
                              </button>
                            </li>
                          ))}
                        </ul>
                      ) : null}
                      {design.images.length < MAX_IMAGES ? (
                        <label className="ghost file-button">
                          Add picture
                          <input type="file" accept={ACCEPTED_TYPES.join(",")} onChange={(e) => pickImage(e, "layer")} />
                        </label>
                      ) : (
                        <p className="panel-note">Up to {MAX_IMAGES} pictures per post.</p>
                      )}
                      <p className="panel-note">PNG, JPEG, or WebP. You can remove a picture&apos;s background before adding it.</p>
                    </div>

                    {(() => {
                      const img = design.images.find((i) => i.id === selectedImage);
                      if (!img) return null;
                      return (
                        <div className="image-settings">
                          <label className="field">
                            <span>Size</span>
                            <input
                              type="range"
                              min={60}
                              max={format.width * 1.5}
                              value={img.width}
                              onChange={(e) => updateImage(img.id, { width: Number(e.target.value) })}
                            />
                          </label>
                          <label className="field">
                            <span>Opacity: {Math.round(img.opacity * 100)}%</span>
                            <input
                              type="range"
                              min={0.1}
                              max={1}
                              step={0.05}
                              value={img.opacity}
                              onChange={(e) => updateImage(img.id, { opacity: Number(e.target.value) })}
                            />
                          </label>
                          <div className="button-row">
                            <button type="button" className="ghost" onClick={() => updateImage(img.id, { front: !img.front })}>
                              {img.front ? "Send behind text" : "Bring in front of text"}
                            </button>
                            <button
                              type="button"
                              className="ghost"
                              onClick={() => setPrep({ source: { url: `/api/assets/${img.assetId}` }, purpose: "layer", replace: img.id })}
                            >
                              Remove background
                            </button>
                          </div>
                        </div>
                      );
                    })()}
                  </section>
                </>
              ) : null}
              {panelTab === "share" ? (
                <>
                  <section className="panel-export">
                    <h2>Download and share</h2>
                    <label className="approve">
                      <input
                        type="checkbox"
                        checked={verifying ? pendingCheck : verified}
                        disabled={verifying}
                        onChange={(e) => void setVerified(e.target.checked)}
                      />
                      <span>
                        {isOriginal
                          ? "I checked this post, and its references if any, for accuracy."
                          : "I checked this graphic and caption against the source."}
                      </span>
                    </label>
                    {!industry.requireVerification ? (
                      <p className="panel-note">Checking is optional for this industry, but recommended.</p>
                    ) : null}
                    {!verified && verifiedHash ? (
                      <p className="panel-note">The content or source changed since it was checked. Check it again to unlock.</p>
                    ) : null}
                    {reel ? (
                      <>
                        <button type="button" className="primary" disabled={!canExport || reelProgress !== null} onClick={() => void exportReel()}>
                          {reelProgress !== null
                            ? `Making your reel… ${Math.round(reelProgress * 100)}%`
                            : voiceBusy
                              ? "Making the voiceover…"
                              : `Download reel · MP4 · ${reelContent ? Math.round(reelLength(reelContent)) : motion.length}s`}
                        </button>
                        {reelProgress !== null ? (
                          <div className="reel-progress" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(reelProgress * 100)}>
                            <span style={{ width: `${reelProgress * 100}%` }} />
                          </div>
                        ) : null}
                        <p className="panel-note">
                          1080×1920, made on your device.{" "}
                          {narrated ? "With the voiceover" : "No voiceover"}
                          {motion.music !== "none" ? " and music." : ", no music."}
                        </p>
                      </>
                    ) : (
                      <button type="button" className="primary" disabled={!canExport || exporting || overflowing} onClick={() => void exportPng()}>
                        {exporting ? "Preparing…" : `Download ${format.width}×${format.height} PNG`}
                      </button>
                    )}
                    {canShareFiles ? (
                      reel ? (
                        lastReel && lastReel.design === design ? (
                          <button type="button" className="ghost share-native" disabled={!canExport} onClick={() => void shareFile(lastReel.blob, lastReel.name).then((ok) => ok || setNotice("This browser can't share videos. Use the downloaded file."))}>
                            <Icon name="share" size={16} /> Share reel
                          </button>
                        ) : null
                      ) : (
                        <button type="button" className="ghost share-native" disabled={!canExport || exporting || overflowing} onClick={() => void sharePng()}>
                          <Icon name="share" size={16} /> Share…
                        </button>
                      )
                    ) : null}
                    <div className="button-row">
                      <button type="button" className="ghost" disabled={!canExport} onClick={() => void copyCaption()}>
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
                  <section className="panel-direct">
                    <h2>Post directly</h2>
                    <PostDirect
                      kind={reel ? "video" : "image"}
                      makeFile={reel ? reelForPosting : () => imageForPosting()}
                      ensureItem={async () => {
                        const id = await ensureDraft();
                        return id ? { draftId: id } : null;
                      }}
                      caption={design ? buildCaption(design, item) : ""}
                      title={design?.headline ?? ""}
                      planId={activePlan}
                      blocked={!canExport ? "Tick the accuracy check above first." : overflowing && !reel ? "Some text doesn't fit the graphic. Shorten it first." : null}
                      lengthSec={reel && reelContent ? reelLength(reelContent) : undefined}
                    />
                  </section>
                  <section className="panel-plan">
                    <h2>Post it later</h2>
                    <p className="panel-note">Pick a time and we&apos;ll remind you. Nothing posts by itself.</p>
                    <PlanButton kind="draft" itemId={draftId} ensureItem={ensureDraft} />
                  </section>
                </>
              ) : null}
            </div>
            {panelTab !== "share" ? (
              <button
                type="button"
                className="panel-next"
                onClick={() => setPanelTab(PANEL_TABS[PANEL_TABS.findIndex((t) => t.id === panelTab) + 1].id)}
              >
                Next: {PANEL_TABS[PANEL_TABS.findIndex((t) => t.id === panelTab) + 1].label} <Icon name="chevron-right" size={16} />
              </button>
            ) : null}
          </aside>
        ) : null}
      </div>
      {prep ? (
        <ImagePrepDialog source={prep.source} purpose={prep.purpose} onDone={onImageReady} onCancel={() => setPrep(null)} />
      ) : null}
    </main>
  );
}
