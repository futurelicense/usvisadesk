"use client";

import { useActionState } from "react";
import { completeOnboarding, type FormState } from "@/app/actions/workspace";
import { PALETTES } from "@/lib/studio/draft";

interface NicheOption {
  id: string;
  name: string;
  description: string;
  sources: { id: string; name: string; tier: string; isDefault: boolean; reference: boolean }[];
}

export function OnboardingForm({ niches, next }: { niches: NicheOption[]; next?: string }) {
  const [state, action, pending] = useActionState<FormState, FormData>(completeOnboarding, {});

  return (
    <form action={action} className="stack-form">
      <input type="hidden" name="next" value={next ?? ""} />

      <fieldset className="panel">
        <legend>1. Your workspace</legend>
        <label className="field">
          <span>Workspace name</span>
          <input name="workspaceName" required placeholder="Maple Immigration Law" />
        </label>
      </fieldset>

      <fieldset className="panel">
        <legend>2. Choose a niche and its sources</legend>
        <p className="muted">You can change which sources you follow later.</p>
        {niches.map((niche, i) => (
          <details key={niche.id} className="niche-choice" open={i === 0}>
            <summary>
              <label>
                <input type="radio" name="nicheId" value={niche.id} defaultChecked={i === 0} required />
                <strong>{niche.name}</strong>
              </label>
              <span className="muted">{niche.description}</span>
            </summary>
            <ul className="check-list">
              {niche.sources
                .filter((s) => !s.reference)
                .map((s) => (
                  <li key={s.id}>
                    <label>
                      <input type="checkbox" name={`sources:${niche.id}`} value={s.id} defaultChecked={s.isDefault} />
                      {s.name} <span className={`tier tier-${s.tier}`}>{s.tier === "official" ? "Official" : "News"}</span>
                    </label>
                  </li>
                ))}
            </ul>
            <p className="muted small">Only sources for the niche you select are saved.</p>
          </details>
        ))}
      </fieldset>

      <fieldset className="panel">
        <legend>3. Branding</legend>
        <div className="field-grid">
          <label className="field">
            <span>Handle or firm name on posts</span>
            <input name="handle" placeholder="@maplelaw" />
          </label>
          <label className="field">
            <span>Colors</span>
            <select name="palette" defaultValue={PALETTES[0].label}>
              {PALETTES.map((p) => (
                <option key={p.label}>{p.label}</option>
              ))}
            </select>
          </label>
          <label className="field">
            <span>Font</span>
            <select name="font" defaultValue="editorial">
              <option value="editorial">Editorial serif</option>
              <option value="modern">Modern sans</option>
              <option value="classic">Classic</option>
            </select>
          </label>
          <label className="field">
            <span>Logo (PNG, JPEG, or SVG, up to 500 KB)</span>
            <input name="logo" type="file" accept="image/png,image/jpeg,image/svg+xml" />
          </label>
        </div>
      </fieldset>

      {state.error ? (
        <p className="form-error" role="alert">
          {state.error}
        </p>
      ) : null}
      <button className="button-primary" disabled={pending}>
        {pending ? "Setting up…" : "Create workspace"}
      </button>
    </form>
  );
}
