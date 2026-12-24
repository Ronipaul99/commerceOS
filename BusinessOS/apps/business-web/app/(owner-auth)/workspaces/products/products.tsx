"use client";
import { Icon } from "../navigation/icons";

import workflow from "../navigation/workflows.module.css";
import { WorkspaceHeader, StepLink, useTaskShortcut } from "../navigation/workflows";
import { BarcodeLookup, TaskDialog, Panel, Toolbar, DataTable, StatusBadge, EmptyState } from "@businessos/ui-web";

import { NavigationContext, useNavigationGuard } from "../navigation/context";

import Link from "next/link";
import { useContext, useCallback, useEffect, useRef, useState } from "react";
import type { FormEvent } from "react";
import { ApiError, BusinessOSApiClient } from "@businessos/api-client";
import type { CatalogBarcodeMatch, CatalogSnapshot, ProductDetail, ProductPage, ProductStatus, ProductWrite } from "@businessos/api-contracts";
import { Pricing } from "./pricing";
import { Gallery } from "./gallery";
import { newVariant, VariantFields } from "./variant-fields";
import styles from "../workspace.module.css";
import local from "./products.module.css";

type Access = { workspaceContextVersion: number; csrfToken: string };
type View = { access: Access; taxonomy: CatalogSnapshot; page: ProductPage; workspace: string };
type Query = Parameters<BusinessOSApiClient["listCatalogProducts"]>[0];
const client = () => new BusinessOSApiClient(window.location.origin, () => "");
const states: ProductStatus[] = ["DRAFT", "ACTIVE", "ARCHIVED"];
const nameInput = "product-name";

function draftOf(product: ProductDetail, taxonomyRevision: number): ProductWrite {
  return {
    name: product.name, description: product.description, brand: product.brand, categoryId: product.categoryId,
    tags: product.tags, variants: product.variants, status: product.status, taxonomyRevision,
  };
}

function message(cause: unknown) {
  if (cause instanceof ApiError) {
    if (cause.status === 401) return "Sign in to open Products.";
    if (cause.status === 403) return "Your workspace access does not allow this action. Verify your session and try again.";
    if (cause.status === 404) return "This product or the product catalog is unavailable in this workspace.";
    if (cause.status === 409 && ["VERSION_CONFLICT", "CATALOG_TAXONOMY_CONFLICT"].includes(cause.envelope.code)) {
      return "The saved product, category rules, or workspace changed. Reload and review your changes.";
    }
    if (cause.status === 409 || cause.status === 422) return cause.envelope.message;
    if (cause.status === 429) return "Too many requests. Wait a moment before trying again.";
  }
  return "The request could not be confirmed. Try again.";
}

