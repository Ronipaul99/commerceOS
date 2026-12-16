"use client";

import { WorkspaceHeader } from "../../navigation/workflows";
import { ProcessSteps, Panel } from "@businessos/ui-web";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { ApiError, BusinessOSApiClient } from "@businessos/api-client";
import type { ImportCommitPolicy, ImportCommitReceipt, ImportCommitReview, ImportCommitRowPage, ImportCommitRowState, ImportKind } from "@businessos/api-contracts";
import styles from "../../workspace.module.css";
import local from "../import-center.module.css";

const dataset: Record<ImportKind, string> = {
  PRODUCTS: "Products", VARIANTS: "Variants", OPENING_STOCK: "Opening stock", CUSTOMERS: "Customers", SUPPLIERS: "Suppliers",
};
const status = {
  QUEUED: "Queued", PREPARING: "Preparing rows", FAILED_RETRYABLE: "Interrupted", FAILED_NEEDS_REVIEW: "New review required",
  COMMITTED: "Committed", COMMITTED_WITH_EXCLUSIONS: "Committed with exclusions", CANCELLED: "Cancelled", REVERSED: "Reversed",
};
const rowStatus = { PENDING: "Pending", PREPARED: "Prepared", EXCLUDED: "Excluded", POSTED: "Posted", REVERSED: "Reversed" };
const api = () => new BusinessOSApiClient(window.location.origin, () => "");
const pending = (state: ImportCommitReceipt["status"]) => state === "QUEUED" || state === "PREPARING";

type Context = { workspaceContextVersion: number; csrfToken: string; elevated: boolean; name: string };
type Action = "approve" | "cancel" | "retry" | "reverse";

function failure(error: unknown) {
  if (!(error instanceof ApiError)) return "The connection was interrupted. Try again.";
  if (error.status === 401) return "Your session ended. Sign in and reopen this page.";
  if (error.status === 403) return "This action requires an authorized Owner and a current passkey verification.";
  if (error.status === 404) return "This import is unavailable in the selected workspace or its preview expired.";
  if (error.envelope.code === "IMPORT_COMPENSATION_REQUIRED") return "A posted result is in use. Contact the owner of the affected records to arrange a correction.";
  if (error.envelope.code === "IMPORT_ALREADY_APPROVED") return "An approval already exists. Reload to open its receipt.";
  if (error.status === 409) return "The workspace or import changed. Reload the saved version before continuing.";
  if (error.status === 422) return "Review the current row counts and confirm the eligible rows again.";
  if (error.status === 429) return "The import limit was reached. Wait for active imports to finish and try again.";
  return "Import commitment is temporarily unavailable. Try again.";
}

const rowCount = (value: number) => value + (value === 1 ? " row" : " rows");

