"use client";
import { Icon } from "../navigation/icons";

import { WorkspaceHeader } from "../navigation/workflows";
import { DataTable, Panel, StatusBadge } from "@businessos/ui-web";

import { useNavigationGuard } from "../navigation/context";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import type { FormEvent } from "react";
import { ApiError, BusinessOSApiClient } from "@businessos/api-client";
import type { CatalogCategory, CatalogPreset, CatalogSnapshot } from "@businessos/api-contracts";
import { AttributeFields, emptyAttribute, Translations } from "./attribute-fields";
import styles from "../workspace.module.css";
import local from "./taxonomy.module.css";

type View = { snapshot: CatalogSnapshot; workspaceContextVersion: number; csrfToken: string; workspace: string };
const api = () => new BusinessOSApiClient(window.location.origin, () => "");
const blank = (): CatalogCategory => ({ id: crypto.randomUUID(), slug: "", label: "", parentId: null, translations: [], attributes: [] });

function description(error: unknown) {
  if (error instanceof ApiError) {
    if (error.status === 401) return "Sign in to open catalog categories.";
    if (error.status === 403) return "Your current access does not allow this action. Check your workspace and session verification.";
    if (error.status === 404) return "Catalog categories are unavailable in this workspace.";
    if (error.status === 409) return "The catalog or your workspace selection changed. Reload the published catalog before saving.";
    if (error.status === 413) return "The taxonomy is too large. Reduce optional translations or presets.";
    if (error.status === 422) return error.envelope.message;
    if (error.status === 429) return "Too many requests. Wait a moment and try again.";
  }
  return "The request could not be confirmed. Try again.";
}

function categoryName(category: CatalogCategory, categories: CatalogCategory[]) {
  const names = [category.label];
  let id = category.parentId;
  while (id && names.length < 8) {
    const parent = categories.find(row => row.id === id);
    if (!parent) break;
    names.unshift(parent.label);
    id = parent.parentId;
  }
  return names.join(" / ");
}