export function Products({ mediaEnabled, pricingEnabled }: { mediaEnabled: boolean; pricingEnabled: boolean }) {
  const [view, setView] = useState<View>();
  const [query, setQuery] = useState<Query>({});
  const [section, setSection] = useState("Details");
  const [variantIndex, setVariantIndex] = useState<number>();
  const [match, setMatch] = useState<Omit<CatalogBarcodeMatch, "product"> & { code: string }>();
  const [lookupError, setLookupError] = useState("");
  const [lookingUp, setLookingUp] = useState(false);
  const matchedRow = useRef<HTMLDivElement>(null);
  const [labels, setLabels] = useState<{ variantId: string; aliases: string[]; review: boolean }>();
  const [saved, setSaved] = useState<ProductDetail>();
  const [draft, setDraft] = useState<ProductWrite>();
  const [tags, setTags] = useState("");
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [status, setStatus] = useState("");
  const active = useRef<AbortController | undefined>(undefined);
  const retry = useRef<{ fingerprint: string; key: string } | undefined>(undefined);
  const pricePending = useRef(false);
  const mediaPending = useRef(false);
  const heading = useRef<HTMLHeadingElement>(null);
  const editorOpen = Boolean(draft);
  const currentId = saved?.id;

  function loadDraft(product: ProductDetail, revision: number) {
    setMatch(undefined);
    setVariantIndex(undefined);
    setSaved(product);
    setDraft(draftOf(product, revision));
    setTags(product.tags.join(", "));
  }

  const reload = useCallback(async () => {
    active.current?.abort();
    const controller = new AbortController();
    active.current = controller;
    const { signal } = controller;
    setView(undefined);
    setMatch(undefined);
    setLookupError("");
    setLookingUp(false);
    setLabels(undefined);
    setVariantIndex(undefined);
    setDraft(undefined);
    setSaved(undefined);
    setQuery({});
    setError("");
    setStatus("");
    setBusy(false);
    setLoading(true);
    retry.current = undefined;
    try {
      const api = client();
      const [workspaces, session] = await Promise.all([api.listWorkspaces({}, { signal }), api.getOwnerSession({ signal })]);
      if (signal.aborted) return;
      if (session.state !== "ACTIVE") { setError("Sign in to open Products."); return; }
      if (!workspaces.activeContext) { setError("Open a workspace before managing products."); return; }
      const access = { workspaceContextVersion: workspaces.activeContext.contextVersion, csrfToken: session.csrfToken };
      const options = { ...access, signal };
      const [page, taxonomy, workspace] = await Promise.all([
        api.listCatalogProducts({}, options), api.getCatalogTaxonomy(options), api.getCurrentWorkspace(options),
      ]);
      if (!signal.aborted) setView({ access, page, taxonomy, workspace: workspace.tenant.displayName });
    } catch (cause) {
      if (!signal.aborted) setError(message(cause));
    } finally {
      if (!signal.aborted) setLoading(false);
    }
  }, []);

  useEffect(() => {
    const update = () => { void reload(); };
    update();
    const channel = typeof BroadcastChannel === "undefined" ? undefined : new BroadcastChannel("businessos-workspace-context");
    channel?.addEventListener("message", update);
    return () => { active.current?.abort(); channel?.close(); };
  }, [reload]);

  useEffect(() => {
    if (!editorOpen) return;
    if (currentId) heading.current?.focus();
    else document.getElementById(nameInput)?.focus();
  }, [editorOpen, currentId]);

  useEffect(() => {
    if (match) matchedRow.current?.focus();
  }, [match]);

  const navigation = useContext(NavigationContext);
  useNavigationGuard(mayDiscard);
  function mayDiscard() {
    if (!draft) return true;
    const dirty = saved
      ? tags !== saved.tags.join(", ") || JSON.stringify(draft) !== JSON.stringify(draftOf(saved, draft.taxonomyRevision))
      : Boolean(draft.name || draft.brand || draft.description || tags || draft.variants.length > 1
        || draft.variants.some(variant => variant.sku || variant.label || variant.onePiece || variant.barcode || Object.keys(variant.attributes).length));
    if (pricePending.current && !window.confirm("Discard pending price changes?")) return false;
    if (mediaPending.current) return window.confirm("Leave with unsaved image or product changes? Check any pending upload when you return.");
    return !dirty || window.confirm("Discard unsaved product changes?");
  }

  async function run(operation: (view: View, signal: AbortSignal) => Promise<void>) {
    if (!view || busy) return;
    active.current?.abort();
    const controller = new AbortController();
    active.current = controller;
    setBusy(true);
    setError("");
    setStatus("");
    try { await operation(view, controller.signal); }
    catch (cause) { if (!controller.signal.aborted) setError(message(cause)); }
    finally { if (!controller.signal.aborted) setBusy(false); }
  }

  function clearLookup() {
    if (lookingUp) {
      active.current?.abort();
      setLookingUp(false);
      setBusy(false);
    }
    setMatch(undefined);
    setLookupError("");
  }

  function lookup(code: string) {
    if (!view || busy) return;
    setMatch(undefined);
    setLookupError("");
    setLookingUp(true);
    void run(async (current, signal) => {
      try {
        const result = await client().lookupCatalogBarcode({ code }, { ...current.access, signal });
        if (signal.aborted) return;
        const { product, ...selection } = result;
        if (!mayDiscard()) return;
        retry.current = undefined;
        loadDraft(product, current.taxonomy.revision);
        setSection("Variants");
        setMatch({ ...selection, code });
      } catch (cause) {
        if (signal.aborted) return;
        setLookupError(cause instanceof ApiError && cause.status === 404
          ? "No active variant matched. Check the full barcode or search by SKU."
          : message(cause));
      } finally {
        if (!signal.aborted) setLookingUp(false);
      }
    });
  }

  function reviewLabels(variantId: string) {
    if (!saved) return;
    void run(async (current, signal) => {
      const data = await client().getCatalogBarcodes(saved.id, { ...current.access, signal });
      if (signal.aborted) return;
      const row = data.variants.find(v => v.variantId === variantId);
      if (!row || data.version !== saved.version) {
        setError("The product changed. Reload before reviewing barcodes.");
        return;
      }
      setLabels(row);
    });
  }

  function saveLabels() {
    if (!labels || !saved) return;
    const body = { variantId: labels.variantId, aliases: labels.aliases.map(code => code.trim()).filter(Boolean) };
    void run(async (current, signal) => {
      const fingerprint = JSON.stringify([saved.id, saved.version, body]);
      if (retry.current?.fingerprint !== fingerprint) retry.current = { fingerprint, key: crypto.randomUUID() };
      const result = await client().updateCatalogBarcodes(saved.id, body, {
        ...current.access, signal, idempotencyKey: retry.current.key, ifMatch: '"' + saved.version + '"',
      });
      if (signal.aborted) return;
      retry.current = undefined;
      setMatch(undefined);
      setSaved({ ...saved, version: result.version });
      setLabels(undefined);
      setStatus("Alternate barcodes saved.");
    });
  }

  function filter(event: FormEvent<HTMLFormElement>) {
    clearLookup();
    event.preventDefault();
    const values = new FormData(event.currentTarget);
    const next: Query = {
      q: String(values.get("q") ?? "").trim() || undefined, tag: String(values.get("tag") ?? "").trim() || undefined,
      status: (values.get("status") || undefined) as ProductStatus | undefined,
      categoryId: String(values.get("categoryId") || "") || undefined,
    };
    void run(async (current, signal) => {
      const page = await client().listCatalogProducts(next, { ...current.access, signal });
      if (!signal.aborted) { setQuery(next); setView({ ...current, page }); }
    });
  }

  function newProduct() {
    if (!view || !mayDiscard()) return;
    clearLookup();
    setSaved(undefined);
    setTags(""); setSection("Details"); setVariantIndex(undefined);
    setError("");
    setStatus("");
    retry.current = undefined;
    setDraft({ name: "", categoryId: view.taxonomy.categories[0]?.id ?? "", brand: null, description: null,
      tags: [], status: "DRAFT", taxonomyRevision: view.taxonomy.revision, variants: [newVariant()] });
  }

  function open(id: string) {
    if (id === saved?.id || !mayDiscard()) return;
    void run(async (current, signal) => {
      const product = await client().getCatalogProduct(id, { ...current.access, signal });
      if (!signal.aborted) { retry.current = undefined; setSection("Details"); loadDraft(product, current.taxonomy.revision); }
    });
  }

  function write(next: ProductStatus) {
    if (next === "ARCHIVED" && pricePending.current) {
      setError("Save or cancel your price changes before archiving.");
      return;
    }
    if (next === "ARCHIVED" && mediaPending.current) {
      setError("Save or discard pending image changes before archiving.");
      return;
    }
    if (!draft || (next === "ARCHIVED" && (!saved || !window.confirm("Archive this product and its variants? The saved records and SKU codes will be retained.")))) return;
    const body: ProductWrite = next === "ARCHIVED" && saved ? { ...draftOf(saved, draft.taxonomyRevision), status: next } : {
      ...draft, status: next, tags: tags.split(",").map(tag => tag.trim()).filter(Boolean),
      variants: next === "ACTIVE" && draft.status === "DRAFT"
        ? draft.variants.map(variant => ({ ...variant, status: "ACTIVE" })) : draft.variants,
    };
    void run(async (current, signal) => {
      const api = client();
      const options = { ...current.access, signal };
      const fingerprint = JSON.stringify([saved?.id, saved?.version, body]);
      if (retry.current?.fingerprint !== fingerprint) retry.current = { fingerprint, key: crypto.randomUUID() };
      const writeOptions = { ...options, idempotencyKey: retry.current.key };
      const result = saved
        ? await api.updateCatalogProduct(saved.id, body, { ...writeOptions, ifMatch: '"' + saved.version + '"' })
        : await api.createCatalogProduct(body, writeOptions);
      const [product, page] = await Promise.all([api.getCatalogProduct(result.id, options), api.listCatalogProducts(query, options)]);
      if (!signal.aborted) {
        retry.current = undefined;
        setView({ ...current, page });
        if (!saved) setSection("Variants");
        loadDraft(product, current.taxonomy.revision);
        setStatus(next === "ARCHIVED" ? "Product archived." : next === "ACTIVE" ? "Active product saved." : "Product draft saved.");
      }
    });
  }

  const categories = view?.taxonomy.categories ?? [];
  const category = categories.find(row => row.id === draft?.categoryId);
  const canEdit = view?.page.canEdit === true;
  const editable = canEdit && (!saved || saved.canEdit) && saved?.status !== "ARCHIVED";
  const creating = draft && !saved;
  useTaskShortcut("#new", canEdit && !!categories.length && !busy, newProduct);
  const close = () => {
    if (!mayDiscard()) return;
    clearLookup();
    setDraft(undefined); setSaved(undefined); setError(""); setStatus(""); setVariantIndex(undefined);
  };
  return <main className={styles.page} aria-labelledby="products-title">
    <WorkspaceHeader title={creating?"Add product":"Product Catalog"} titleId="products-title"
      description={creating?"Add a new item to your product catalog.":"Manage your products, variants, pricing and images in one place."}>
      {!draft && navigation?.allowed.has("imports") && <StepLink href="/workspaces/imports"><Icon name="upload" size={16}/>Import products</StepLink>}
      {creating && <><button disabled={busy} onClick={close}>Cancel</button>
        <button form="edit-product" type="submit" data-variant="primary"
          disabled={busy || !draft.name.trim() || !draft.categoryId || draft.variants.some(v=>!v.label.trim() || !v.sku.trim())}>Create product draft</button></>}
      {saved && <button type="button" disabled={busy} onClick={close}>Close product</button>}
      {!creating && canEdit && <button type="button" data-variant={draft ? "ghost" : "primary"} disabled={busy || !categories.length} onClick={newProduct}><Icon name="plus" size={18}/>Add product</button>}
    </WorkspaceHeader>
    {error && !labels && <p className={styles.notice} role="alert">{error}</p>}
    <div className={styles.notice} role="status">{loading ? "Loading products…" : status}</div>
    {!draft && view && <section aria-label="Loaded products" className={styles.summary}>
        <div>Products loaded<strong>{view.page.items.length}{view.page.nextCursor?"+":""}</strong></div>
        {states.map(state=><div key={state} className={local.status}>{state.toLowerCase()}<strong>{view.page.items.filter(p=>p.status===state).length}</strong></div>)}
      </section>}
      <div className={styles.grid+" "+styles.inspector} data-create={!!creating}>
      {!creating && <Panel className={styles.panel} aria-labelledby="product-list">
        <Toolbar>
          <h2 id="product-list">Product list</h2>
          {view && <button type="button" disabled={busy} onClick={() => { if (mayDiscard()) void reload(); }}>Reload products</button>}

        </Toolbar>
        {view && <>
          {!canEdit && <p>Read-only access. <Link href="/account">Verify with a passkey</Link> to manage products.</p>}
          {!categories.length && canEdit && <p><Link href="/workspaces/catalog">Create a catalog category</Link> before adding a product.</p>}
          <form onSubmit={filter}>
            <fieldset className={local.fields} disabled={busy}>
              <div className={local.search}>
                <label>Find by product, variant or SKU
                  <input type="text" name="q" maxLength={120} placeholder="Search by name, variant or SKU" />
                </label>
                <button type="submit" data-variant="ghost">Search products</button>
              </div>
              <details><summary>Filters</summary><div className={styles.form}>
                <label>Tag <input name="tag" maxLength={40} /></label>
                <div className={local.field}><label htmlFor="product-status-filter">Product status</label>
                  <select id="product-status-filter" name="status"><option value="">All statuses</option>
                    {states.map(state => <option key={state} value={state}>{state.toLowerCase()}</option>)}</select></div>
                <div className={local.field}><label htmlFor="product-category-filter">Filter category</label>
                  <select id="product-category-filter" name="categoryId"><option value="">All categories</option>
                    {categories.map(item => <option key={item.id} value={item.id}>{item.label}</option>)}</select></div>
              </div></details>
            </fieldset>
          </form>
          <BarcodeLookup className={local.search} disabled={busy && !lookingUp} pending={lookingUp}
            error={lookupError} onChange={clearLookup} onLookup={lookup} />
          {match && <strong>Text search results</strong>}
          {draft && view.page.items.length ? <div className={local.matches}>
            {view.page.items.map(product=>
              <button key={product.id} type="button" data-variant="ghost" disabled={busy}
                aria-pressed={saved?.id === product.id} aria-label={"Open " + product.name} onClick={() => open(product.id)}>
                <span>{product.name}<small>{categories.find(c=>c.id===product.categoryId)?.label ?? "Unavailable"}</small></span>
                <StatusBadge tone={product.status==="ACTIVE"?"success":"neutral"}>{product.status.toLowerCase()}</StatusBadge>
              </button>)}
          </div> :
          view.page.items.length ? <DataTable label="Products" rows={view.page.items} rowKey={product => product.id}
            columns={[
              { name: "Product", render: product => <strong>{product.name}</strong> },
              { name: "Category", render: product => categories.find(c => c.id === product.categoryId)?.label ?? "Unavailable" },
              { name: "Brand", render: product => product.brand || "Unset" },
              { name: "Status", render: product => <StatusBadge tone={product.status === "ACTIVE" ? "success" : "neutral"}>
                {product.status.toLowerCase()}</StatusBadge> },
              { name: "Details", numeric: true, render: product => <button type="button" data-variant="ghost" disabled={busy}
                aria-label={"Open " + product.name} aria-pressed={saved?.id === product.id} onClick={() => open(product.id)}>Open</button> },
            ]} /> : <EmptyState title="No products match this view.">Check your filters or search by SKU.</EmptyState>}
          {view.page.nextCursor && <button type="button" disabled={busy} onClick={() => void run(async (current, signal) => {
            const page = await client().listCatalogProducts({ ...query, cursor: current.page.nextCursor ?? undefined }, { ...current.access, signal });
            if (!signal.aborted) setView({ ...current, page: { ...page, items: [...current.page.items, ...page.items] } });
          })}>Load more products</button>}
        </>}
        {!view && !loading && <button type="button" onClick={() => void reload()}>Retry loading products</button>}
      </Panel>}
      {draft && <Panel className={styles.panel + (creating?" "+local.create:"")} aria-labelledby="product-editor">
        <Toolbar>
          <h2 id="product-editor" ref={heading} tabIndex={-1}>{saved ? saved.name : "New product"}</h2>
          <StatusBadge tone={draft.status === "ACTIVE" ? "success" : "neutral"}>{draft.status}</StatusBadge>
        </Toolbar>
        {saved && <div className={styles.tabs} aria-label="Product sections">
          {["Details","Variants",...(pricingEnabled?["Pricing"]:[]),...(mediaEnabled?["Images"]:[])].map(tab=>
            <button key={tab} type="button" aria-pressed={section===tab} onClick={()=>{ if (tab !== "Variants") setMatch(undefined); setSection(tab); }}>{tab}</button>)}
        </div>}
        {view && saved?.status === "ACTIVE" && navigation?.allowed.has("inventory") &&
          <div className={workflow.variants}>{saved.variants.filter(v => v.status === "ACTIVE").map(v =>
            <StepLink key={v.id} href={"/workspaces/inventory?variant=" + v.id + "&revision=" + view.access.workspaceContextVersion}>
              Stock for {v.sku}
            </StepLink>)}</div>}
        <div hidden={!!saved && !["Details","Variants"].includes(section)}>
        <form id="edit-product" className={styles.form+" "+local.editor} onSubmit={event => {
          event.preventDefault();
          const submit = (event.nativeEvent as SubmitEvent).submitter;
          write(submit?.getAttribute("value") === "activate" ? "ACTIVE" : draft.status);
        }}>
          <fieldset className={local.fields} disabled={busy || !editable}>
            <div hidden={!!saved && section!=="Details"}>
              <div className={local.productInfo}><div><h3>Product information</h3><p>The name and category identify your product.</p></div><div className={styles.form}>
            <label>Product name <input id={nameInput} required maxLength={120} value={draft.name}
              onChange={event => setDraft({ ...draft, name: event.target.value })} /></label>
            <div className={local.field}><label htmlFor="edit-product-category">Category</label>
              <select id="edit-product-category" required value={draft.categoryId} onChange={event => {
                const categoryId = event.target.value;
                const keys = new Set(categories.find(item => item.id === categoryId)?.attributes.map(attribute => attribute.key));
                setDraft({ ...draft, categoryId, variants: draft.variants.map(item => item.status === "ARCHIVED" ? item : {
                  ...item, attributes: Object.fromEntries(Object.entries(item.attributes).filter(([key]) => keys.has(key))),
                }) });
              }}>
                {categories.map(item => <option key={item.id} value={item.id}>{item.label}</option>)}
              </select>
            </div>
            <details><summary>Product details</summary><div className={styles.form}>
              <label>Brand (optional) <input maxLength={80} value={draft.brand ?? ""}
                onChange={event => setDraft({ ...draft, brand: event.target.value || null })} /></label>
              <label>Description (optional) <input maxLength={1000} value={draft.description ?? ""}
                onChange={event => setDraft({ ...draft, description: event.target.value || null })} /></label>
              <label>Tags, separated by commas <input value={tags} maxLength={500} onChange={event => setTags(event.target.value)} /></label>
            </div></details>
              </div></div>
            </div>
            {creating && <h3>First variant</h3>}
            {saved && section==="Variants" && <DataTable label="Variants" rows={draft.variants} rowKey={v=>v.id} columns={[
              {name:"Variant",render:v=>match?.variantId === v.id
                ? <div className={local.matched} tabIndex={-1} ref={matchedRow} role="group"
                    aria-label={"Barcode match: " + v.label + " · " + v.sku}>
                    <StatusBadge tone="success">Barcode match</StatusBadge>
                    <strong>{v.label}</strong>
                    {Object.entries(v.attributes).map(([key, value]) =>
                      <small key={key}>{category?.attributes.find(a => a.key === key)?.label ?? key} · {String(value)}</small>)}
                  </div>
                : <strong>{v.label}</strong>},{name:"SKU",render:v=>v.sku},
              {name:"Barcode", render:v=><div className={local.code}>
                {match?.variantId === v.id ? <>
                  <strong>{match.kind === "ALIAS" ? match.code : v.barcode}</strong>
                  <small>{match.kind === "ALIAS" ? "Alternate" : "Primary"} · {match.source === "INTERNAL"
                    ? "Internal" : match.source === "LEGACY" ? "Existing" : "Manufacturer"}</small>
                  {match.kind === "ALIAS" && <span>Primary · {v.barcode || "Unassigned"}</span>}
                </> : v.barcode || "Unassigned"}
                {v.status !== "ARCHIVED" && saved.variants.some(row=>row.id===v.id) &&
                  <button type="button" data-variant="ghost" aria-label={"Review barcodes for " + v.sku}
                    onClick={()=>reviewLabels(v.id)}>Review codes</button>}
              </div>},
              {name:"Status",render:v=><StatusBadge tone={v.status==="ACTIVE"?"success":"neutral"}>{v.status}</StatusBadge>},
              {name:"Action",render:v=><button type="button" data-variant="ghost" onClick={()=>setVariantIndex(draft.variants.indexOf(v))}>Edit variant</button>},
            ]}/>}
            {creating && draft.variants.map((variant, index) => <VariantFields key={variant.id} item={variant} editing={editable}
              productStatus={draft.status} savedStatus={undefined}
              attributes={category?.attributes ?? []} index={index}
              update={item => setDraft({ ...draft, variants: draft.variants.map(row => row.id === item.id ? item : row) })}
              remove={() => setDraft({ ...draft, variants: draft.variants.filter(row => row.id !== variant.id) })} />)}
            {(!saved || section==="Variants") && <button type="button" data-variant={saved?"primary":"ghost"} disabled={draft.variants.length >= 32}
              onClick={() => { if (saved) setVariantIndex(draft.variants.length);
                else setDraft({ ...draft, variants: [...draft.variants, newVariant()] }); }}>Add variant</button>}
            {creating && <p>Set selling prices and add images after creating the product.</p>}
          </fieldset>
          {saved && <div className={local.saveBar}>
            {editable && <>
              <button type="submit" data-variant="primary" disabled={busy}>{draft.status === "DRAFT" ? "Save draft" : "Save changes"}</button>
              {saved?.status === "DRAFT" && <button type="submit" value="activate" disabled={busy}>Activate product</button>}

            </>}
          </div>}
        </form>
        </div>
        {labels && saved && <TaskDialog title="Review barcodes" busy={busy} onDismiss={() => { if (!busy) { setLabels(undefined); setError(""); } }}>
          <form className={styles.form} onSubmit={e => { e.preventDefault(); saveLabels(); }}>
            {saved.variants.filter(v => v.id === labels.variantId).map(v =>
              <div className={local.code} key={v.id}><strong>{v.label} · {v.sku}</strong>
                <span>Saved barcode · {v.barcode ?? "Unassigned"}</span>
                {labels.review && <p role="alert">This existing code conflicts with another code or uses an unsupported format. Check the label and correct it in Edit variant.</p>}
              </div>)}
            <label>Alternate manufacturer codes
              <textarea data-initial-focus value={labels.aliases.join("\n")} rows={5} disabled={busy} spellCheck={false}
                onChange={e=>setLabels({...labels, aliases:e.target.value.split("\n")})} />
            </label>
            <p>Enter up to eight codes, one per line. Check them against this variant. Removed codes stay reserved.</p>
            {error && <p role="alert">{error}</p>}
            <div className="ads-task-actions">
              <button type="button" disabled={busy} onClick={()=>{setLabels(undefined); setError("");}}>Cancel</button>
              <button type="submit" disabled={busy || !editable} data-variant="primary">{busy ? "Saving…" : "Save alternate codes"}</button>
            </div>
          </form>
        </TaskDialog>}
        {variantIndex!==undefined && saved && <VariantEditor index={variantIndex} draft={draft} saved={saved} editable={editable}
          attributes={category?.attributes ?? []} close={()=>setVariantIndex(undefined)} update={variants=>{setMatch(undefined);setDraft({...draft,variants});setVariantIndex(undefined);}}/>}
        <div hidden={section!=="Pricing"}>
        {pricingEnabled && saved && view && <Pricing key={saved.id} product={saved} access={view.access} pending={pricePending} />}
        </div><div hidden={section!=="Images"}>
        {mediaEnabled && saved && view && <Gallery key={saved.id + (saved.status === "ARCHIVED")} product={saved.id} pending={mediaPending}
          access={view.access} editable={editable} />}
        </div>
        {editable && saved?.status === "ACTIVE" && <div className={local.archive}>
          <span>Product lifecycle</span>
          <button type="button" disabled={busy} onClick={() => write("ARCHIVED")}>Archive product</button>
        </div>}
      </Panel>}
    </div>
  </main>;
}

