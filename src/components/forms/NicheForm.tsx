"use client";

import { useActionState } from "react";
import { submitNicheForm, type NicheFormState } from "@/app/actions/admin";
import { DEFAULT_INDUSTRY_SETTINGS, type IndustrySettings } from "@/lib/industry";
import { PALETTES, TEMPLATES } from "@/lib/studio/draft";
import type { TemplateId } from "@/lib/studio/types";

interface Initial {
  id: string;
  name: string;
  slug: string;
  description: string;
  topics: string;
  settings: IndustrySettings;
}

/** Edits an industry: its topics and its pack settings. */
export function NicheForm({ initial }: { initial?: Initial }) {
  const [state, action, pending] = useActionState<NicheFormState, FormData>(submitNicheForm, {});
  // Keep what was typed when saving fails, since React resets forms after an action.
  const v = state.values;
  const s = initial?.settings ?? DEFAULT_INDUSTRY_SETTINGS;
  const text = (name: string, fallback: string | undefined) => (v ? (v[name] ?? "") : (fallback ?? ""));

  return (
    <form action={action} className="stack-form">
      {initial ? <input type="hidden" name="id" value={initial.id} /> : null}
      <fieldset className="panel">
        <legend>Industry</legend>
        <div className="field-grid">
          <label className="field">
            <span>Name</span>
            <input name="name" defaultValue={text("name", initial?.name)} required />
          </label>
          {initial ? null : (
            <label className="field">
              <span>Slug (optional)</span>
              <input name="slug" pattern="[a-z0-9-]*" placeholder="made from the name" defaultValue={text("slug", "")} />
            </label>
          )}
        </div>
        <label className="field">
          <span>Description</span>
          <textarea name="description" rows={2} defaultValue={text("description", initial?.description)} />
        </label>
        <label className="field">
          <span>Topics, one per line: Label [id]: keyword, keyword. Add (title) before the colon to match titles only.</span>
          <textarea
            name="topics"
            rows={10}
            defaultValue={text("topics", initial?.topics)}
            placeholder={"Wages and hours [wages]: wage*, overtime, FLSA\nEnforcement [enforcement] (title): penalt*, settle*"}
            className="mono"
          />
          <small>
            Keep each [id] as it is: source filters and templates refer to it. New topics can leave it out. Keywords ignore
            case and hyphens, a trailing * matches any ending, and short all-caps words such as ICE match only in capitals.
          </small>
        </label>
      </fieldset>

      <fieldset className="panel">
        <legend>Posts</legend>
        <label className="field">
          <span>Disclaimer on every post (leave empty for none)</span>
          <textarea name="disclaimer" rows={2} defaultValue={text("disclaimer", s.disclaimer)} />
          <small>When set, editors can reword it but can&apos;t remove it.</small>
        </label>
        <div className="field-grid">
          <label className="field">
            <span>Default colors for new workspaces</span>
            <select name="defaultPalette" defaultValue={text("defaultPalette", s.defaultPalette)}>
              {PALETTES.map((p) => (
                <option key={p.label}>{p.label}</option>
              ))}
            </select>
          </label>
          <label className="field">
            <span>Label on original posts</span>
            <input name="originalBadge" defaultValue={text("originalBadge", s.originalBadge)} />
          </label>
        </div>
        <label className="inline-check">
          <input
            type="checkbox"
            name="requireVerification"
            defaultChecked={v ? v.requireVerification === "on" : s.requireVerification}
          />{" "}
          Require a source check before download and caption copy
        </label>
      </fieldset>

      <fieldset className="panel">
        <legend>Template names</legend>
        <p className="muted small">Leave a field empty to use the default shown.</p>
        <div className="template-grid">
          {(Object.keys(TEMPLATES) as TemplateId[]).map((id) => (
            <div key={id} className="field-grid">
              <label className="field">
                <span>{TEMPLATES[id].label}: name</span>
                <input name={`template_${id}_label`} defaultValue={text(`template_${id}_label`, s.templateLabels[id]?.label)} placeholder={TEMPLATES[id].label} />
              </label>
              <label className="field">
                <span>{TEMPLATES[id].label}: label on the graphic</span>
                <input name={`template_${id}_badge`} defaultValue={text(`template_${id}_badge`, s.templateLabels[id]?.badge)} placeholder={TEMPLATES[id].badge} />
              </label>
            </div>
          ))}
        </div>
      </fieldset>

      <fieldset className="panel">
        <legend>AI drafting</legend>
        <label className="field">
          <span>Who the posts are for</span>
          <input name="aiAudience" defaultValue={text("aiAudience", s.aiAudience)} placeholder="CPAs and tax preparers, writing about U.S. tax" />
        </label>
        <label className="field">
          <span>Extra rules for this industry (optional)</span>
          <textarea
            name="aiGuidance"
            rows={3}
            defaultValue={text("aiGuidance", s.aiGuidance)}
            placeholder="Give tax years and due dates exactly as the source states them."
          />
        </label>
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
      <button className="button-primary" disabled={pending}>
        {pending ? "Saving…" : initial ? "Save industry" : "Create industry"}
      </button>
    </form>
  );
}
