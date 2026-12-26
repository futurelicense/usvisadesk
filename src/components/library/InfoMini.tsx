import { BAR_ORDER, INFO_COLORS, INFO_TEMPLATES, type InfoSpec } from "@/lib/infographic";

/** A small cover for an infographic in the Library. */
export function InfoMini({ spec }: { spec: InfoSpec }) {
  const accent = INFO_COLORS[spec.color];
  const max = Math.max(1, ...spec.rows.map((r) => r.amount));
  const start = BAR_ORDER.indexOf(spec.color);
  const kind = INFO_TEMPLATES.find((t) => t.id === spec.template)!.label;
  return (
    <div className="l-mini">
      <div className="l-mini-top">
        {spec.template === "stat" && spec.stat.value ? <strong>{spec.stat.value}</strong> : <span />}
        <span className="s-mono" style={{ color: accent }}>
          {kind}
        </span>
      </div>
      <p>{spec.stat.label || spec.heading || spec.title || "Untitled infographic"}</p>
      {spec.rows.length ? (
        <div className="l-mini-bars">
          {spec.rows.slice(0, 3).map((r, i) => (
            <span
              key={i}
              style={{ width: `${Math.max(12, (r.amount / max) * 100)}%`, background: INFO_COLORS[BAR_ORDER[(start + i) % BAR_ORDER.length]] }}
            />
          ))}
        </div>
      ) : spec.template === "timeline" && spec.steps.length ? (
        <div className="l-mini-line" style={{ ["--accent" as string]: accent }}>
          {spec.steps.slice(0, 4).map((s, i) => (
            <span key={i} />
          ))}
        </div>
      ) : null}
    </div>
  );
}
