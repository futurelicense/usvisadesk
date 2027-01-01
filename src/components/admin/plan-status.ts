export type PlanTone = "ok" | "warn" | "bad" | "idle";

/** The workspace's plan in words, matching how access is decided. */
export function planStatus(w: { status: string | null; trialEndsAt: string | null; periodEnd: string | null }, now = Date.now()): { label: string; tone: PlanTone; key: string } {
  const trialEnd = w.trialEndsAt ? new Date(w.trialEndsAt).getTime() : 0;
  const periodEnd = w.periodEnd ? new Date(w.periodEnd).getTime() : 0;
  if (w.status === "past_due") return { label: "Payment failed", tone: "bad", key: "past_due" };
  if ((w.status === "active" || w.status === "canceled") && periodEnd > now)
    return { label: w.status === "canceled" ? "Paid, cancelling" : "Paying", tone: "ok", key: "active" };
  if (trialEnd > now) {
    const days = Math.ceil((trialEnd - now) / 86_400_000);
    return { label: `Trial · ${days} day${days === 1 ? "" : "s"} left`, tone: days <= 3 ? "warn" : "idle", key: "trialing" };
  }
  return { label: w.status === "trialing" || !w.status ? "Trial ended" : "Plan ended", tone: "warn", key: "ended" };
}
