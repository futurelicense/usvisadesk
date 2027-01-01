"use client";

import { useEffect, useState } from "react";
import { Icon } from "@/components/shell/icons";
import type { Plan, PlanKind } from "@/lib/schedule";
import { ScheduleSheet, whenLabel } from "./ScheduleSheet";

/** "Schedule for later" in an editor's share step, showing the item's next plan once set. */
export function PlanButton({
  kind,
  itemId,
  ensureItem,
  className = "",
  buttonClass = "ghost",
}: {
  kind: PlanKind;
  itemId: string | null;
  ensureItem: () => Promise<string | null>;
  className?: string;
  buttonClass?: string;
}) {
  const [plans, setPlans] = useState<Plan[]>([]);
  const [open, setOpen] = useState<"new" | Plan | null>(null);

  useEffect(() => {
    if (!itemId) return;
    let live = true;
    fetch(`/api/schedule?kind=${kind}&item=${itemId}`, { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : { plans: [] }))
      .then((d: { plans: Plan[] }) => live && setPlans(d.plans))
      .catch(() => null);
    return () => {
      live = false;
    };
  }, [kind, itemId]);

  const shown = itemId ? plans : [];
  const next = shown.find((p) => !p.doneAt);
  return (
    <div className={`plan-button ${className}`}>
      {next ? (
        <button type="button" className="plan-chip" onClick={() => setOpen(next)} title="Move or remove this plan">
          <Icon name="clock" size={15} /> Planned {whenLabel(next.dueAt)}
          {shown.length > 1 ? <span className="s-count">+{shown.length - 1}</span> : null}
        </button>
      ) : null}
      <button type="button" className={buttonClass} onClick={() => setOpen("new")}>
        <Icon name="clock" size={16} /> {next ? "Plan another time" : "Schedule for later"}
      </button>
      {open ? (
        <ScheduleSheet
          kind={kind}
          itemId={itemId}
          ensureItem={ensureItem}
          plan={open === "new" ? null : open}
          onClose={() => setOpen(null)}
          onSaved={(p) => setPlans((all) => [...all.filter((x) => x.id !== p.id), p].sort((a, b) => a.dueAt.localeCompare(b.dueAt)))}
          onRemoved={(id) => setPlans((all) => all.filter((x) => x.id !== id))}
        />
      ) : null}
    </div>
  );
}