function VariantEditor({index,draft,saved,editable,attributes,close,update}: {
  index:number;draft:ProductWrite;saved:ProductDetail;editable:boolean;
  attributes:CatalogSnapshot["categories"][number]["attributes"];close:()=>void;update:(variants:ProductWrite["variants"])=>void;
}) {
  const [item,setItem]=useState(()=>draft.variants[index] ?? newVariant());
  const adding=index===draft.variants.length;
  return <TaskDialog drawer title={adding?"Add variant":"Edit variant"} onDismiss={close}>
    <strong>{draft.name}</strong>
    <form className={styles.form} onSubmit={e=>{e.preventDefault();if(editable) update(adding?[...draft.variants,item]:draft.variants.map((v,i)=>i===index?item:v));}}>
      <VariantFields item={item} index={index} editing={editable} attributes={attributes} productStatus={draft.status}
        savedStatus={saved.variants.find(v=>v.id===item.id)?.status} update={setItem}
        remove={()=>adding?close():update(draft.variants.filter(v=>v.id!==item.id))}/>
      <p>Save the product to apply changes to the catalog.</p>
      <div className="ads-task-actions"><button type="button" onClick={close}>Cancel</button>
        <button type="submit" data-variant="primary" disabled={!editable}>{adding?"Add variant":"Apply changes"}</button></div>
    </form>
  </TaskDialog>;
}
