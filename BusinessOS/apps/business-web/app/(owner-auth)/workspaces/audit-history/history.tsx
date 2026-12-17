"use client";

import { WorkspaceHeader } from "../navigation/workflows";
import { Panel } from "@businessos/ui-web";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import type { FormEvent } from "react";
import { ApiError, BusinessOSApiClient } from "@businessos/api-client";
import type { AuditEventDetail, AuditEventSummary, AuditExportInput, AuditHistoryPage, BranchView } from "@businessos/api-contracts";
import styles from "../workspace.module.css";
import local from "./history.module.css";

type Category = AuditEventSummary["category"];
type Action = AuditEventSummary["action"];
type Draft = { from: string; to: string; category: Category | ""; action: Action | ""; branchId: string };
type Filters = Omit<AuditExportInput, "format">;
type Context = { workspaceContextVersion: number; csrfToken: string; name: string; branches: BranchView[] };
type Failure = { text: string; login?: boolean; elevate?: boolean; stale?: boolean };

const actions: Record<Category, readonly Action[]> = {
  SETTINGS: ["BRANCH_CREATED","BRANCH_UPDATED","BRANCH_REMOVED","DEFAULT_CHANGED","LOCATION_CREATED","LOCATION_UPDATED","LOCATION_REMOVED",
    "REGISTER_CREATED","REGISTER_UPDATED","REGISTER_REMOVED","PROFILE_SUBMITTED","PROFILE_PUBLISHED","PROFILE_REJECTED","PROFILE_WITHDRAWN","WORKSPACE_ACTIVATED"],
  ACCESS: ["ROLE_GRANTED","ROLE_REVOKED","EMPLOYEE_CREATED","EMPLOYEE_INVITED","EMPLOYEE_INVITATION_REVOKED","EMPLOYEE_ACCEPTED","EMPLOYEE_OFFBOARDED"],
  INVENTORY: ["IMPORT_APPROVED","IMPORT_POSTED","IMPORT_REVERSED","IMPORT_CANCELLED","IMPORT_RETRIED","IMPORT_FAILED","STOCK_OPENED","STOCK_REVERSED"],
  AUDIT: ["AUDIT_EXPORT_CREATED","AUDIT_EXPORT_REDEEMED","SUPPORT_HISTORY_READ","REPORT_JOB_CHANGED","REPORT_DOWNLOAD_ISSUED",
    "REPORT_DOWNLOAD_REDEEMED","PRIVACY_REQUEST_CHANGED","PRIVACY_REQUEST_ASSESSED"],
};
const categoryName = { SETTINGS: "Settings", ACCESS: "Access", INVENTORY: "Inventory", AUDIT: "Audit access" };
const client = () => new BusinessOSApiClient(window.location.origin, () => "");
const day = 86400000;
const label = (value: string) => value.replace(/([a-z])([A-Z])/g, "$1 $2").replaceAll("_", " ").toLowerCase().replace(/^./, c => c.toUpperCase());
const valueLabel = (value: string | number | boolean | null) =>
  value === null ? "—" : typeof value === "boolean" ? (value ? "Yes" : "No") : String(value);

function initial(): Draft {
  const now = Date.now();
  return { from: new Date(now - 6 * day).toISOString().slice(0, 10), to: new Date(now).toISOString().slice(0, 10),
    category: "", action: "", branchId: "" };
}

function filtersFrom(draft: Draft): Filters | undefined {
  const from = new Date(draft.from + "T00:00:00Z"), to = new Date(draft.to + "T00:00:00Z");
  if (!Number.isFinite(+from) || !Number.isFinite(+to) || +from > +to || +to - +from >= 31 * day) return;
  return { from: from.toISOString(), to: new Date(+to + day).toISOString(),
    ...(draft.category ? { category: draft.category } : {}), ...(draft.action ? { action: draft.action } : {}),
    ...(draft.branchId ? { branchId: draft.branchId } : {}) };
}

function failure(error: unknown, download = false): Failure {
  if (!(error instanceof ApiError)) return { text: "The connection was interrupted. Try again." };
  if (error.status === 401) return { text: "Your session ended. Sign in to open Audit history.", login: true };
  if (error.status === 403) return { text: "This action requires an authorized Owner with current passkey verification.", elevate: !download };
  if (error.status === 409 || error.envelope.details.field === "cursor") return { text: "The workspace or filter changed. Reload Audit history.", stale: true };
  if (error.status === 404) return { text: download ? "The download is unavailable. Prepare a fresh export." : "The event or branch is unavailable in this workspace." };
  if (error.status === 422) return { text: download ? "Narrow your filters before exporting." : "Choose a date range of up to 31 days." };
  if (error.status === 429) return { text: "You reached the audit request limit. Wait and try again." };
  return { text: "Audit history is temporarily unavailable. Try again." };
}

