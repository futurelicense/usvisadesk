"use client";

import {
  type CSSProperties,
  type PointerEvent as ReactPointerEvent,
  type Ref,
  useLayoutEffect,
  useRef,
} from "react";
import {
  FORMATS,
  headlineSize,
  isDraggable,
  readableOn,
  referenceLine,
  sourceHost,
  sourceLine,
  TEMPLATES,
} from "@/lib/studio/draft";
import { assetUrl } from "@/lib/studio/design";
import type { Brand, Design, DesignImage, ElementId } from "@/lib/studio/types";
import type { UpdateItem } from "@/lib/types";

const FONTS: Record<Design["font"], { display: string; text: string }> = {
  editorial: {
    display: "var(--font-usvisa-display), Georgia, serif",
    text: "var(--font-usvisa-sans), Arial, sans-serif",
  },
  modern: {
    display: "var(--font-usvisa-sans), Arial, sans-serif",
    text: "var(--font-usvisa-sans), Arial, sans-serif",
  },
  classic: { display: "Georgia, serif", text: "Arial, Helvetica, sans-serif" },
};

const MIN_FIT = 0.5;

/** Height the text needs. Uses layout sizes, so dragging an element doesn't count as overflow. */
function neededHeight(main: HTMLElement): number {
  const children = [...main.children] as HTMLElement[];
  const gap = parseFloat(getComputedStyle(main).rowGap) || 0;
  return children.reduce((sum, el) => sum + el.offsetHeight, 0) + gap * Math.max(0, children.length - 1);
}

/** Shrinks the text until it fits, and flags the result for the studio's warning. */
function fitText(main: HTMLElement) {
  let fit = 1;
  main.style.setProperty("--fit", "1");
  while (fit > MIN_FIT && neededHeight(main) > main.clientHeight) {
    fit = Math.max(MIN_FIT, fit - 0.04);
    main.style.setProperty("--fit", String(fit));
  }
  main.dataset.overflow = String(neededHeight(main) > main.clientHeight + 1);
}

export interface CanvasInteraction {
  selected: ElementId | null;
  editing: ElementId | null;
  onPointerDown: (id: ElementId, event: ReactPointerEvent<HTMLElement>) => void;
  onCommitText: (id: ElementId, text: string) => void;
  selectedImage?: string | null;
  onImagePointerDown?: (id: string, event: ReactPointerEvent<HTMLElement>) => void;
  onImageResizeDown?: (id: string, event: ReactPointerEvent<HTMLElement>) => void;
}

interface CanvasProps {
  design: Design;
  /** Null for an original post. */
  item: UpdateItem | null;
  brand: Brand;
  stageRef?: Ref<HTMLDivElement>;
  interaction?: CanvasInteraction;
}

