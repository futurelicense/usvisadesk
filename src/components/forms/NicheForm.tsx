"use client";

import { useActionState } from "react";
import { submitNicheForm, type NicheFormState } from "@/app/actions/admin";

export function NicheForm({
  initial,
}: {
  initial?: { id: string; name: string; slug: string; description: string; topics: string };
}) {
  const [state, action, pending] = useActionState<NicheFormState, FormData>(submitNicheForm, {});
  // Keep what was typed when saving fails, since React resets forms after an action.
  const v = state.values;
  return (
    <form action={action} className="stack-form">
      {initial ? <input type="hidden" name="id" value={initial.id} /> : null}
      <fieldset className="panel">
        <legend>Niche</legend>
        <div className="field-grid">
          <label className="field">
            <span>Name</span>
            <input name="name" defaultValue={v?.name ?? initial?.name} required />
          </label>
          {initial ? null : (
            <label className="field">
              <span>Slug (optional)</span>
              <input name="slug" pattern="[a-z0-9-]*" placeholder="made from the name" defaultValue={v?.slug} />
            </label>
          )}
        </div>
        <label className="field">
          <span>Description</span>
          <textarea name="description" rows={2} defaultValue={v?.description ?? initial?.description} />
        </label>
        <label className="field">
          <span>Topics, one per line: Label: keyword, keyword. Add (title) after the label to match titles only.</span>
          <textarea
            name="topics"
            rows={10}
            defaultValue={v?.topics ?? initial?.topics}
            placeholder={"Wages and hours: wage*, overtime, FLSA\nEnforcement (title): penalt*, settle*"}
            className="mono"
          />
          <small>
            Keywords ignore case and hyphens. A trailing * matches any ending. Short all-caps words such as ICE match only in
            capitals.
          </small>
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
        {pending ? "Saving…" : initial ? "Save niche" : "Create niche"}
      </button>
    </form>
  );
}
