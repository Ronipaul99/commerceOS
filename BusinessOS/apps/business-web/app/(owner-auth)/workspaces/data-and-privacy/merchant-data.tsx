"use client";

import { WorkspaceHeader } from "../navigation/workflows";
import { Panel, SectionLinks } from "@businessos/ui-web";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import type { FormEvent } from "react";
import { ApiError, BusinessOSApiClient } from "@businessos/api-client";
import type { BranchView, MerchantExportInput, MerchantPrivacyInput, MerchantPrivacyPage, MerchantPrivacyRequest, MerchantReportJob,
  MerchantReportPage } from "@businessos/api-contracts";
import styles from "../workspace.module.css";
import local from "./merchant.module.css";

type Access = { name: string; csrfToken: string; workspaceContextVersion: number; branches: BranchView[] };
type Failure = { text: string; next?: "login" | "verify" | "reload" };
type RequestKey = { input: string; value: string };
const datasetNames = { CATALOG: "Catalog", OPENING_STOCK: "Opening stock", CUSTOMERS: "Customer names" };
const formatNames = { CSV: "CSV", JSON: "JSON" };
const exportLabels = { QUEUED: "Queued", RUNNING: "Preparing", READY: "Ready", CANCELLED: "Cancelled", FAILED: "Failed", EXPIRED: "Expired" };
const types = { WORKSPACE_CLOSURE: "Workspace closure review", ACCESS: "Customer data access", CORRECTION: "Customer data correction",
  ERASURE: "Customer data erasure" };
const privacyLabels = { AWAITING_VERIFICATION: "Awaiting verification", AWAITING_POLICY: "Awaiting policy review", RETENTION_HOLD: "Retention hold",
  CLOSED_NO_ACTION: "Closed without action", WITHDRAWN: "Withdrawn" };
const uuid = /^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
const client = () => new BusinessOSApiClient(window.location.origin, () => "");
const active = (row: MerchantReportJob) => row.status === "RUNNING" || row.status === "QUEUED";
const open = (row: MerchantPrivacyRequest) => row.status !== "WITHDRAWN" && row.status !== "CLOSED_NO_ACTION";
const at = (value: string) => new Date(value).toLocaleString();
const asVersion = (row: { version: number }) => '"' + row.version + '"';

function failure(error: unknown): Failure {
  if (error instanceof ApiError) {
    if (error.status === 401) return { text: "Your session has ended. Sign in to continue.", next: "login" };
    if (error.status === 403) return { text: "This action requires current Owner verification and workspace permission.", next: "verify" };
    if (error.status === 409) return { text: "The record or workspace changed. Refresh before trying again.", next: "reload" };
    if (error.status === 404) return { text: "This record or download is unavailable. Refresh to check its current status.", next: "reload" };
    if (error.status === 429) return { text: "The request limit was reached. Wait for the current export or try again later." };
    if (error.status < 500) return { text: "Check the selected options and try again." };
  }
  return { text: "Data and privacy is temporarily unavailable. Try again.", next: "reload" };
}

const failedMessage = (row: MerchantReportJob) => row.errorCode === "EXPORT_LIMIT_EXCEEDED" ? "This dataset exceeds the export limit."
  : row.errorCode === "EXPORT_ACCESS_CHANGED" ? "Your export access changed. Verify access before requesting a new export."
  : "The export could not be prepared. Request a new export to retry.";

