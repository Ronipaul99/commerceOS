"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { ApiError, BusinessOSApiClient } from "@businessos/api-client";
import type { ProductMediaEntry, ProductMediaPage } from "@businessos/api-contracts";
import styles from "../workspace.module.css";
import local from "./products.module.css";

type Props = {
  product: string;
  pending: { current: boolean };
  access: { workspaceContextVersion: number; csrfToken: string };
  editable: boolean;
};
const client = () => new BusinessOSApiClient(window.location.origin, () => "");

function problem(error: unknown) {
  if (error instanceof ApiError) {
    if (error.status === 422) return error.envelope.message;
    if (error.status === 409) return "The product or images changed. Reload and check the saved order.";
    if ([401, 403, 404].includes(error.status)) return "Image access is unavailable. Check your workspace and session.";
    if (error.status === 429) return "Please wait before trying again.";
  }
  return "Could not confirm the images. Retry or reload to check what was saved.";
}

function Preview({ access, product, item }: Pick<Props, "access" | "product"> & { item: ProductMediaEntry }) {
  const [source, setSource] = useState<string>();
  useEffect(() => {
    const controller = new AbortController();
    let url: string | undefined;
    void client().downloadProductMedia(product, item.id, { grant: item.grant }, { ...access, signal: controller.signal })
      .then(data => {
        if (controller.signal.aborted) return;
        url = URL.createObjectURL(new Blob([data], { type: "image/webp" }));
        setSource(url);
      }).catch(() => { if (!controller.signal.aborted) setSource(""); });
    return () => { controller.abort(); if (url) URL.revokeObjectURL(url); };
  }, [access, item.grant, item.id, product]);
  return source ? <img className={local.preview} src={source} alt={item.alt} width={120} height={90} />
    : <span>{source === "" ? "Preview unavailable. Reload images." : "Loading preview…"}</span>;
}