export function ImportCommitPanel({ jobId, initialReceipt }: { jobId?: string; initialReceipt?: string }) {
  const [context, setContext] = useState<Context>();
  const [branch, setBranch] = useState<string>();
  const [review, setReview] = useState<ImportCommitReview>();
  const [receipt, setReceipt] = useState<ImportCommitReceipt>();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [rowsError, setRowsError] = useState("");
  const [busy, setBusy] = useState<Action>();
  const [policy, setPolicy] = useState<ImportCommitPolicy>("ALL_ROWS");
  const [confirmed, setConfirmed] = useState(false);
  const [reverseConfirmed, setReverseConfirmed] = useState(false);
  const [reload, setReload] = useState(0);
  const [rows, setRows] = useState<ImportCommitRowPage>();
  const [filter, setFilter] = useState<ImportCommitRowState | "">("");
  const [cursor, setCursor] = useState<string>();
  const [refreshRows, setRefreshRows] = useState(0);
  const scope = useRef<AbortController | null>(null);
  const receiptRef = useRef(initialReceipt);
  const heading = useRef<HTMLHeadingElement>(null);
  const key = useRef<{ signature: string; value: string } | undefined>(undefined);
  const receiptId = receipt?.commitId, receiptVersion = receipt?.version, receiptStatus = receipt?.status;
  const excluded = (review?.warningCount ?? 0) + (review?.rejectedCount ?? 0);

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    scope.current = controller;
    const client = api();
    void (async () => {
      try {
        const [session, workspaces] = await Promise.all([client.getOwnerSession({ signal }), client.listWorkspaces({}, { signal })]);
        if (signal.aborted) return;
        const current = workspaces.activeContext;
        const selected = workspaces.items.find(item => item.membershipId === current?.membershipId);
        if (session.state !== "ACTIVE") { setError("Sign in and select your Owner workspace to continue."); return; }
        if (selected?.kind !== "OWNER" || !current) { setError("Select an authorized Owner workspace to continue."); return; }
        const options = { workspaceContextVersion: current.contextVersion, signal };
        const savedReview = !receiptRef.current && jobId ? await client.getImportCommitReview(jobId, options) : undefined;
        const id = receiptRef.current ?? savedReview?.existingCommitId;
        const saved = id ? await client.getImportCommit(id, options) : undefined;
        const branchId = saved?.branchReference ?? savedReview?.branchReference;
        const branches = branchId ? await client.listBranchSettings({}, options).catch(() => undefined) : undefined;
        if (signal.aborted) return;
        setContext({ ...options, csrfToken: session.csrfToken, elevated: session.assurance === "ELEVATED", name: selected.displayName });
        setBranch(branches?.items.find(row => row.id === branchId)?.name ?? branchId ?? undefined);
        if (saved) {
          receiptRef.current = saved.commitId;
          setReceipt(saved);
        } else setReview(savedReview);
      } catch (reason) {
        if (!signal.aborted) setError(failure(reason));
      } finally {
        if (!signal.aborted) setLoading(false);
      }
    })();
    return () => controller.abort();
  }, [jobId, reload]);

  useEffect(() => {
    if (!context || !receiptId || !receiptStatus || !pending(receiptStatus) || busy) return;
    const controller = new AbortController();
    const options = { ...context, signal: controller.signal };
    const timer = window.setTimeout(() => {
      void api().getImportCommit(receiptId, options).then(next => {
        if (controller.signal.aborted) return;
        setReceipt(next);
        if (next.version !== receiptVersion) { setRows(undefined); setCursor(undefined); }
      }).catch(reason => {
        if (controller.signal.aborted) return;
        if (reason instanceof ApiError && reason.status === 503) {
          setReceipt(previous => previous ? { ...previous } : previous);
          return;
        }
        setError(failure(reason)); setReceipt(undefined); setRows(undefined); setCursor(undefined);
      });
    }, 1500);
    return () => { window.clearTimeout(timer); controller.abort(); };
  }, [busy, context, receipt, receiptId, receiptStatus, receiptVersion]);

  useEffect(() => {
    if (!receiptId || !context) return;
    const controller = new AbortController();
    const options = { ...context, signal: controller.signal };
    void api().listImportCommitRows(receiptId, { ...(cursor ? { cursor } : {}), ...(filter ? { status: filter } : {}) }, options)
      .then(page => { if (!controller.signal.aborted) setRows(page); })
      .catch(reason => { if (!controller.signal.aborted) setRowsError(failure(reason)); });
    return () => controller.abort();
  }, [receiptId, receiptVersion, filter, cursor, context, refreshRows]);

  useEffect(() => { if (receiptId) heading.current?.focus(); }, [receiptId]);

  function reloadSaved() {
    setLoading(true); setContext(undefined); setReview(undefined); setReceipt(undefined); setRows(undefined);
    setCursor(undefined); setError(""); setRowsError(""); setConfirmed(false); setReverseConfirmed(false); setReload(value => value + 1);
  }

  async function submit(action: Action) {
    const controller = scope.current, current = action === "approve" ? review : receipt;
    if (!context || !controller || !current || busy) return;
    const { signal } = controller;
    const signature = [action, current.version, action === "approve" ? policy : ""].join("/");
    if (key.current?.signature !== signature) key.current = { signature, value: crypto.randomUUID() };
    const options = { ...context, signal, idempotencyKey: key.current.value, ifMatch: '"' + current.version + '"' };
    setBusy(action); setError("");
    try {
      const client = api();
      let next: ImportCommitReceipt;
      if (action === "approve" && review) {
        next = await client.commitImport(review.importId, { policy, excludedCount: excluded, reviewVersion: review.reviewVersion,
          acknowledged: true }, options);
      } else if (action === "cancel" && receipt) next = await client.cancelImportCommit(receipt.commitId, {}, options);
      else if (action === "retry" && receipt) next = await client.retryImportCommit(receipt.commitId, {}, options);
      else if (action === "reverse" && receipt) next = await client.reverseImportCommit(receipt.commitId,
        { reasonCode: "IMPORT_ERROR", acknowledged: true }, options);
      else return;
      if (signal.aborted) return;
      receiptRef.current = next.commitId;
      window.history.replaceState(null, "", "?receipt=" + encodeURIComponent(next.commitId));
      setReceipt(next); setRows(undefined); setCursor(undefined); setRowsError(""); setReview(undefined); setReverseConfirmed(false);
      key.current = undefined;
    } catch (reason) {
      if (!signal.aborted) {
        setError(failure(reason));
        if (reason instanceof ApiError && [401, 404].includes(reason.status)) {
          setReview(undefined); setReceipt(undefined); setRows(undefined);
        }
      }
    } finally {
      if (!signal.aborted) setBusy(undefined);
    }
  }

  const source = receipt?.sourceImportId ?? review?.importId ?? jobId;
  const back = "/workspaces/imports" + (source ? "?job=" + encodeURIComponent(source) : "");
  return <main className={styles.page} aria-busy={loading}>
    <WorkspaceHeader title={receipt ? "Import receipt" : "Review import"} description={receipt ? "Inspect the saved changes and source rows." : "Check the scope and affected records before confirming."}>
      <Link href={back}>Back to Import Center</Link>
    </WorkspaceHeader>
    {context && <ProcessSteps label="Spreadsheet import" current={receipt ? 4 : 3}
      steps={["Choose file","Match columns","Check records","Confirm import","Receipt"]} />}
    <div className={local.content}>
      {loading && <p role="status" className={styles.notice}>Loading the saved import…</p>}
      {error && <div role="alert" className={styles.notice}>{error} <button type="button" disabled={!!busy} onClick={reloadSaved}>Reload saved import</button></div>}
      {context && review && <Panel className={styles.panel} aria-labelledby="review-title">
        <h2 id="review-title">{dataset[review.kind]}</h2>
        {branch && <p>Branch {branch}</p>}
        <p>Preview version {review.previewVersion}. Changes are written to the local test workspace.</p>
        <dl className={local.counts}><div><dt>Eligible</dt><dd>{review.eligibleCount}</dd></div>
          <div><dt>Warnings</dt><dd>{review.warningCount}</dd></div><div><dt>Rejected</dt><dd>{review.rejectedCount}</dd></div></dl>
        {!review.eligibleCount ? <p>There are no eligible rows. Correct the file and run a new preview.</p> : <form className={styles.form}
          onSubmit={event => { event.preventDefault(); if (confirmed && context.elevated && review.allowedPolicies.includes(policy)) void submit("approve"); }}>
          <label>Rows to commit<select value={policy} disabled={!!busy} onChange={event => {
            setPolicy(event.target.value as ImportCommitPolicy); setConfirmed(false);
          }}><option value="ALL_ROWS" disabled={!review.allowedPolicies.includes("ALL_ROWS")}>All rows</option>
            {excluded > 0 && <option value="ELIGIBLE_ROWS_ONLY">Eligible rows only</option>}</select></label>
          {excluded > 0 && <p>Rows with warnings or errors are excluded. Review them in Import Center.</p>}
          {!context.elevated && <p><Link href="/account">Verify with a passkey</Link> to approve the import.</p>}
          {review.allowedPolicies.includes(policy) && <label className={local.ack}><input type="checkbox" checked={confirmed} disabled={!!busy}
            onChange={event => setConfirmed(event.target.checked)} />
            <span>I confirm this selection with {rowCount(review.eligibleCount)} to post and {rowCount(excluded)} to exclude.</span></label>}
          <button type="submit" data-variant="primary" disabled={!!busy || !confirmed || !context.elevated || !review.allowedPolicies.includes(policy)}>
            {busy === "approve" ? "Approving…" : "Approve import"}</button>
        </form>}
      </Panel>}
      {context && receipt && <Panel className={styles.panel} aria-labelledby="receipt-title">
        <h2 id="receipt-title" ref={heading} tabIndex={-1}>{dataset[receipt.kind]} receipt</h2>
        {branch && <p>Branch {branch}</p>}
        <p role="status">{status[receipt.status]}{pending(receipt.status) && " · " + receipt.preparedCount + " of " + receipt.approvedCount + " rows"}</p>
        <dl className={local.counts}><div><dt>Approved</dt><dd>{receipt.approvedCount}</dd></div>
          <div><dt>Posted</dt><dd>{receipt.postedCount}</dd></div><div><dt>Excluded</dt><dd>{receipt.excludedCount}</dd></div></dl>
        {receipt.status === "REVERSED" && <p>{receipt.reversedCount} rows reversed.</p>}
        {receipt.status === "FAILED_NEEDS_REVIEW" && <p>No rows were posted. Review a fresh preview before approving another import.</p>}
        {receipt.status === "FAILED_RETRYABLE" && <p>Processing was interrupted. A retry uses the same approved selection.</p>}
        <div className={local.actions}>
          {receipt.canCancel && <button type="button" disabled={!!busy} onClick={() => void submit("cancel")}>Cancel import</button>}
          {receipt.canRetry && <button type="button" disabled={!!busy || !context.elevated} onClick={() => void submit("retry")}>Retry import</button>}
        </div>
        {(!context.elevated && (receipt.canRetry || receipt.status.startsWith("COMMITTED"))) && <p><Link href="/account">Verify with a passkey</Link> for restricted actions.</p>}
        {receipt.canReverse && <div className={styles.form}>
          <label className={local.ack}><input type="checkbox" checked={reverseConfirmed} onChange={event => setReverseConfirmed(event.target.checked)} disabled={!!busy} />
            {" "}Reverse this receipt because the import was incorrect.</label>
          <button type="button" data-variant="danger" disabled={!reverseConfirmed || !!busy}
            onClick={() => void submit("reverse")}>Reverse import</button>
        </div>}
        {context.elevated && !receipt.canReverse && receipt.status.startsWith("COMMITTED")
          && <p>If a correction is needed, contact the owner of the affected records.</p>}
        <h2>Source rows</h2>
        <label>Row status <select value={filter} onChange={event => {
          setRows(undefined); setRowsError(""); setCursor(undefined); setFilter(event.target.value as ImportCommitRowState | "");
        }}><option value="">All rows</option>{Object.entries(rowStatus).map(([value, label]) =>
          <option key={value} value={value}>{label}</option>)}</select></label>
        {rowsError ? <div role="alert" className={styles.notice}>{rowsError} <button type="button" onClick={() => {
          setRowsError(""); setCursor(undefined); setRefreshRows(value => value + 1);
        }}>Reload rows</button></div> : !rows ? <p role="status">Loading rows…</p>
          : rows.items.length ? <ul className={local.rows} aria-label="Source rows">{rows.items.map(row =>
            <li key={row.rowNumber}><strong>Row {row.rowNumber}</strong><span>{rowStatus[row.status]}</span>
              {(row.movementId || row.destinationId) && <span>{row.movementId ? "Movement " + row.movementId : "Record " + row.destinationId}</span>}
              {!!row.issues.length && <ul>{row.issues.map(issue => <li key={issue.field + issue.code}>
                {issue.field && issue.field + " · "}{issue.code.replaceAll("_", " ").toLowerCase()}</li>)}</ul>}
            </li>)}</ul> : <p>No rows match this filter.</p>}
        <div className={local.actions}>
          {cursor && <button type="button" onClick={() => { setRows(undefined); setCursor(undefined); }}>First page</button>}
          {rows?.nextCursor && <button type="button" onClick={() => { setCursor(rows.nextCursor ?? undefined); setRows(undefined); }}>Next page</button>}
        </div>
      </Panel>}
    </div>
  </main>;
}