/** Draws the graphic at full size. The parent scales it down to fit the screen. */
export function Canvas({ design, item, brand, stageRef, interaction }: CanvasProps) {
  const { width, height } = FORMATS[design.format];
  const fonts = FONTS[design.font];
  const pad = design.format === "story" ? { x: 88, y: 230 } : { x: 88, y: 84 };
  const host = item ? sourceHost(item.url) : null;
  const attribution = item ? `${sourceLine(item)}${host ? ` · ${host}` : ""}` : referenceLine(design);
  const mainRef = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    const main = mainRef.current;
    if (!main) return;
    fitText(main);
    // Web fonts can finish loading after the first pass and change how lines wrap.
    let active = true;
    document.fonts?.ready.then(() => {
      if (active) fitText(main);
    });
    return () => {
      active = false;
    };
  }, [design.headline, design.body, design.stat, design.format, design.font, design.template, design.scale]);

  function part(
    id: ElementId,
    text: string,
    className: string,
    size: number,
    placeholder?: string,
    prefix?: string,
  ) {
    const empty = !text.trim();
    if (empty && !(interaction && placeholder)) return null;

    const offset = design.offsets[id] ?? { x: 0, y: 0 };
    const style: CSSProperties = {
      // --fit is only set on the main text area, so the footer keeps its size.
      fontSize: `calc(${size * (design.scale[id] ?? 1)}px * var(--fit, 1))`,
      transform: offset.x || offset.y ? `translate(${offset.x}px, ${offset.y}px)` : undefined,
    };
    const selected = interaction?.selected === id;
    const editing = interaction?.editing === id;
    const label = `${prefix ?? ""}${text}`;

    return (
      <div
        key={id}
        data-element={id}
        // Placeholders only guide the editor; they never appear in the exported image.
        data-export-ignore={empty ? "true" : undefined}
        className={`el ${className}${selected ? " el-selected" : ""}${empty ? " el-empty" : ""}${
          interaction && isDraggable(id) ? " el-draggable" : ""
        }`}
        style={style}
        contentEditable={editing ? "plaintext-only" : undefined}
        suppressContentEditableWarning
        onPointerDown={interaction ? (e) => interaction.onPointerDown(id, e) : undefined}
        onBlur={editing ? (e) => interaction?.onCommitText(id, e.currentTarget.innerText) : undefined}
      >
        {empty ? placeholder : label}
      </div>
    );
  }

  const hasStat = Boolean(design.stat.trim());
  const brandLine = brand.handle || brand.name;

  function layer(image: DesignImage) {
    const selected = interaction?.selectedImage === image.id;
    return (
      <div
        key={image.id}
        data-image={image.id}
        className={`canvas-img${selected ? " canvas-img-selected" : ""}${interaction ? " el-draggable" : ""}`}
        style={{
          left: image.x,
          top: image.y,
          width: image.width,
          height: Math.round(image.width * image.aspect),
          opacity: image.opacity,
          zIndex: image.front ? 3 : 1,
        }}
        onPointerDown={interaction?.onImagePointerDown ? (e) => interaction.onImagePointerDown!(image.id, e) : undefined}
      >
        {/* eslint-disable-next-line @next/next/no-img-element -- workspace image served by our own route */}
        <img src={assetUrl(image.assetId)} alt="" draggable={false} />
        {selected && interaction?.onImageResizeDown ? (
          <span
            className="canvas-img-handle"
            data-export-ignore="true"
            aria-hidden
            onPointerDown={(e) => {
              e.stopPropagation();
              interaction.onImageResizeDown!(image.id, e);
            }}
          />
        ) : null}
      </div>
    );
  }

  return (
    <div
      ref={stageRef}
      className={`canvas canvas-${design.template}`}
      style={
        {
          width,
          height,
          padding: `${pad.y}px ${pad.x}px`,
          background: design.palette.background,
          color: design.palette.ink,
          "--accent": design.palette.accent,
          "--badge-ink": readableOn(design.palette.accent),
          "--display": fonts.display,
          "--text": fonts.text,
        } as CSSProperties
      }
    >
      {design.background ? (
        <>
          {/* eslint-disable-next-line @next/next/no-img-element -- workspace image served by our own route */}
          <img
            className="canvas-bg"
            src={assetUrl(design.background.assetId)}
            alt=""
            draggable={false}
            style={{ objectPosition: `50% ${design.background.focusY}%` }}
          />
          <div className="canvas-dim" style={{ background: design.palette.background, opacity: design.background.dim }} />
        </>
      ) : null}
      {design.images.map(layer)}

      <div className="canvas-top">
        {part("badge", design.badge, "el-badge", 30)}
        {/* eslint-disable-next-line @next/next/no-img-element -- user-uploaded data URL */}
        {brand.logo ? <img className="canvas-logo" src={brand.logo} alt="" /> : null}
      </div>

      <div className="canvas-main" ref={mainRef}>
        {part("stat", design.stat, "el-stat", design.format === "square" ? 104 : 124, TEMPLATES[design.template].statHint || undefined)}
        {part("headline", design.headline, "el-headline", headlineSize(design.headline, design.format, hasStat), "Your headline")}
        {part("body", design.body, "el-body", design.format === "story" ? 40 : 34, "Add what changed and who it affects")}
      </div>

      <div className="canvas-foot">
        {brandLine ? part("handle", brandLine, "el-handle", 30) : null}
        {attribution ? part("source", attribution, "el-source", 24) : null}
        {part("disclaimer", design.disclaimer, "el-disclaimer", 22)}
      </div>
    </div>
  );
}