export function Gallery({ access, product, editable, pending }: Props) {
  const [page, setPage] = useState<ProductMediaPage>();
  const [items, setItems] = useState<ProductMediaEntry[]>([]);
  const [file, setFile] = useState<File>();
  const [alt, setAlt] = useState("");
  const [message, setMessage] = useState("Loading images…");
  const [error, setError] = useState("");
  const [uploading, setUploading] = useState(false);
  const [busy, setBusy] = useState(true);
  const uploadKey = useRef("");
  const saveKey = useRef("");
  const active = useRef<AbortController | undefined>(undefined);
  const input = useRef<HTMLInputElement>(null);
  const dirty = page && page.items !== items;

  useEffect(() => {
    pending.current = Boolean(file || dirty);
    return () => { pending.current = false; };
  }, [file, dirty, pending]);

  const run = useCallback(async (progress: string, work?: (signal: AbortSignal) => Promise<string>) => {
    active.current?.abort();
    const controller = new AbortController();
    const { signal } = controller;
    active.current = controller;
    setBusy(true);
    setError("");
    setMessage(progress);
    try {
      const success = work ? await work(signal) : "";
      if (signal.aborted) return;
      const result = await client().getProductMedia(product, { ...access, signal });
      if (signal.aborted) return;
      setPage(result);
      setItems(result.items);
      setMessage(success);
      saveKey.current = "";
    } catch (cause) {
      if (signal.aborted) return;
      setMessage("");
      setError(problem(cause));
      if (cause instanceof ApiError && [401, 403, 404].includes(cause.status)) {
        setPage(undefined);
        setItems([]);
      }
      if (cause instanceof ApiError && cause.status === 422) uploadKey.current = "";
    } finally {
      if (!signal.aborted) { setBusy(false); setUploading(false); }
    }
  }, [access, product]);

  useEffect(() => {
    const load = () => { void run("Loading images…"); };
    load();
    return () => active.current?.abort();
  }, [run]);

  function clearFile() {
    if (input.current) input.current.value = "";
    setFile(undefined);
    setAlt("");
    uploadKey.current = "";
  }

  function upload() {
    if (!file || (file.type !== "image/jpeg" && file.type !== "image/png") || !file.size || file.size > 2097152) {
      setError("Choose a JPEG or PNG up to 2 MiB.");
      return;
    }
    if (!alt.trim()) { setError("Describe this image before uploading."); return; }
    const mediaType = file.type;
    const idempotencyKey = uploadKey.current ||= crypto.randomUUID();
    setUploading(true);
    void run("Checking image…", async signal => {
      const data = await file.arrayBuffer();
      const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", data));
      const sha256 = Array.from(digest, byte => byte.toString(16).padStart(2, "0")).join("");
      const api = client();
      const { id } = await api.createProductMediaIntent(product, { alt, mediaType, sizeBytes: file.size, sha256 },
        { ...access, idempotencyKey, signal });
      if (!signal.aborted) setMessage("Uploading, scanning and resizing…");
      await api.uploadProductMedia(product, id, data, { ...access, signal });
      if (!signal.aborted) clearFile();
      return "Image added.";
    });
  }

  function change(next: ProductMediaEntry[]) {
    saveKey.current = "";
    setItems(next);
    setMessage("Save images to keep these changes.");
  }

  function move(from: number, to: number) {
    const next = [...items];
    next.splice(to, 0, ...next.splice(from, 1));
    change(next);
  }

  return <section className={local.gallery} aria-label="Product images">
    <h3 tabIndex={-1} id="product-images">Product images</h3>
    {error && <p role="alert" className={styles.notice}>{error}</p>}
    <p role="status">{message}</p>
    {page && !items.length && <p>No images yet.</p>}
    {items.length > 0 && <form className={styles.form} onSubmit={event => {
      event.preventDefault();
      if (!page || !dirty || !editable) return;
      const idempotencyKey = saveKey.current ||= crypto.randomUUID();
      void run("Saving images…", async signal => {
        await client().arrangeProductMedia(product, { items: items.map(({ id, alt }) => ({ id, alt })) },
          { ...access, signal, ifMatch: '"' + page.version + '"', idempotencyKey });
        return "Images saved.";
      });
    }}>
      <fieldset className={local.fields} disabled={busy}>
        {items.map((item, index) => <div className={local.imageRow} key={item.id}>
          <Preview key={item.grant} item={item} product={product} access={access} />
          <div className={local.field}>
            <strong>{index === 0 ? "Main image" : "Image " + (index + 1)}</strong>
            {editable ? <>
              <label>Alt text for image {index + 1}<input required maxLength={180} value={item.alt}
                onChange={event => change(items.map(entry => entry === item ? { ...item, alt: event.target.value } : entry))} /></label>
              {items.length > 1 && <div className={local.row}>
                <button type="button" disabled={!index} aria-label={"Move image " + (index + 1) + " earlier"}
                  onClick={() => move(index, index - 1)}>Earlier</button>
                <button type="button" disabled={index === items.length - 1} aria-label={"Move image " + (index + 1) + " later"}
                  onClick={() => move(index, index + 1)}>Later</button>
              </div>}
            </> : <p>{item.alt}</p>}
          </div>
        </div>)}
        {editable && dirty && <button type="submit" data-variant="primary">Save images</button>}
      </fieldset>
    </form>}
    {page && editable && items.length < 12 && <form className={styles.form} onSubmit={event => { event.preventDefault(); upload(); }}>
      <fieldset disabled={busy || dirty} className={local.fields}>
        <label>Choose image<input type="file" accept="image/jpeg,image/png" ref={input} required
          onChange={event => { setFile(event.target.files?.[0]); uploadKey.current = ""; setError(""); setMessage(""); }} /></label>
        <p className={local.detail}>JPEG or PNG, up to 2 MiB and 16 megapixels.</p>
        {file && <>
          <label>Image description (alt text)<input required maxLength={180} value={alt}
            onChange={event => { setAlt(event.target.value); uploadKey.current = ""; }} /></label>
          <div className={local.row}><button type="submit" data-variant="primary">Upload image</button>
            <button type="button" onClick={() => { clearFile(); setError(""); }}>Clear selection</button></div>
        </>}
      </fieldset>
    </form>}
    {uploading ? <button type="button" onClick={() => {
      active.current?.abort(); setBusy(false); setUploading(false); setMessage("Upload stopped. Reload images to check whether it finished.");
    }}>Cancel upload</button> : <button type="button" disabled={busy} onClick={() => {
      if (!dirty || window.confirm("Discard unsaved image changes?")) void run("Loading images…");
    }}>Reload images</button>}
  </section>;
}