export function AuditHistory() {
  const [context, setContext] = useState<Context>();
  const [draft, setDraft] = useState<Draft>(initial);
  const [applied, setApplied] = useState<Filters>();
  const [page, setPage] = useState<AuditHistoryPage>();
  const [detail, setDetail] = useState<AuditEventDetail>();
  const [busy, setBusy] = useState<"query" | "event" | "export">();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<Failure>();
  const [notice, setNotice] = useState("");
  const [confirmation, setConfirmation] = useState(false);
  const [acknowledged, setAcknowledged] = useState(false);
  const [refresh, setRefresh] = useState(0);
  const request = useRef<AbortController | null>(null);
  const exportKey = useRef<string | undefined>(undefined);
  const detailHeading = useRef<HTMLHeadingElement>(null);
  const resultsHeading = useRef<HTMLHeadingElement>(null);
  const statusHeading = useRef<HTMLParagraphElement>(null);
  const previousFocus = useRef<HTMLElement | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    request.current = controller;
    const { signal } = controller;
    void (async () => {
      try {
        const api = client();
        const [session, workspaces] = await Promise.all([api.getOwnerSession({ signal }), api.listWorkspaces({}, { signal })]);
        if (signal.aborted) return;
        const active = workspaces.activeContext;
        const owner = workspaces.items.find(item => item.membershipId === active?.membershipId);
        if (session.state !== "ACTIVE") { setError({ text: "Sign in to open Audit history.", login: true }); return; }
        if (!active || owner?.kind !== "OWNER") { setError({ text: "Select a workspace where you are an Owner." }); return; }
        if (session.assurance !== "ELEVATED") { setError({ text: "Verify with a passkey to read Audit history.", elevate: true }); return; }
        const filters = filtersFrom(initial())!;
        const options = { workspaceContextVersion: active.contextVersion, signal };
        const [items, branches] = await Promise.all([api.listAuditHistory(filters, options), api.listBranchSettings({}, options)]);
        if (signal.aborted) return;
        setContext({ workspaceContextVersion: active.contextVersion, csrfToken: session.csrfToken, branches: branches.items, name: owner.displayName });
        setApplied(filters); setPage(items);
      } catch (cause) { if (!signal.aborted) setError(failure(cause)); }
      finally { if (!signal.aborted) setLoading(false); }
    })();
    return () => controller.abort();
  }, [refresh]);

  function resetView() {
    request.current?.abort();
    exportKey.current = undefined;
    setContext(undefined); setApplied(undefined); setPage(undefined); setDetail(undefined); setBusy(undefined);
    setDraft(initial()); setError(undefined); setNotice(""); setConfirmation(false); setAcknowledged(false);
    setLoading(true); setRefresh(value => value + 1);
  }

  useEffect(() => {
    const channel = typeof BroadcastChannel === "function" ? new BroadcastChannel("businessos-workspace-context") : undefined;
    if (channel) channel.onmessage = resetView;
    return () => channel?.close();
  }, []);
  useEffect(() => { if (detail) detailHeading.current?.focus(); }, [detail]);
  useEffect(() => { if (notice) statusHeading.current?.focus(); }, [notice]);

  function fail(cause: unknown, download = false) {
    const problem = failure(cause, download);
    setError(problem);
    if (problem.login || problem.elevate || problem.stale) { setPage(undefined); setDetail(undefined); setContext(undefined); }
  }

  async function apply(filter: Filters, cursor?: string) {
    const signal = request.current?.signal;
    if (!context || !signal || busy) return;
    setError(undefined); setNotice(""); setDetail(undefined); setConfirmation(false); setAcknowledged(false);
    exportKey.current = undefined;
    setBusy("query");
    try {
      const result = await client().listAuditHistory({ ...filter, ...(cursor ? { cursor } : {}) }, { ...context, signal });
      if (!signal.aborted) { setApplied(filter); setPage(result); }
    } catch (error) { if (!signal.aborted) fail(error); }
    finally { if (!signal.aborted) setBusy(undefined); }
  }

  function query(event: FormEvent) {
    event.preventDefault();
    const filters = filtersFrom(draft);
    if (!filters) { setError({ text: "Choose an ordered UTC date range of up to 31 days." }); return; }
    void apply(filters);
  }

  async function showEvent(id: string, trigger: HTMLElement) {
    const signal = request.current?.signal;
    if (!context || !signal || busy) return;
    previousFocus.current = trigger;
    setError(undefined); setDetail(undefined); setBusy("event");
    try {
      const event = await client().getAuditEvent(id, { ...context, signal });
      if (!signal.aborted) setDetail(event);
    } catch (error) { if (!signal.aborted) fail(error); }
    finally { if (!signal.aborted) setBusy(undefined); }
  }

  async function download(event: FormEvent) {
    event.preventDefault();
    const signal = request.current?.signal;
    if (!context || !applied || !signal || !acknowledged || busy) return;
    setBusy("export"); setError(undefined); setNotice("");
    exportKey.current ||= crypto.randomUUID();
    let issued = false;
    try {
      const api = client(), options = { ...context, signal };
      const ticket = await api.createAuditExport({ format: "CSV", ...applied }, { ...options, idempotencyKey: exportKey.current });
      issued = true;
      const grant = new URL(ticket.downloadUrl, window.location.origin).searchParams.get("grant");
      if (!grant || !/^[A-Za-z0-9_-]{43}$/.test(grant)) throw new Error("Invalid download reference");
      const bytes = await api.downloadAuditExport(ticket.exportId, { grant }, options);
      if (signal.aborted) return;
      const object = URL.createObjectURL(new Blob([bytes], { type: "text/csv;charset=utf-8" }));
      const link = document.createElement("a");
      link.href = object; link.download = "audit-history.csv"; link.click();
      window.setTimeout(() => URL.revokeObjectURL(object), 3000);
      exportKey.current = undefined; setConfirmation(false); setAcknowledged(false);
      setNotice("Audit history downloaded.");
    } catch (error) {
      if (!signal.aborted) {
        if (issued || error instanceof ApiError && error.status === 404) exportKey.current = undefined;
        fail(error, true);
      }
    } finally { if (!signal.aborted) setBusy(undefined); }
  }

  const branchLabel = (id: string | null) => !id ? "Workspace-wide"
    : context?.branches.find(row => row.id === id)?.name ?? id;
  const visibleActions = draft.category ? actions[draft.category] : Object.values(actions).flat();
  const changed = !!applied && JSON.stringify(applied) !== JSON.stringify(filtersFrom(draft));

  return <main className={styles.page}>
    <WorkspaceHeader title="Audit history">
      {page && <a href="#audit-results">View results</a>}
    </WorkspaceHeader>
    <div className={local.layout}>
      {error && <div className={styles.notice} role="alert">{error.text}{" "}
        {error.login ? <Link href="/sign-in">Sign in</Link> : error.elevate ? <Link href="/account">Verify with a passkey</Link>
          : error.stale || !context ? <button type="button" onClick={resetView}>Reload history</button> : null}</div>}
      {notice && <p role="status" ref={statusHeading} tabIndex={-1} className={styles.notice}>{notice}</p>}
      {loading && <p role="status" className={styles.notice}>Loading audit history…</p>}
      {context && <Panel className={styles.panel} aria-labelledby="audit-filter-title">
        <h2 id="audit-filter-title">Filter history</h2>
        <form className={styles.form} onSubmit={query}>
          <div className={local.filters}>
            <div className={local.field}><label htmlFor="audit-from">From (UTC)</label><input id="audit-from" type="date" required
              disabled={!!busy} value={draft.from} onChange={e => setDraft({ ...draft, from: e.target.value })} /></div>
            <div className={local.field}><label htmlFor="audit-to">Through (UTC)</label><input id="audit-to" type="date" required
              disabled={!!busy} value={draft.to} onChange={e => setDraft({ ...draft, to: e.target.value })} /></div>
            <div className={local.field}><label htmlFor="audit-category">Category</label><select id="audit-category" disabled={!!busy}
              value={draft.category} onChange={e => setDraft({ ...draft, category: e.target.value as Draft["category"], action: "" })}>
              <option value="">All categories</option>{Object.entries(categoryName).map(([id, name]) => <option key={id} value={id}>{name}</option>)}
            </select></div>
            <div className={local.field}><label htmlFor="audit-action">Action</label><select id="audit-action" disabled={!!busy}
              value={draft.action} onChange={e => setDraft({ ...draft, action: e.target.value as Draft["action"] })}>
              <option value="">All actions</option>{visibleActions.map(item => <option key={item} value={item}>{label(item)}</option>)}</select></div>
            <div className={local.field}><label htmlFor="audit-branch">Branch</label><select id="audit-branch" disabled={!!busy}
              value={draft.branchId} onChange={e => setDraft({ ...draft, branchId: e.target.value })}>
              <option value="">All branches</option>{context.branches.map(row => <option key={row.id} value={row.id}>{row.name}</option>)}</select></div>
          </div>
          <div className={local.actions}><button type="submit" disabled={!!busy}>{busy === "query" ? "Applying filters…" : "Apply filters"}</button>
            <button type="button" disabled={!!busy} onClick={() => {
              const fresh = initial(); setDraft(fresh); void apply(filtersFrom(fresh)!);
            }}>Reset filters</button></div>
        </form>
      </Panel>}
      {context && page && <Panel className={styles.panel} aria-labelledby="audit-results" aria-busy={busy === "query"}>
        <div className={local.actions}><h2 id="audit-results" ref={resultsHeading} tabIndex={-1}>Workspace activity</h2>
          {page.canExport && <button type="button" disabled={!!busy || changed || !page.items.length}
            onClick={() => { setConfirmation(open => !open); setAcknowledged(false); }}>Export CSV</button>}</div>
        <p className={local.meta}>Earlier activity may be available in the original record’s history.</p>
        {confirmation && !changed && <form className={styles.form} onSubmit={download}>
          <label className={local.confirm}><input type="checkbox" checked={acknowledged} disabled={!!busy}
            onChange={e => setAcknowledged(e.target.checked)} /><span>Export audit events matching the current filters.</span></label>
          <div className={local.actions}><button type="submit" disabled={!acknowledged || !!busy}>
            {busy === "export" ? "Preparing CSV…" : "Prepare and download"}</button>
            <button type="button" disabled={!!busy} onClick={() => { setConfirmation(false); setAcknowledged(false); }}>Cancel export</button></div>
        </form>}
        {!page.items.length ? <p role="status">{applied?.action || applied?.category || applied?.branchId
          ? "No audit events match these filters." : "No activity in the selected date range."}</p> : <>
          <table className={local.timeline} aria-label="Audit events">
            <thead><tr><th scope="col">Activity</th><th scope="col">Time</th><th scope="col">Branch</th><th scope="col">Details</th></tr></thead>
            <tbody>{page.items.map(row => <tr key={row.id}>
              <td><strong>{label(row.action)}</strong><small>{categoryName[row.category]}</small></td>
              <td>{new Date(row.occurredAt).toLocaleString()}</td><td>{branchLabel(row.branchId)}</td>
              <td><button type="button" disabled={!!busy} aria-label={"View " + label(row.action)}
                onClick={e => void showEvent(row.id, e.currentTarget)}>View</button></td>
            </tr>)}</tbody>
          </table>
          <ul className={local.mobile} aria-label="Audit events">{page.items.map(row => <li key={row.id}>
            <strong>{label(row.action)}</strong><span>{new Date(row.occurredAt).toLocaleString()} · {branchLabel(row.branchId)}</span>
            <button type="button" disabled={!!busy} aria-label={"View " + label(row.action)} onClick={e => void showEvent(row.id, e.currentTarget)}>View</button>
          </li>)}</ul>
        </>}
        {page.nextCursor && applied && <button type="button" disabled={!!busy || changed}
          onClick={() => void apply(applied, page.nextCursor ?? undefined)}>Next page</button>}
      </Panel>}
      {busy === "event" && <p role="status" className={styles.notice}>Loading audit event…</p>}
      {detail && context && <Panel className={styles.panel} aria-labelledby="audit-detail">
        <h2 id="audit-detail" ref={detailHeading} tabIndex={-1}>{label(detail.action)}</h2>
        <dl className={local.data}>
          <div><dt>Time</dt><dd>{new Date(detail.occurredAt).toLocaleString()}</dd></div>
          <div><dt>Reason</dt><dd>{label(detail.reasonCode)}</dd></div>
          <div><dt>Branch</dt><dd>{branchLabel(detail.branchId)}</dd></div>
          <div><dt>Actor</dt><dd>{label(detail.actor.kind)} {detail.actor.reference}</dd></div>
          <div><dt>Record</dt><dd>{label(detail.resource.kind)} {detail.resource.id}</dd></div>
          <div><dt>Request reference</dt><dd>{detail.requestId}</dd></div>
          {detail.relatedDocument && <div><dt>Related {label(detail.relatedDocument.kind).toLowerCase()}</dt><dd>{detail.relatedDocument.id}</dd></div>}
        </dl>
        {detail.changes.length > 0 && <ul className={local.details} aria-label="Recorded changes">{detail.changes.map(change =>
          <li key={change.field}><strong>{label(change.field)}</strong><span>Before {valueLabel(change.before)}</span><span>After {valueLabel(change.after)}</span></li>)}</ul>}
        <button type="button" onClick={() => {
          setDetail(undefined);
          const trigger = previousFocus.current;
          if (trigger?.offsetWidth) trigger.focus();
          else resultsHeading.current?.focus();
        }}>Close event</button>
      </Panel>}
    </div>
  </main>;
}
