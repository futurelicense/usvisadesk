"use client";

import { useActionState, useState } from "react";
import { saveLanes, type FormState } from "@/app/actions/workspace";

interface Props {
  industries: { id: string; name: string; description: string }[];
  /** Current lanes, main industry first. */
  current: string[];
  max: number;
}

/** Choose which industries appear as lanes on Today, and which one is the main one. */
export function LanesForm({ industries, current, max }: Props) {
  const [state, action, pending] = useActionState<FormState, FormData>(saveLanes, {});
  const [picked, setPicked] = useState<string[]>(current);
  const [main, setMain] = useState(current[0] ?? "");
  const mainId = picked.includes(main) ? main : picked[0];

  function toggle(id: string, on: boolean) {
    setPicked((p) => (on ? (p.length >= max ? p : [...p, id]) : p.filter((x) => x !== id)));
  }

  return (
    <form action={action} className="panel lanes-form" id="lanes">
      <h2>Industries you follow</h2>
      <p className="muted">
        Each one is a lane on Today. The main industry sets your default post templates and disclaimer. Up to {max}.
      </p>
      <ul className="lanes-grid">
        {industries.map((ind) => {
          const on = picked.includes(ind.id);
          return (
            <li key={ind.id} className={on ? "on" : undefined}>
              <label className="lanes-pick">
                <input type="checkbox" name="lanes" value={ind.id} checked={on} onChange={(e) => toggle(ind.id, e.target.checked)} disabled={!on && picked.length >= max} />
                <span>
                  <strong>{ind.name}</strong>
                  <small>{ind.description}</small>
                </span>
              </label>
              {on ? (
                <label className="lanes-main s-mono">
                  <input type="radio" name="main" value={ind.id} checked={mainId === ind.id} onChange={() => setMain(ind.id)} /> Main
                </label>
              ) : null}
            </li>
          );
        })}
      </ul>
      {state.error ? (
        <p className="s-error" role="alert">
          {state.error}
        </p>
      ) : null}
      {state.saved ? (
        <p className="s-success" role="status">
          Lanes saved. New lanes follow their recommended sources; adjust them below.
        </p>
      ) : null}
      <button className="s-btn primary" disabled={pending || !picked.length}>
        {pending ? "Saving…" : "Save lanes"}
      </button>
    </form>
  );
}