export function CatalogTaxonomy() {
  const [view, setView] = useState<View>();
  const [draft, setDraft] = useState<CatalogCategory>();
  const [presets, setPresets] = useState<CatalogPreset[]>([]);
  const [presetName, setPresetName] = useState("");
  const [presetId, setPresetId] = useState("");
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [status, setStatus] = useState("");
  const [confirmReload, setConfirmReload] = useState(false);
  const current = useRef<View | undefined>(undefined);
  const read = useRef<AbortController | undefined>(undefined);
  const action = useRef<AbortController | undefined>(undefined);
  const receipt = useRef<{ fingerprint: string; key: string } | undefined>(undefined);
  const editor = useRef<HTMLHeadingElement>(null);
  const categories = view?.snapshot.categories ?? [];

  const install = useCallback((next: View | undefined, selected?: string) => {
    current.current = next;
    setView(next);
    setPresets(next?.snapshot.presets ?? []);
    setDraft(next?.snapshot.categories.find(category => category.id === selected));
    setPresetName("");
    setPresetId("");
    setConfirmReload(false);
    receipt.current = undefined;
  }, []);

  const reload = useCallback(async (force: boolean) => {
    read.current?.abort();
    const controller = new AbortController();
    read.current = controller;
    const { signal } = controller;
    if (force) {
      action.current?.abort();
      install(undefined);
      setLoading(true);
      setBusy(false);
      setError("");
      setStatus("");
    }
    try {
      const client = api();
      const page = await client.listWorkspaces({}, { signal });
      const selected = page.activeContext;
      if (!selected) {
        install(undefined);
        setError("Select a workspace to open catalog categories.");
        return;
      }
      const session = await client.getOwnerSession({ signal });
      if (session.state !== "ACTIVE") {
        install(undefined);
        setError("Sign in to open catalog categories.");
        return;
      }
      if (signal.aborted) return;
      const active = current.current;
      if (!force && active?.workspaceContextVersion === selected.contextVersion && active.csrfToken === session.csrfToken) return;
      action.current?.abort();
      setBusy(false);
      install(undefined);
      setLoading(true);
      setError("");
      setStatus("");
      const options = { signal, workspaceContextVersion: selected.contextVersion };
      const [workspace, snapshot] = await Promise.all([client.getCurrentWorkspace(options), client.getCatalogTaxonomy(options)]);
      if (!signal.aborted) install({ ...options, snapshot, workspace: workspace.tenant.displayName, csrfToken: session.csrfToken });
    } catch (cause) {
      if (!signal.aborted) {
        action.current?.abort();
        setBusy(false);
        install(undefined);
        setError(description(cause));
      }
    } finally {
      if (!signal.aborted) setLoading(false);
    }
  }, [install]);

  useEffect(() => {
    const refresh = () => { void reload(false); };
    refresh();
    const channel = typeof BroadcastChannel === "undefined" ? undefined : new BroadcastChannel("businessos-workspace-context");
    channel?.addEventListener("message", refresh);
    window.addEventListener("focus", refresh);
    return () => {
      read.current?.abort();
      action.current?.abort();
      channel?.close();
      window.removeEventListener("focus", refresh);
    };
  }, [reload]);

  useEffect(() => { if (draft?.id) editor.current?.focus(); }, [draft?.id]);

  function hasUnsavedChanges() {
    if (!view?.snapshot.canEdit || !draft) return false;
    const published = view.snapshot.categories.find(category => category.id === draft.id);
    const categoryChanged = published
      ? draft !== published && JSON.stringify(draft) !== JSON.stringify(published)
      : Boolean(draft.label || draft.slug || draft.parentId || draft.translations.length || draft.attributes.length);
    return categoryChanged || Boolean(presetName.trim())
      || (presets !== view.snapshot.presets && JSON.stringify(presets) !== JSON.stringify(view.snapshot.presets));
  }

  useNavigationGuard(confirmDiscard);
  function confirmDiscard() {
    return !hasUnsavedChanges() || window.confirm("Discard unsaved catalog changes?");
  }

  function open(category?: CatalogCategory) {
    if (category && category.id === draft?.id) return;
    if (!confirmDiscard()) return;
    setDraft(category);
    setPresetName("");
    setPresetId("");
    setPresets(view?.snapshot.presets ?? []);
    setError("");
    setStatus("");
    setConfirmReload(false);
  }

  async function run(operation: (active: View, signal: AbortSignal) => Promise<void>) {
    if (!view || busy) return;
    action.current?.abort();
    const controller = new AbortController();
    action.current = controller;
    setBusy(true);
    setError("");
    setStatus("");
    try { await operation(view, controller.signal); }
    catch (cause) { if (!controller.signal.aborted) setError(description(cause)); }
    finally { if (!controller.signal.aborted) setBusy(false); }
  }

  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!draft) return;
    const snapshot = draft;
    void run(async (active, signal) => {
      const existing = active.snapshot.categories;
      const body = {
        categories: existing.some(category => category.id === snapshot.id)
          ? existing.map(category => category.id === snapshot.id ? snapshot : category) : [...existing, snapshot],
        presets,
      };
      const ifMatch = '"' + active.snapshot.revision + '"';
      const fingerprint = JSON.stringify([active.workspaceContextVersion, ifMatch, body]);
      if (receipt.current?.fingerprint !== fingerprint) receipt.current = { fingerprint, key: crypto.randomUUID() };
      const client = api();
      const options = { signal, workspaceContextVersion: active.workspaceContextVersion };
      await client.saveCatalogTaxonomy(body, { ...options, csrfToken: active.csrfToken, ifMatch, idempotencyKey: receipt.current.key });
      const published = await client.getCatalogTaxonomy(options);
      if (!signal.aborted) {
        install({ ...active, snapshot: published }, snapshot.id);
        setStatus("Catalog changes saved.");
      }
    });
  }

  function download() {
    void run(async (active, signal) => {
      const file = await api().exportCatalogTaxonomy({ signal, workspaceContextVersion: active.workspaceContextVersion });
      if (signal.aborted) return;
      const url = URL.createObjectURL(new Blob([JSON.stringify(file, null, 2) + "\n"], { type: "application/json" }));
      const link = document.createElement("a");
      link.href = url;
      link.download = "catalog-taxonomy.json";
      link.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      setStatus("Catalog export downloaded.");
    });
  }

  function applyPreset() {
    const selected = presets.find(item => item.id === presetId);
    if (!selected || !draft) return;
    const additions = selected.attributes.filter(item => !draft.attributes.some(attribute => attribute.key === item.key));
    if (draft.attributes.length + additions.length > 12) {
      setError("Remove an attribute before adding this preset. A category can have up to 12 attributes.");
      return;
    }
    setDraft({ ...draft, attributes: [...draft.attributes, ...additions] });
    setError("");
    setStatus(additions.length ? "Preset attributes added to the draft." : "The draft already has these attribute codes.");
  }

  function makePreset() {
    if (!draft || !presetName.trim()) return;
    setPresets([...presets, { id: crypto.randomUUID(), label: presetName.trim(), attributes: draft.attributes }]);
    setPresetName("");
    setStatus("Preset added to the draft. Save catalog changes to publish it.");
  }

  const canEdit = view?.snapshot.canEdit === true;
  const saved = categories.some(category => category.id === draft?.id);
  return <main className={styles.page} aria-labelledby="catalog-title">
    <WorkspaceHeader title="Catalog categories" titleId="catalog-title">
      <Link href="/workspaces" onNavigate={event => { if (!confirmDiscard()) event.preventDefault(); }}>Back to workspaces</Link>
      {canEdit && <button data-variant="primary" type="button" disabled={busy || categories.length >= 60} onClick={() => open(blank())}><Icon name="plus" size={18}/>Add category</button>}
    </WorkspaceHeader>
    {error && <p className={styles.notice} role="alert">{error}</p>}
    <div className={styles.notice} role="status">{loading ? "Loading catalog categories…" : status}</div>
    <div className={styles.grid+" "+styles.inspector}>
      <Panel className={styles.panel} aria-labelledby="categories">
        <h2 id="categories">Categories</h2>
        {view && !canEdit && <p>Read-only access. <Link href="/account">Verify with a passkey</Link> to edit catalog categories.</p>}
        {view && (categories.length ? <DataTable label="Category directory" rows={categories} rowKey={row => row.id}
          columns={[
            { name: "Category path", render: row => categoryName(row, categories) },
            { name: "Attributes", render: row => <StatusBadge>{row.attributes.length}</StatusBadge> },
            { name: "Details", numeric: true, render: row =>
              <button type="button" data-variant="ghost" aria-pressed={draft?.id === row.id} disabled={busy} onClick={() => open(row)}>
                {canEdit ? "Edit " : "View "}{row.label}
              </button> },
          ]} /> : <p>No categories yet. Add one to organize stock-tracked products.</p>)}
        <div className={local.row}>

          {view && <button type="button" disabled={busy} onClick={download}>Export taxonomy</button>}
          {!loading && <button type="button" disabled={busy} onClick={() => {
            if (hasUnsavedChanges()) setConfirmReload(true);
            else void reload(true);
          }}>Reload catalog</button>}
        </div>
        {confirmReload && <div className={styles.form}>
          <p>Reloading discards unsaved changes.</p>
          <div className={local.row}>
            <button type="button" onClick={() => void reload(true)}>Discard changes and reload</button>
            <button type="button" onClick={() => setConfirmReload(false)}>Keep editing</button>
          </div>
        </div>}
      </Panel>
      {draft && <Panel className={styles.panel} aria-labelledby="category-editor">
        <h2 id="category-editor" ref={editor} tabIndex={-1}>{canEdit ? saved ? "Edit category" : "New category" : draft.label}</h2>
        <form className={styles.form} onSubmit={save} onInvalidCapture={event => {
          let container = event.target instanceof HTMLElement ? event.target.closest("details") : null;
          while (container) {
            container.open = true;
            container = container.parentElement?.closest("details") ?? null;
          }
        }}>
          <fieldset className={local.fields} disabled={busy || !canEdit}>
            <label>Category name <input required maxLength={120} value={draft.label}
              onChange={event => setDraft({ ...draft, label: event.target.value })} /></label>
            <label>Category code <input required maxLength={64} pattern="[a-z0-9]+(?:-[a-z0-9]+)*" value={draft.slug} aria-describedby="category-code-help"
              onChange={event => setDraft({ ...draft, slug: event.target.value })} /></label>
            <p id="category-code-help" className={local.muted}>Use lowercase letters, numbers and hyphens.</p>
            <div className={local.field}><label htmlFor="category-parent">Parent category</label>
              <select id="category-parent" value={draft.parentId ?? ""} onChange={event => setDraft({ ...draft, parentId: event.target.value || null })}>
              <option value="">No parent</option>
              {categories.filter(category => category.id !== draft.id).map(category => <option key={category.id} value={category.id}>
                {categoryName(category, categories)}
              </option>)}
              </select>
            </div>
            <details className={local.section}>
              <summary>Attributes, translations and presets</summary>
              <div className={styles.form}>
                <Translations name="Category" values={draft.translations} update={translations => setDraft({ ...draft, translations })} />
                {draft.attributes.map((row, index) => <AttributeFields key={index} row={row} index={index}
                  update={value => setDraft({ ...draft, attributes: draft.attributes.map((item, i) => i === index ? value : item) })}
                  remove={() => setDraft({ ...draft, attributes: draft.attributes.filter((_, i) => i !== index) })} />)}
                <button type="button" disabled={draft.attributes.length >= 12} onClick={() =>
                  setDraft({ ...draft, attributes: [...draft.attributes, emptyAttribute()] })}>Add attribute</button>
                <fieldset className={local.fields}>
                  <legend>Presets</legend>
                  {presets.length > 0 && <div className={styles.form}>
                    <div className={local.field}><label htmlFor="category-preset">Existing preset</label>
                      <select id="category-preset" value={presetId} onChange={event => setPresetId(event.target.value)}>
                      <option value="">Choose a preset</option>
                      {presets.map(item => <option key={item.id} value={item.id}>{item.label}</option>)}
                      </select>
                    </div>
                    <div className={local.row}>
                      <button type="button" disabled={!presetId} onClick={applyPreset}>Add preset attributes</button>
                      <button type="button" disabled={!presetId} onClick={() => {
                        setPresets(presets.filter(item => item.id !== presetId));
                        setPresetId("");
                        setStatus("Preset removed from the draft. Save catalog changes to publish it.");
                      }}>Remove selected preset</button>
                    </div>
                  </div>}
                  {!presets.length && <p className={local.muted}>Save an attribute set as an optional preset to reuse it.</p>}
                  <label>New preset name <input maxLength={120} value={presetName} onChange={event => setPresetName(event.target.value)} /></label>
                  <button type="button" disabled={!presetName.trim() || !draft.attributes.length || presets.length >= 20}
                    onClick={makePreset}>Save attributes as preset</button>
                </fieldset>
              </div>
            </details>
          </fieldset>
          <div className={local.row}>
            {canEdit && <button type="submit" data-variant="primary" disabled={busy}>{busy ? "Please wait…" : "Save catalog changes"}</button>}
            <button type="button" disabled={busy} onClick={() => open()}>{canEdit ? "Cancel edit" : "Close category"}</button>
          </div>
        </form>
      </Panel>}
    </div>
  </main>;
}