export function MerchantData() {
  const [access, setAccess] = useState<Access>();
  const [reports, setReports] = useState<MerchantReportPage>();
  const [cases, setCases] = useState<MerchantPrivacyPage>();
  const [loading, setLoading] = useState(true);
  const [revision, setRevision] = useState(0);
  const [error, setError] = useState<Failure>();
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [dataset, setDataset] = useState<MerchantReportJob["dataset"]>("CATALOG");
  const [format, setFormat] = useState<MerchantReportJob["format"]>("CSV");
  const [branch, setBranch] = useState("");
  const [kind, setKind] = useState<MerchantPrivacyRequest["type"]>("WORKSPACE_CLOSURE");
  const [customerId, setCustomerId] = useState("");
  const [caseConfirmed, setCaseConfirmed] = useState(false);
  const [exportConfirmed, setExportConfirmed] = useState(false);
  const [customerError, setCustomerError] = useState("");
  const [pending, setPending] = useState<string>();
  const [clock, setClock] = useState(() => Date.now());
  const lifecycle = useRef<AbortController | null>(null);
  const exportKey = useRef<RequestKey | undefined>(undefined);
  const caseKey = useRef<RequestKey | undefined>(undefined);
  const statusFocus = useRef<HTMLParagraphElement>(null);
  const errorFocus = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const controller = new AbortController();
    lifecycle.current = controller;
    const signal = controller.signal;
    const api = client();
    void (async () => {
      try {
        const [session, workspaces] = await Promise.all([api.getOwnerSession({ signal }), api.listWorkspaces({}, { signal })]);
        if (signal.aborted) return;
        const selected = workspaces.activeContext;
        const owner = workspaces.items.find(row => row.membershipId === selected?.membershipId);
        if (session.state !== "ACTIVE") { setError({ text: "Sign in to view Data and privacy.", next: "login" }); return; }
        if (owner?.kind !== "OWNER" || !selected) { setError({ text: "Select a workspace where you are an Owner." }); return; }
        if (session.assurance !== "ELEVATED") { setError({ text: "Verify with a passkey to continue.", next: "verify" }); return; }
        const options = { workspaceContextVersion: selected.contextVersion, signal };
        const entitled = <T,>(result: Promise<T>) => result.catch(cause => {
          if (cause instanceof ApiError && cause.status === 403) return undefined;
          throw cause;
        });
        const [exportsPage, privacyPage, branches] = await Promise.all([
          entitled(api.listMerchantExports({}, options)), entitled(api.listMerchantPrivacyRequests({}, options)),
          entitled(api.listBranchSettings({}, options)),
        ]);
        if (signal.aborted) return;
        setAccess({ name: owner.displayName, workspaceContextVersion: selected.contextVersion, csrfToken: session.csrfToken,
          branches: branches?.items.filter(row => row.status === "ACTIVE") ?? [] });
        setReports(exportsPage); setCases(privacyPage);
      } catch (cause) { if (!signal.aborted) setError(failure(cause)); }
      finally { if (!signal.aborted) setLoading(false); }
    })();
    return () => controller.abort();
  }, [revision]);

  function reload() {
    lifecycle.current?.abort();
    setAccess(undefined); setReports(undefined); setCases(undefined); setNotice(""); setError(undefined);
    setBranch(""); setCustomerId(""); setCaseConfirmed(false); setExportConfirmed(false); setBusy(false); setPending(undefined);
    exportKey.current = undefined; caseKey.current = undefined;
    setLoading(true); setRevision(value => value + 1);
  }

  useEffect(() => {
    const channel = typeof BroadcastChannel === "function" ? new BroadcastChannel("businessos-workspace-context") : undefined;
    if (channel) channel.onmessage = reload;
    return () => channel?.close();
  }, []);
  useEffect(() => { if (notice) statusFocus.current?.focus(); }, [notice]);
  useEffect(() => { if (error) errorFocus.current?.focus(); }, [error]);

  const pendingId = reports?.items.find(active)?.id;
  useEffect(() => {
    const signal = lifecycle.current?.signal;
    if (!access || !pendingId || !signal) return;
    const api = client();
    let working = false;
    const refresh = async () => {
      if (working || signal.aborted || document.hidden) return;
      working = true;
      try {
        const job = await api.getMerchantExport(pendingId, { ...access, signal });
        if (!signal.aborted) setReports(page => page && ({
          ...page, items: page.items.map(row => row.id === job.id && row.version <= job.version ? job : row),
        }));
      } catch (cause) { if (!signal.aborted) setError(failure(cause)); }
      finally { working = false; }
    };
    const timer = window.setInterval(() => void refresh(), 1500);
    return () => window.clearInterval(timer);
  }, [access, pendingId]);

  useEffect(() => {
    const deadlines = reports?.items.filter(row => row.status === "READY" && row.expiresAt !== null)
      .map(row => Date.parse(row.expiresAt!)).filter(deadline => deadline > clock);
    if (!deadlines?.length) return;
    const timer = window.setTimeout(() => setClock(Date.now()), Math.max(0, Math.min(...deadlines) - Date.now() + 25));
    return () => window.clearTimeout(timer);
  }, [reports, clock]);

  // Keep a stable key when an ambiguous response is retried with the same input.
  const keyed = (ref: typeof exportKey, input: unknown) => {
    const signature = JSON.stringify(input);
    if (ref.current?.input !== signature) ref.current = { input: signature, value: crypto.randomUUID() };
    return ref.current.value;
  };

  async function command(run: (api: BusinessOSApiClient, options: Access & { signal: AbortSignal }) => Promise<void>) {
    const signal = lifecycle.current?.signal;
    if (!access || !signal || busy) return;
    setBusy(true); setError(undefined); setNotice("");
    try { await run(client(), { ...access, signal }); }
    catch (cause) {
      if (!signal.aborted) {
        const problem = failure(cause);
        setError(problem);
        if (problem.next === "login" || problem.next === "verify") {
          setAccess(undefined); setReports(undefined); setCases(undefined);
        }
      }
    } finally { if (!signal.aborted) setBusy(false); }
  }

  function queue(event: FormEvent) {
    event.preventDefault();
    if (!exportConfirmed) return;
    const input: MerchantExportInput = dataset === "OPENING_STOCK" ? { dataset, format, branchId: branch } : { dataset, format };
    void command(async (api, options) => {
      const job = await api.createMerchantExport(input, { ...options, idempotencyKey: keyed(exportKey, input) });
      if (options.signal.aborted) return;
      setReports(page => ({ items: [job, ...(page?.items ?? []).filter(row => row.id !== job.id)], nextCursor: page?.nextCursor ?? null }));
      exportKey.current = undefined; setExportConfirmed(false); setNotice("Export requested.");
    });
  }

  function submitCase(event: FormEvent) {
    event.preventDefault();
    if (!caseConfirmed) return;
    if (kind !== "WORKSPACE_CLOSURE" && !uuid.test(customerId.trim())) {
      setCustomerError("Enter a valid customer record ID."); document.getElementById("privacy-customer")?.focus(); return;
    }
    const input: MerchantPrivacyInput = kind === "WORKSPACE_CLOSURE" ? { type: kind } : { type: kind, customerId: customerId.trim().toLowerCase() };
    void command(async (api, options) => {
      const row = await api.createMerchantPrivacyRequest(input, { ...options, idempotencyKey: keyed(caseKey, input) });
      if (options.signal.aborted) return;
      setCases(page => ({ items: [row, ...(page?.items ?? []).filter(record => record.id !== row.id)], nextCursor: page?.nextCursor ?? null }));
      caseKey.current = undefined; setCustomerId(""); setCaseConfirmed(false); setNotice("Privacy request opened for review.");
    });
  }

  function download(job: MerchantReportJob) {
    void command(async (api, options) => {
      const { proof } = await api.issueMerchantExportGrant(job.id, {}, { ...options, ifMatch: asVersion(job), idempotencyKey: crypto.randomUUID() });
      const bytes = await api.downloadMerchantExport(job.id, {}, { ...options, exportGrant: proof });
      if (options.signal.aborted) return;
      const type = job.format === "CSV" ? "text/csv;charset=utf-8" : "application/json";
      const url = URL.createObjectURL(new Blob([bytes], { type }));
      const link = document.createElement("a");
      link.href = url; link.download = "businessos-export." + job.format.toLowerCase(); link.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 3000);
      setNotice("Export downloaded.");
    });
  }

  function change(row: MerchantReportJob | MerchantPrivacyRequest) {
    void command(async (api, options) => {
      if ("dataset" in row) {
        const changed = await api.cancelMerchantExport(row.id, {}, { ...options, ifMatch: asVersion(row) });
        if (options.signal.aborted) return;
        setReports(page => page && ({ ...page, items: page.items.map(item => item.id === changed.id ? changed : item) }));
        setNotice("Export cancelled.");
      } else {
        const changed = await api.withdrawMerchantPrivacyRequest(row.id, {}, { ...options, ifMatch: asVersion(row) });
        if (options.signal.aborted) return;
        setCases(page => page && ({ ...page, items: page.items.map(item => item.id === changed.id ? changed : item) }));
        setNotice("Privacy request withdrawn.");
      }
      setPending(undefined);
    });
  }

  function loadMore(which: "exports" | "requests", cursor: string) {
    void command(async (api, options) => {
      if (which === "exports") {
        const page = await api.listMerchantExports({ cursor }, options);
        if (!options.signal.aborted) setReports(current => ({ items: [...(current?.items ?? []), ...page.items], nextCursor: page.nextCursor }));
      } else {
        const page = await api.listMerchantPrivacyRequests({ cursor }, options);
        if (!options.signal.aborted) setCases(current => ({ items: [...(current?.items ?? []), ...page.items], nextCursor: page.nextCursor }));
      }
    });
  }

  return <main className={styles.page}>
    <WorkspaceHeader title="Data and privacy">
      {access && <button type="button" disabled={busy} onClick={reload}>Refresh status</button>}
    </WorkspaceHeader>
    <div className={local.layout}>
      {loading && <p role="status" className={styles.notice}>Loading workspace data…</p>}
      {error && <div role="alert" tabIndex={-1} ref={errorFocus} className={styles.notice}>
        {error.text}{" "}{error.next === "login" ? <Link href="/sign-in">Sign in</Link>
          : error.next === "verify" ? <Link href="/account">Account and verification</Link>
          : error.next === "reload" ? <button type="button" onClick={reload}>Reload</button> : null}
      </div>}
      {notice && <p role="status" tabIndex={-1} ref={statusFocus} className={styles.notice}>{notice}</p>}
      {access && <>
        <div className={local.forms}>
          <div className={styles.details}>
          <Panel className={styles.panel} aria-labelledby="create-export">
            <h2 id="create-export">Request an export</h2>
            {reports && <SectionLinks sections={[["export-activity","Track exports"]]} />}
            {reports ? <form className={styles.form} onSubmit={queue}>
              <div className={local.fields}>
                <label>Dataset<select value={dataset} disabled={busy} onChange={event => {
                  setDataset(event.target.value as typeof dataset); setBranch(""); setExportConfirmed(false);
                }}>{Object.entries(datasetNames).map(([value, name]) => <option key={value} value={value}
                  disabled={value === "OPENING_STOCK" && !access.branches.length}>{name}</option>)}</select></label>
                <label>Format<select value={format} disabled={busy} onChange={event => {
                  setFormat(event.target.value as typeof format); setExportConfirmed(false);
                }}>
                  {Object.entries(formatNames).map(([value, name]) => <option key={value} value={value}>{name}</option>)}</select></label>
              </div>
              {dataset === "OPENING_STOCK" && <label>Branch<select required value={branch} disabled={busy}
                onChange={event => { setBranch(event.target.value); setExportConfirmed(false); }}><option value="">Select branch</option>
                {access.branches.map(row => <option key={row.id} value={row.id}>{row.name}</option>)}</select></label>}
              <p className={local.secondary}>{dataset === "CATALOG" ? "Includes item names, SKUs, units and import references."
                : dataset === "CUSTOMERS" ? "Includes customer names and import references. Handle this file as private."
                : "Includes opening and reversing quantities, location and import references."}</p>
              <label className={local.confirmation}><input type="checkbox" checked={exportConfirmed} disabled={busy}
                onChange={event => setExportConfirmed(event.target.checked)} />Export the selected workspace data.</label>
              <button type="submit" data-variant="primary" disabled={busy || !exportConfirmed || dataset === "OPENING_STOCK" && !branch || !!pendingId}>Request export</button>
              {pendingId && <p className={local.secondary}>Wait for the current export to finish before requesting another.</p>}
            </form> : <p>Export is unavailable for this workspace.</p>}
          </Panel>
        {reports && <Panel className={styles.panel} aria-labelledby="export-activity">
          <h2 id="export-activity">Export activity</h2>
          {reports.items.length ? <>
            <div className={local.columns} aria-hidden="true"><span>Dataset</span><span>Status</span><span>Requested</span><span>Actions</span></div>
            <ul className={local.timeline} aria-label="Export jobs">{reports.items.map(row => {
              const status = row.status === "READY" && row.expiresAt && Date.parse(row.expiresAt) <= clock ? "EXPIRED" : row.status;
              return <li key={row.id}>
                <span><strong>{datasetNames[row.dataset]}</strong><small className={local.secondary}>{row.format}
                  {row.branchId && " · " + (access.branches.find(item => item.id === row.branchId)?.name ?? row.branchId)}</small></span>
                <span><span className={local.badge} data-status={status} aria-live={active(row) || status === "READY" ? "polite" : undefined}>
                  {exportLabels[status]}</span>
                  {status === "FAILED" && <small>{failedMessage(row)}</small>}
                  {status === "READY" && <small>{row.rowCount} records · Expires {at(row.expiresAt!)}</small>}
                  {status === "EXPIRED" && <small>Request a new export to download this data.</small>}</span>
                <span><time dateTime={row.createdAt}>{at(row.createdAt)}</time>
                  {row.snapshotAt && <small className={local.secondary}>Snapshot {at(row.snapshotAt)}</small>}</span>
                <span className={local.actions}>
                  {status === "READY" && <button type="button" disabled={busy} onClick={() => download(row)}>Download {row.format}</button>}
                  {active(row) && (pending === row.id
                    ? <><button type="button" disabled={busy} onClick={() => change(row)}>Confirm cancellation</button>
                      <button type="button" onClick={() => setPending(undefined)} disabled={busy}>Keep export</button></>
                    : <button type="button" disabled={busy} onClick={() => setPending(row.id)}>Cancel export</button>)}
                </span>
              </li>;
            })}</ul>
          </> : <p role="status">No exports requested yet.</p>}
          {reports.nextCursor && <button type="button" disabled={busy} onClick={() => loadMore("exports", reports.nextCursor!)}>More exports</button>}
        </Panel>}
          </div>
          <div className={styles.details}>
          <Panel className={styles.panel} aria-labelledby="create-case">
            <h2 id="create-case">Open a privacy request</h2>
            {cases && <SectionLinks sections={[["case-activity","Track requests"]]} />}
            {cases ? <form className={styles.form} onSubmit={submitCase}>
              <label>Request type<select value={kind} disabled={busy} onChange={event => {
                setKind(event.target.value as typeof kind); setCustomerError(""); setCustomerId(""); setCaseConfirmed(false);
              }}>{Object.entries(types).map(([value, name]) => <option key={value} value={value}>{name}</option>)}</select></label>
              {kind !== "WORKSPACE_CLOSURE" && <label htmlFor="privacy-customer">Customer record ID<input id="privacy-customer" required
                aria-invalid={!!customerError} aria-describedby={customerError ? "privacy-customer-error" : undefined} value={customerId}
                disabled={busy} onChange={event => { setCustomerId(event.target.value); setCustomerError(""); setCaseConfirmed(false); }} /></label>}
              {customerError && <p role="alert" id="privacy-customer-error" className={styles.notice}>{customerError}</p>}
              <p className={local.secondary}>A reviewer checks identity and any retention hold before deciding how to proceed.</p>
              <label className={local.confirmation}><input type="checkbox" checked={caseConfirmed} disabled={busy}
                onChange={event => setCaseConfirmed(event.target.checked)} />Open this request for review.</label>
              <button type="submit" disabled={busy || !caseConfirmed}>Submit request</button>
            </form> : <p>Privacy requests are unavailable for this workspace.</p>}
          </Panel>
        {cases && <Panel className={styles.panel} aria-labelledby="case-activity">
          <h2 id="case-activity">Privacy requests</h2>
          {cases.items.length ? <>
            <div className={local.columns} aria-hidden="true"><span>Request</span><span>Status</span><span>Opened</span><span>Actions</span></div>
            <ul className={local.timeline} aria-label="Privacy cases">{cases.items.map(row => <li key={row.id}>
              <strong>{types[row.type]}</strong>
              <span><span className={local.badge} data-status={row.status}>{privacyLabels[row.status]}</span>
                {row.status === "RETENTION_HOLD" && <small>An active hold preserves the affected data.</small>}</span>
              <span><time dateTime={row.createdAt}>{at(row.createdAt)}</time>
                {row.assessedAt && <small className={local.secondary}>Reviewed {at(row.assessedAt)}</small>}</span>
              <span className={local.actions}>{open(row) && (pending === row.id
                ? <><button type="button" disabled={busy} onClick={() => change(row)}>Confirm withdrawal</button>
                  <button type="button" disabled={busy} onClick={() => setPending(undefined)}>Keep request</button></>
                : <button type="button" disabled={busy} onClick={() => setPending(row.id)}>Withdraw request</button>)}</span>
            </li>)}</ul>
          </> : <p role="status">No privacy requests opened yet.</p>}
          {cases.nextCursor && <button type="button" disabled={busy} onClick={() => loadMore("requests", cases.nextCursor!)}>More requests</button>}
        </Panel>}
          </div>
        </div>
      </>}
    </div>
  </main>;
}
