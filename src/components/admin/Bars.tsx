/** A small 14-day bar chart for the admin overview. */
export function Bars({ data, label }: { data: { day: string; n: number }[]; label: string }) {
  const max = Math.max(1, ...data.map((d) => d.n));
  const total = data.reduce((s, d) => s + d.n, 0);
  return (
    <figure className="adm-bars">
      <figcaption>
        <span>{label}</span>
        <strong>{total}</strong>
      </figcaption>
      <div className="adm-bars-row" role="img" aria-label={`${label}: ${data.map((d) => `${d.day} ${d.n}`).join(", ")}`}>
        {data.map((d) => (
          <span key={d.day} className="adm-bar" style={{ height: `${Math.max(4, (d.n / max) * 100)}%` }} title={`${d.day}: ${d.n}`} data-empty={d.n === 0 || undefined} />
        ))}
      </div>
      <div className="adm-bars-axis">
        <span>{fmtDay(data[0]?.day)}</span>
        <span>Today</span>
      </div>
    </figure>
  );
}

const fmtDay = (d?: string) => (d ? new Date(`${d}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" }) : "");
