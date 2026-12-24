"use client";

import { WorkspaceHeader } from "../navigation/workflows";
import { ProcessSteps, Panel } from "@businessos/ui-web";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import type { FormEvent } from "react";
import { ApiError, BusinessOSApiClient } from "@businessos/api-client";
import type { BranchView, ImportIntentInput, ImportJobView, ImportKind, ImportMappingEntry, ImportRowPage, ImportRowStatus } from "@businessos/api-contracts";
import styles from "../workspace.module.css";
import local from "./import-center.module.css";

const datasets = {
  PRODUCTS: ["Products", ["sku", "name", "unit"], ["description", "unitPrice", "currency"]],
  VARIANTS: ["Variants", ["parentSku", "sku", "name"], ["unitPrice", "currency"]],
  OPENING_STOCK: ["Opening stock", ["sku", "locationRef", "quantity", "effectiveAt"], ["unitCost", "currency"]],
  CUSTOMERS: ["Customers", ["name"], ["reference", "email", "phone"]],
  SUPPLIERS: ["Suppliers", ["name"], ["reference", "email", "phone"]],
} as const;
const stage = {
  AWAITING_UPLOAD: "Waiting for file", QUARANTINED: "Checking file", MAPPING_READY: "Map columns",
  QUEUED: "Preview queued", RUNNING: "Processing file", READY: "Preview ready", REJECTED: "File rejected",
  FAILED: "Processing failed", CANCELLED: "Cancelled", EXPIRED: "Expired",
};
const messages: Record<string, string> = {
  INVALID_HEADER: "Use a unique, non-empty name for every column.",
  FILE_LIMIT: "This file exceeds the size or spreadsheet limits.",
  INVALID_FILE: "The file could not be read. Check its format and encoding.",
  EMPTY_FILE: "Include a header and at least one data row.",
  SCAN_REJECTED: "The file failed the safety check. Choose a different file.",
  UNSUPPORTED_WORKBOOK: "Use a single visible input sheet without macros, links, or embedded files.",
  PROCESSING_UNAVAILABLE: "Processing is temporarily unavailable.",
};
const issueLabels: Record<string, string> = {
  COLUMN_COUNT: "Wrong number of columns", REQUIRED: "Required value missing", FORMULA_NOT_ALLOWED: "Formula is not allowed",
  DUPLICATE_SKU: "Duplicate SKU in file", EXISTING_SKU: "SKU already exists", REFERENCE_INVALID: "Reference is unavailable",
  REFERENCE_UNAVAILABLE: "Validation source is unavailable", POSSIBLE_MATCH: "Possible existing match",
};
const rowLabels = { ACCEPTED: "Accepted", WARNING: "Accepted with warnings", REJECTED: "Rejected" };
const targetLabel = (field: string) => field === "sku" ? "SKU" : field.replace(/([a-z])([A-Z])/g, "$1 $2").replace(/^./, char => char.toUpperCase());
const waiting = (job: ImportJobView) => ["QUARANTINED", "QUEUED", "RUNNING"].includes(job.status);
const api = () => new BusinessOSApiClient(window.location.origin, () => "");
type Context = { workspaceContextVersion: number; csrfToken: string; branches: BranchView[]; name: string };
type ViewError = { message: string; expired?: boolean; unavailable?: boolean; stale?: boolean };
type RowResult = { key: string; page: ImportRowPage } | { key: string; error: ViewError };

function viewError(error: unknown): ViewError {
  if (!(error instanceof ApiError)) return { message: "The connection was interrupted. Try again." };
  if (error.status === 401) return { message: "Your session ended. Sign in to resume.", expired: true };
  if (error.status === 403 || error.status === 404) return { message: "An authorized workspace Owner is required, or this import is unavailable.", unavailable: true };
  if (error.status === 409) return { message: "This import changed. Reload the saved version.", stale: true };
  if (error.status === 429) return { message: "Your workspace has reached its import limit. Finish or cancel an active file and try again." };
  if (error.status === 400 || error.status === 415 || error.status === 422) return { message: "Check the file and column mapping, then try again." };
  return { message: "Import Center is temporarily unavailable. Try again." };
}

function download(bytes: ArrayBuffer, title: string) {
  const url = URL.createObjectURL(new Blob([bytes], { type: "text/csv;charset=utf-8" }));
  const link = document.createElement("a");
  link.href = url; link.download = title; link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 3000);
}

