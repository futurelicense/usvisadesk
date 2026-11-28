"use client";

import { useActionState, useState } from "react";
import { submitSourceForm, type SourceFormState } from "@/app/actions/admin";
import type { Connector, SourceConfig } from "@/lib/catalog";

export interface SourceFormValues {
  id?: string;
  name: string;
  slug: string;
  connector: Connector;
  url: string;
  tier: "official" | "news";
  refreshMinutes: number;
  config: SourceConfig;
}

const EMPTY: SourceFormValues = { name: "", slug: "", connector: "rss", url: "", tier: "official", refreshMinutes: 60, config: {} };

export function SourceForm({ initial = EMPTY }: { initial?: SourceFormValues }) {
  const [state, action, pending] = useActionState<SourceFormState, FormData>(submitSourceForm, {});
  const [connector, setConnector] = useState<Connector>(initial.connector);
  const isNew = !initial.id;
  const c = initial.config;
  // After an action React resets the form to its default values, so the defaults come from
  // what was just submitted when there is one.
  const v = state.values;
  const text = (name: string, fallback: string | number | undefined) => (v ? (v[name] ?? "") : String(fallback ?? ""));
  const checked = (name: string, fallback: boolean | undefined) => (v ? v[name] === "on" : Boolean(fallback));

  return (
    <form action={action} className="stack-form">
      {initial.id ? <input type="hidden" name="id" value={initial.id} /> : null}
      <fieldset className="panel">
        <legend>Source</legend>
        <div className="field-grid">
          <label className="field">
            <span>Name</span>
            <input name="name" defaultValue={text("name", initial.name)} required />
          </label>
          <label className="field">
            <span>Slug (optional)</span>
            <input name="slug" defaultValue={text("slug", initial.slug)} placeholder="made from the name" pattern="[a-z0-9-]*" />
          </label>
          <label className="field">
            <span>Connector</span>
            <select name="connector" value={connector} onChange={(e) => setConnector(e.target.value as Connector)}>
              <option value="rss">RSS or Atom feed</option>
              <option value="federal_register">Federal Register</option>
              <option value="reference">Reference link (not fetched)</option>
            </select>
          </label>
          <label className="field">
            <span>Type</span>
            <select name="tier" defaultValue={text("tier", initial.tier)}>
              <option value="official">Official</option>
              <option value="news">News</option>
            </select>
          </label>
          <label className="field">
            <span>Refresh every (minutes)</span>
            <input name="refreshMinutes" type="number" min={5} max={10080} defaultValue={text("refreshMinutes", initial.refreshMinutes)} required />
          </label>
          <label className="field">
            <span>Always tag with topics (optional)</span>
            <input name="alwaysTopics" defaultValue={text("alwaysTopics", c.alwaysTopics?.join(", "))} placeholder="enforcement" />
          </label>
        </div>

        {connector === "federal_register" ? (
          <div className="field-grid">
            <label className="field">
              <span>Documents</span>
              <select name="frMode" defaultValue={text("frMode", c.mode ?? "documents")}>
                <option value="documents">Published documents</option>
                <option value="public_inspection">Public inspection (filed, not yet published)</option>
              </select>
            </label>
            <label className="field">
              <span>Agencies (Federal Register slugs, comma-separated)</span>
              <input name="agencies" defaultValue={text("agencies", c.agencies?.join(", "))} placeholder="labor-department, equal-employment-opportunity-commission" />
            </label>
            <label className="field">
              <span>Search term (optional; use | for OR)</span>
              <input name="term" defaultValue={text("term", c.term)} placeholder='visa | "green card"' />
            </label>
            <label className="field">
              <span>Items per refresh</span>
              <input name="perPage" type="number" min={1} max={100} defaultValue={text("perPage", c.perPage ?? 25)} />
            </label>
          </div>
        ) : (
          <>
            <label className="field">
              <span>{connector === "reference" ? "Page URL" : "Feed URL"}</span>
              <input name="url" type="url" defaultValue={text("url", initial.url)} required placeholder="https://" />
            </label>
            {connector === "rss" ? (
              <div className="inline-checks">
                <label className="inline-check">
                  <input type="checkbox" name="googleNews" defaultChecked={checked("googleNews", c.googleNews)} /> Google News search feed
                </label>
                <label className="inline-check">
                  <input type="checkbox" name="requireGovPublisher" defaultChecked={checked("requireGovPublisher", c.requireGovPublisher)} /> Only .gov
                  publishers (Google News)
                </label>
              </div>
            ) : null}
          </>
        )}
      </fieldset>

      {state.error ? (
        <p className="form-error" role="alert">
          {state.error}
        </p>
      ) : null}

      <div className="button-row">
        {connector !== "reference" ? (
          <button name="intent" value="preview" className="button-secondary" disabled={pending}>
            {pending ? "Working…" : "Preview recent items"}
          </button>
        ) : null}
        {isNew ? (
          <>
            <button name="intent" value="draft" className="button-secondary" disabled={pending}>
              Save as draft
            </button>
            <button name="intent" value="enable" className="button-primary" disabled={pending}>
              Save and enable
            </button>
          </>
        ) : (
          <button name="intent" value="save" className="button-primary" disabled={pending}>
            Save changes
          </button>
        )}
      </div>

      {state.preview ? (
        <section className="panel" aria-label="Preview">
          <h2 className="panel-title">Preview: {state.preview.length} recent items</h2>
          <ol className="preview-list">
            {state.preview.map((p) => (
              <li key={p.url + p.title}>
                <a href={p.url} target="_blank" rel="noopener noreferrer">
                  {p.title}
                </a>
                <span className="muted small">
                  {" "}
                  · {p.publisher} · {new Date(p.publishedAt).toLocaleDateString("en-US")}
                </span>
              </li>
            ))}
          </ol>
        </section>
      ) : null}
    </form>
  );
}
