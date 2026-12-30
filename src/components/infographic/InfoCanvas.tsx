import "./info-canvas.css";
import { BAR_ORDER, INFO_COLORS, type InfoSpec } from "@/lib/infographic";

export type InfoBlock = "stat" | "chart" | "footer";

const SIZES = { s: 0.82, m: 0.92, l: 1 } as const;

interface Props {
  spec: InfoSpec;
  selected?: InfoBlock | null;
  onSelect?: (block: InfoBlock) => void;
  /** Hides selection outlines, for previews and export. */
  clean?: boolean;
}

/**
 * The infographic at 1080×1080. Plain markup and inline colors, so html-to-image can render it
 * to a PNG exactly as shown.
 */
export function InfoCanvas({ spec, selected, onSelect, clean }: Props) {
  const accent = INFO_COLORS[spec.color];
  const k = SIZES[spec.size];
  const start = BAR_ORDER.indexOf(spec.color);
  const barColor = (i: number) => INFO_COLORS[BAR_ORDER[(start + i) % BAR_ORDER.length]];
  const max = Math.max(1, ...spec.rows.map((r) => r.amount));
  const block = (id: InfoBlock) => ({
    className: `ic-block${!clean && selected === id ? " selected" : ""}${!clean && onSelect ? " selectable" : ""}`,
    onClick: onSelect ? () => onSelect(id) : undefined,
    "data-block": id,
  });

  const bars = (
    <div className="ic-bars">
      {spec.rows.map((r, i) => (
        <div key={i} className="ic-bar">
          <span className="ic-bar-label">{r.label || "Label"}</span>
          <span className="ic-bar-track">
            <span style={{ width: r.amount > 0 ? `${Math.max(4, (r.amount / max) * 100)}%` : 0, background: barColor(i) }} />
          </span>
          <span className="ic-bar-value">{r.value}</span>
        </div>
      ))}
    </div>
  );

  let main: React.ReactNode;
  if (spec.template === "stat" && spec.chart !== "bars") {
    main =
      spec.chart === "split" ? (
        <div {...block("stat")}>
          {!clean && selected === "stat" ? <span className="ic-flag">Selected block</span> : null}
          <div className="ic-split">
            {(spec.rows.length ? spec.rows.slice(0, 2) : [{ label: "", value: spec.stat.value || "—", amount: 0 }]).map((r, i) => (
              <div key={i}>
                <strong style={{ fontSize: 150 * k, color: i === 0 ? "#0f172a" : accent }}>{r.value || "—"}</strong>
                <span style={{ fontSize: 26 * k }}>{r.label}</span>
              </div>
            ))}
          </div>
          <p className="ic-stat-label" style={{ fontSize: 40 * k }}>
            {spec.stat.label || "What the number means"}
          </p>
        </div>
      ) : (
        <div {...block("stat")}>
          {!clean && selected === "stat" ? <span className="ic-flag">Selected block</span> : null}
          <div className="ic-hero">
            <strong style={{ fontSize: 210 * k, color: "#0f172a" }}>{spec.stat.value || "—"}</strong>
            {spec.stat.note ? (
              <span className="ic-note" style={{ color: accent }}>
                {spec.stat.note}
              </span>
            ) : null}
          </div>
          <p className="ic-stat-label" style={{ fontSize: 46 * k }}>
            {spec.stat.label || "What the number means"}
          </p>
        </div>
      );
  } else {
    main = null;
  }

  const showChart = spec.template !== "stat" || spec.chart === "bars" || spec.rows.length > 0;
  const chart =
    spec.template === "timeline" ? (
      <ol className="ic-steps" style={{ ["--accent" as string]: accent }}>
        {(spec.steps.length ? spec.steps : [{ when: "When", text: "What happens" }]).map((s, i) => (
          <li key={i}>
            <span className="ic-step-dot" />
            <span className="ic-step-when" style={{ fontSize: 24 * k }}>
              {s.when}
            </span>
            <span className="ic-step-text" style={{ fontSize: 34 * k }}>
              {s.text}
            </span>
          </li>
        ))}
      </ol>
    ) : spec.template === "list" ? (
      <ol className="ic-list" style={{ ["--accent" as string]: accent }}>
        {(spec.items.length ? spec.items : ["First point"]).map((t, i) => (
          <li key={i} style={{ fontSize: 36 * k }}>
            <span className="ic-list-n" style={{ background: accent }}>
              {i + 1}
            </span>
            {t}
          </li>
        ))}
      </ol>
    ) : spec.rows.length || spec.template !== "stat" ? (
      bars
    ) : (
      <p className="ic-empty-chart">Add rows to compare figures.</p>
    );

  return (
    <div className="ic" style={{ ["--accent" as string]: accent, ["--k" as string]: k }}>
      {spec.template !== "stat" ? (
        <p className="ic-title" style={{ fontSize: 58 * k }}>
          {spec.title || "Title"}
        </p>
      ) : null}
      {main}
      {showChart && (spec.template !== "stat" || spec.rows.length || spec.chart === "bars") ? (
        <div {...block("chart")} data-chart>
          {!clean && selected === "chart" ? <span className="ic-flag">Selected block</span> : null}
          {spec.heading ? <p className="ic-heading">{spec.heading}</p> : null}
          {chart}
        </div>
      ) : null}
      <div {...block("footer")} data-footer>
        <span>{spec.source || "Source: add where these figures come from"}</span>
        <span>{spec.credit ? `${spec.credit} · Made with Syntra` : "Made with Syntra"}</span>
      </div>
    </div>
  );
}
