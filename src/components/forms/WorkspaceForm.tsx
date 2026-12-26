"use client";

import { useActionState } from "react";
import { saveWorkspaceSettings, type FormState } from "@/app/actions/workspace";
import { PALETTES } from "@/lib/studio/draft";
import type { Brand } from "@/lib/studio/types";

interface Props {
  name: string;
  brand: Brand;
  /** Sources grouped by the lane (industry) that offers them. */
  lanes: { id: string; name: string; sources: { id: string; name: string; tier: string; reference: boolean; followed: boolean; lastError: string | null }[] }[];
}

export function WorkspaceForm({ name, brand, lanes }: Props) {
  const [state, action, pending] = useActionState<FormState, FormData>(saveWorkspaceSettings, {});
  const current = PALETTES.find((p) => JSON.stringify(p.palette) === JSON.stringify(brand.palette))?.label;

  return (
    <form action={action} className="stack-form">
      <fieldset className="panel">
        <legend>Workspace</legend>
        <label className="field">
          <span>Name</span>
          <input name="workspaceName" defaultValue={name} required />
        </label>
      </fieldset>

      <fieldset className="panel" id="sources">
        <legend>Followed sources</legend>
        <p className="muted">Today shows items from these sources. Platform admins approve the sources each industry offers.</p>
        {lanes.map((lane) => (
          <div key={lane.id} className="settings-lane">
            {lanes.length > 1 ? <h3 className="s-eyebrow">{lane.name}</h3> : null}
            <ul className="check-list">
              {lane.sources.map((s) => (
                <li key={s.id}>
                  <label>
                    <input type="checkbox" name="sources" value={s.id} defaultChecked={s.followed} />
                    {s.name}{" "}
                    {s.reference ? (
                      <span className="s-tag info">Link</span>
                    ) : (
                      <span className={`s-tag ${s.tier === "official" ? "official" : "reported"}`}>{s.tier === "official" ? "Official" : "News"}</span>
                    )}
                    {s.lastError ? <span className="muted small"> · last refresh failed</span> : null}
                  </label>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </fieldset>

      <fieldset className="panel" id="brand">
        <legend>Brand</legend>
        <div className="field-grid">
          <label className="field">
            <span>Handle or firm name on posts</span>
            <input name="handle" defaultValue={brand.handle} placeholder="@maplelaw" />
          </label>
          <label className="field">
            <span>Colors</span>
            <select name="palette" defaultValue={current ?? ""}>
              {current ? null : <option value="">Custom (set in Studio)</option>}
              {PALETTES.map((p) => (
                <option key={p.label}>{p.label}</option>
              ))}
            </select>
          </label>
          <label className="field">
            <span>Font</span>
            <select name="font" defaultValue={brand.font}>
              <option value="editorial">Editorial serif</option>
              <option value="modern">Modern sans</option>
              <option value="classic">Classic</option>
            </select>
          </label>
          <label className="field">
            <span>Logo (PNG, JPEG, or SVG, up to 500 KB)</span>
            <input name="logo" type="file" accept="image/png,image/jpeg,image/svg+xml" />
            {brand.logo ? (
              <label className="inline-check">
                <input type="checkbox" name="removeLogo" /> Remove the current logo
              </label>
            ) : null}
          </label>
        </div>
      </fieldset>

      {state.error ? (
        <p className="form-error" role="alert">
          {state.error}
        </p>
      ) : null}
      {state.saved ? (
        <p className="form-ok" role="status">
          Saved.
        </p>
      ) : null}
      <button className="s-btn primary" disabled={pending}>
        {pending ? "Saving…" : "Save changes"}
      </button>
    </form>
  );
}