export function ImportCenter({ initialJob, commitEnabled }: { initialJob?: string; commitEnabled?: boolean }) {
  const [context, setContext] = useState<Context>();
  const [kind, setKind] = useState<ImportKind>("PRODUCTS");
  const [branch, setBranch] = useState("");
  const [file, setFile] = useState<File>();
  const [job, setJob] = useState<ImportJobView>();
  const [mapping, setMapping] = useState<Record<string, string>>({});
  const [rowResult, setRowResult] = useState<RowResult>();
  const [rowRefresh, setRowRefresh] = useState(0);
  const [filter, setFilter] = useState<ImportRowStatus | "">("");
  const [cursor, setCursor] = useState<string>();
  const [loading, setLoading] = useState(true), [busy, setBusy] = useState(false);
  const [error, setError] = useState<ViewError>(), [notice, setNotice] = useState("");
  const [reload, setReload] = useState(0);
  const scope = useRef<AbortController | null>(null);
  const phase = useRef<HTMLHeadingElement>(null);
  const rowRegion = useRef<HTMLDivElement>(null);
  const uploadKey = useRef<string | undefined>(undefined);
  const previewKey = useRef<{ version: number; mapping: string; key: string } | undefined>(undefined);
  const [name, required, optional] = datasets[kind];

  const clearAccess = useCallback((problem: ViewError) => {
    scope.current?.abort();
    setContext(undefined); setJob(undefined); setRowResult(undefined); setMapping({}); setFile(undefined);
    setFilter(""); setCursor(undefined); setNotice(""); setLoading(false); setBusy(false);
    setError(problem);
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    scope.current = controller;
    const { signal } = controller;
    const client = api();
    void (async () => {
      try {
        const [session, workspace] = await Promise.all([client.getOwnerSession({ signal }), client.listWorkspaces({}, { signal })]);
        if (signal.aborted) return;
        if (session.state !== "ACTIVE") { setError({ message: "Sign in to open Import Center.", expired: true }); return; }
        const active = workspace.activeContext;
        if (!active) { setError({ message: "Select an Owner workspace to continue.", unavailable: true }); return; }
        const selected = workspace.items.find(item => item.membershipId === active.membershipId);
        if (selected?.kind !== "OWNER") { setError({ message: "An authorized workspace Owner is required.", unavailable: true }); return; }
        const workspaceContextVersion = active.contextVersion;
        const options = { workspaceContextVersion, signal };
        const branches = await client.listBranchSettings({}, options).catch(() => undefined);
        if (signal.aborted) return;
        setContext({ workspaceContextVersion, csrfToken: session.csrfToken, name: selected.displayName,
          branches: branches?.items.filter(row => row.status === "ACTIVE") ?? [] });
        if (initialJob) {
          const saved = await client.getImportJob(initialJob, options);
          if (!signal.aborted) { setKind(saved.kind); setJob(saved); }
        }
      } catch (failure) { if (!signal.aborted) setError(viewError(failure)); }
      finally { if (!signal.aborted) setLoading(false); }
    })();
    const channel = typeof BroadcastChannel === "undefined" ? undefined : new BroadcastChannel("businessos-workspace-context");
    channel?.addEventListener("message", () => {
      if (!signal.aborted) clearAccess({ message: "The active workspace changed. Open Import Center from your selected workspace.", unavailable: true });
    });
    return () => { controller.abort(); channel?.close(); };
  }, [initialJob, reload, clearAccess]);

  const jobId = job?.id, status = job?.status, version = job?.version;
  const rowKey = context && jobId && status === "READY"
    ? JSON.stringify([context.workspaceContextVersion, jobId, version, filter, cursor, rowRefresh])
    : undefined;
  const currentRows = rowResult?.key === rowKey ? rowResult : undefined;
  const rows = currentRows && "page" in currentRows ? currentRows.page : undefined;
  const rowError = currentRows && "error" in currentRows ? currentRows.error : undefined;
  useEffect(() => {
    if (!jobId || !context || !status || !["QUEUED", "RUNNING", "QUARANTINED"].includes(status)) return;
    const { signal } = scope.current!;
    const timer = window.setInterval(async () => {
      if (document.hidden || signal.aborted) return;
      try {
        const next = await api().getImportJob(jobId, { workspaceContextVersion: context.workspaceContextVersion, signal });
        if (!signal.aborted) setJob(previous => previous?.id === jobId && next.version >= previous.version ? next : previous);
      } catch (failure) {
        if (signal.aborted) return;
        const problem = viewError(failure);
        if (problem.expired || problem.unavailable) clearAccess(problem);
        else setError(problem);
      }
    }, 750);
    return () => window.clearInterval(timer);
  }, [context, jobId, status, clearAccess]);

  const phaseJob = useRef<string | undefined>(undefined);
  useEffect(() => {
    if (!job || !["MAPPING_READY", "READY"].includes(job.status) || phaseJob.current === job.id + job.status) return;
    phaseJob.current = job.id + job.status;
    const [, mandatory, extras] = datasets[job.kind];
    const fields = [...mandatory, ...extras];
    setMapping(Object.fromEntries(job.mapping.length ? job.mapping.map(entry => [entry.field, String(entry.columnIndex)])
      : fields.map(field => [field, String(job.columns.findIndex(column => column.label.trim().toLowerCase() === field.toLowerCase()))])
        .filter(([, column]) => column !== "-1")));
    phase.current?.focus();
  }, [job]);

  useEffect(() => {
    const workspaceSignal = scope.current?.signal;
    if (!rowKey || !jobId || !context || !workspaceSignal || workspaceSignal.aborted) return;
    const controller = new AbortController();
    const { signal } = controller;
    workspaceSignal.addEventListener("abort", () => controller.abort(), { once: true, signal });
    void api().listImportRows(jobId, { status: filter || undefined, cursor }, { workspaceContextVersion: context.workspaceContextVersion,
      signal }).then(page => {
      if (!signal.aborted) setRowResult({ key: rowKey, page });
    }, failure => {
      if (signal.aborted) return;
      if (cursor && failure instanceof ApiError && failure.envelope.code === "INVALID_CURSOR") {
        setCursor(undefined);
        return;
      }
      const problem = viewError(failure);
      if (problem.expired || problem.unavailable) clearAccess(problem);
      else setRowResult({ key: rowKey, error: problem });
    });
    return () => controller.abort();
  }, [context, jobId, rowKey, filter, cursor, clearAccess]);

  async function action(operation: (active: Context & { signal: AbortSignal }) => Promise<void>) {
    if (!context || busy || !scope.current || scope.current.signal.aborted) return;
    const { signal } = scope.current;
    setBusy(true); setError(undefined); setNotice("");
    try { await operation({ ...context, signal }); }
    catch (failure) {
      if (signal.aborted) return;
      const problem = viewError(failure);
      if (problem.expired || problem.unavailable) clearAccess(problem);
      else setError(problem);
    } finally { if (!signal.aborted) setBusy(false); }
  }

  function start(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!file) return;
    const format = file.name.toLowerCase().endsWith(".xlsx") ? "XLSX" : "CSV";
    if (!/\.(csv|xlsx)$/i.test(file.name) || file.size > 4 * 1024 * 1024 || !file.size) {
      setError({ message: "Choose a non-empty CSV or XLSX file up to 4 MiB." }); return;
    }
    void action(async options => {
      const input: ImportIntentInput = { kind, format, filename: file.name, sizeBytes: file.size,
        ...(kind === "OPENING_STOCK" ? { branchReference: branch } : {}) };
      uploadKey.current ??= crypto.randomUUID();
      const intent = job?.status === "AWAITING_UPLOAD" ? job
        : await api().createImportUpload(input, { ...options, idempotencyKey: uploadKey.current });
      if (options.signal.aborted) return;
      setJob(intent);
      window.history.replaceState(null, "", "/workspaces/imports?job=" + encodeURIComponent(intent.id));
      if (intent.status !== "AWAITING_UPLOAD") return;
      const uploaded = await api().uploadImportContent(intent.id, file, { ...options, ifMatch: '"' + intent.version + '"' });
      if (!options.signal.aborted) { setJob(uploaded); setNotice("Upload received. Checking the file."); }
    });
  }

  function validate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!job) return;
    const entries: ImportMappingEntry[] = Object.entries(mapping)
      .filter(([, column]) => column !== "").map(([field, column]) => ({ field, columnIndex: Number(column) }));
    const selected = new Set(entries.map(entry => entry.columnIndex));
    if (selected.size !== entries.length || required.some(field => !entries.some(entry => entry.field === field))) {
      setError({ message: "Choose a different column for every required field." }); return;
    }
    void action(async options => {
      const encoded = JSON.stringify(entries);
      if (previewKey.current?.version !== job.version || previewKey.current.mapping !== encoded) {
        previewKey.current = { version: job.version, mapping: encoded, key: crypto.randomUUID() };
      }
      const next = await api().startImportPreview({ importId: job.id, mapping: entries }, { ...options,
        idempotencyKey: previewKey.current.key, ifMatch: '"' + job.version + '"' });
      if (!options.signal.aborted) {
        setCursor(undefined); setFilter(""); setJob(next); setRowRefresh(refresh => refresh + 1);
      }
    });
  }

  function reloadImport() {
    if (!job) return;
    void action(async options => {
      const current = await api().getImportJob(job.id, options);
      if (options.signal.aborted) return;
      if (current.version !== job.version || current.status !== "READY") setCursor(undefined);
      setJob(current);
      setRowRefresh(refresh => refresh + 1);
    });
  }

  const uploadable = !job || job.status === "AWAITING_UPLOAD";
  const mappable = job && (job.status === "MAPPING_READY" || job.status === "READY" || job.status === "FAILED" && job.columns.length > 0);
  function reset() {
    setJob(undefined); setFile(undefined); setRowResult(undefined); setMapping({}); setFilter(""); setCursor(undefined);
    setError(undefined); setNotice(""); uploadKey.current = undefined; previewKey.current = undefined; phaseJob.current = undefined;
    window.history.replaceState(null, "", "/workspaces/imports");
  }

  return <main className={styles.page} aria-busy={loading}>
    <WorkspaceHeader title="Import Center" description={job?"Review your spreadsheet and fix any issues before importing.":"Bring your existing spreadsheet data into Amibey."}>
      {job && <a href="#import-stage">View progress</a>}
    </WorkspaceHeader>
    {context && <ProcessSteps label="Spreadsheet import" current={uploadable || job?.status==="QUARANTINED" || job?.status==="REJECTED" ? 0
      : 1} steps={["Upload file","Check data",...(commitEnabled ? ["Confirm import","Results"] : [])]} />}
    <div className={local.content}>
      {loading && <p className={styles.notice} role="status">Loading Import Center…</p>}
      {notice && <p className={styles.notice} role="status">{notice}</p>}
      {error && <div className={styles.notice} role="alert">{error.message} {error.expired && <Link href="/sign-in">Sign in</Link>}
        {error.stale && job && <button type="button" disabled={busy} onClick={reloadImport}>Reload import</button>}
        {!context && !error.expired && !error.unavailable && <button type="button" onClick={() => {
          setError(undefined); setLoading(true); setReload(reload + 1);
        }}>Retry</button>}</div>}
      {context && uploadable && <div className={local.upload}><Panel className={styles.panel} aria-labelledby="upload-title">
        <h2 id="upload-title">Upload a spreadsheet</h2>
        <form className={local.form} onSubmit={start}>
          <label>Data type<select value={kind} disabled={busy || !!job} onChange={event => {
            uploadKey.current = undefined; setKind(event.target.value as ImportKind);
          }}>
            {Object.entries(datasets).map(([key, [label]]) => <option key={key} value={key}>{label}</option>)}
          </select></label>
          {kind === "OPENING_STOCK" && !job && <label>Branch<select required disabled={busy} value={branch}
            onChange={event => { uploadKey.current = undefined; setBranch(event.target.value); }}>
            <option value="">Choose an active branch</option>
            {context.branches.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
          </select></label>}
          {kind === "OPENING_STOCK" && !job && !context.branches.length && <p><Link href="/workspaces/branches">Set up an active branch</Link> to preview opening stock.</p>}
          <label className={local.drop}>Spreadsheet
            <span aria-hidden="true">Drag and drop your spreadsheet here</span>
            <input aria-label="Spreadsheet" className={local.file} type="file" required accept=".csv,.xlsx" disabled={busy}
            aria-describedby="import-file-limits" onChange={event => {
              uploadKey.current = undefined; setFile(event.target.files?.[0]); setError(undefined);
            }} /></label>
          <small id="import-file-limits">CSV or XLSX, up to 4 MiB and 10,000 rows.</small>
          <div className={local.actions}>
            <button type="submit" data-variant="primary" disabled={busy || !file}>{busy ? "Uploading…" : "Upload spreadsheet"}</button>
            <button type="button" disabled={busy} onClick={() => void action(async options => {
              download(await api().getImportTemplate(kind, options), kind.toLowerCase() + "-template.csv");
            })}>Download {name.toLowerCase()} template</button>
          </div>
        </form>
      </Panel>
      <aside className={local.guide} aria-label="Spreadsheet checklist">
        <h2>{name} template</h2>
        <ol>
          <li>Start with the {name.toLowerCase()} template.</li>
          <li>Use a header row so each column can be matched.</li>
          <li>Review rejected rows and warnings before confirming any changes.</li>
        </ol>
        <strong>Uploading a file does not change saved records.</strong>
      </aside></div>}
      {context && job && <Panel className={styles.panel} aria-labelledby="import-stage">
        <h2 id="import-stage" ref={phase} tabIndex={-1}>{stage[job.status]}</h2>
        <p role="status">{waiting(job) ? "Your spreadsheet is being checked in the background." : job.errorCode ? messages[job.errorCode] ?? "The spreadsheet could not be processed." : name}</p>
        {mappable && <details open={job.status !== "READY"}><summary>Column mapping</summary>
          <form className={local.form} onSubmit={validate}>
            <div className={local.mapping}>{[...required, ...optional].map(field => <div className={local.mappingField} key={field}>
              <label htmlFor={"map-" + field}>{targetLabel(field)}{optional.some(value => value === field) ? " (optional)" : ""}</label>
              <select id={"map-" + field} required={required.some(value => value === field)} value={mapping[field] ?? ""} disabled={busy}
                onChange={event => setMapping(previous => ({ ...previous, [field]: event.target.value }))}>
                <option value="">Choose a file column</option>
                {job.columns.map(column => <option key={column.index} value={column.index}>{column.label}</option>)}
              </select></div>)}</div>
            <button type="submit" data-variant="primary" disabled={busy}>Run dry run</button>
          </form>
        </details>}
        {job.counts && <div className={local.results}>
          <dl className={local.counts}><div><dt>Accepted</dt><dd>{job.counts.accepted}</dd></div>
            <div><dt>With warnings</dt><dd>{job.counts.warnings}</dd></div><div><dt>Rejected</dt><dd>{job.counts.rejected}</dd></div></dl>
          {!!job.counts.rejected && <p className={local.warning}>Some rows need attention. Download rejected rows to fix the file and upload it again.</p>}
          <div className={local.actions}>
            <label>Row status<select value={filter} onChange={event => {
              setCursor(undefined); setFilter(event.target.value as ImportRowStatus | "");
            }}><option value="">All rows</option>{Object.entries(rowLabels).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></label>
            {job.counts.rejected > 0 && <button type="button" disabled={busy} onClick={() => void action(async options => {
              download(await api().downloadImportErrors(job.id, options), "rejected-rows.csv");
            })}>Download rejected rows</button>}
          </div>
          <div ref={rowRegion} role="region" aria-label="Preview row results" tabIndex={-1}>
            {rowError ? <div className={local.actions}>
              <p role="alert">{rowError.stale ? rowError.message : "Preview rows could not be loaded."}</p>
              <button type="button" disabled={busy} onClick={() => {
                rowRegion.current?.focus();
                if (rowError.stale) reloadImport();
                else setRowRefresh(refresh => refresh + 1);
              }}>{rowError.stale ? "Reload import" : "Retry loading rows"}</button>
            </div> : !rows ? <p role="status">Loading rows…</p> : rows.items.length ? <ul className={local.rows} aria-label="Preview rows">
            {rows.items.map(row => <li key={row.rowNumber}><strong>Row {row.rowNumber}</strong><span>{rowLabels[row.status]}</span>
              {Object.keys(row.values).length > 0 && <span>{Object.values(row.values).join(" · ")}</span>}
              {row.issues.length > 0 && <ul>{row.issues.map((issue, index) => <li key={index}>
                {issue.field ? targetLabel(issue.field) + " · " : ""}{issueLabels[issue.code] ?? targetLabel(issue.code.replaceAll("_", " ").toLowerCase())}</li>)}</ul>}
            </li>)}</ul> : <p>No rows match this filter.</p>}
          </div>
          <div className={local.actions}>
            {cursor && <button type="button" onClick={() => setCursor(undefined)}>First page</button>}
            {rows?.nextCursor && <button type="button" onClick={() => setCursor(rows.nextCursor ?? undefined)}>Next page</button>}
          </div>
        </div>}
        <div className={local.actions}>
          {(waiting(job) || job.status === "AWAITING_UPLOAD" || job.status === "MAPPING_READY") && <button type="button" disabled={busy}
            onClick={() => void action(async options => {
              const cancelled = await api().cancelImport(job.id, {}, { ...options, ifMatch: '"' + job.version + '"' });
              if (!options.signal.aborted) setJob(cancelled);
            })}>Cancel import</button>}
          {commitEnabled && job.status === "READY" && <Link href={"/workspaces/imports/commit?job=" + encodeURIComponent(job.id)}>Review and commit</Link>}
          {!waiting(job) && <button type="button" disabled={busy} onClick={reset}>Start another upload</button>}
        </div>
      </Panel>}
    </div>
  </main>;
}
