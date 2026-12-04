"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import type { FormEvent } from "react";
import { ApiError, BusinessOSApiClient } from "@businessos/api-client";
import type { BranchView, OnboardingDraft, OnboardingOptionalTaskKey, OnboardingProgress, OnboardingStepKey } from "@businessos/api-contracts";
import styles from "../workspace.module.css";
import local from "./onboarding.module.css";

type Field = [keyof OnboardingDraft, string, "text" | "number" | "boolean" | readonly string[]];
type Setup = { label: string; description: string; fields: Field[] };
const setup: Record<OnboardingStepKey, Setup> = {
  OWNER_BUSINESS: { label: "Owner and business", description: "Confirm who is setting up this workspace and how the business trades.",
    fields: [["tradeName", "Trade name", "text"], ["businessType", "Business type", ["STOCK_TRACKED_TRADE"]]] },
  LEGAL_ADDRESS: { label: "Legal and billing address", description: "Publish the business profile, then attach its effective version.",
    fields: [["profileVersion", "Effective profile version", "number"]] },
  BRANCH_LOCATIONS: { label: "Branches and locations", description: "Choose an active branch and its locations for stock and fulfilment.",
    fields: [["branchReference", "Branch reference", "text"], ["primaryStockLocationId", "Primary stock location reference", "text"],
      ["fulfilmentOriginId", "Fulfilment origin reference", "text"]] },
  CATALOG_POLICIES: { label: "Catalog policies", description: "Reference the approved stock-tracked catalog policy.",
    fields: [["catalogPolicyVersion", "Catalog policy version", "number"]] },
  DATA_IMPORT: { label: "First product or catalog import", description: "Reference a verified first SKU or a committed catalog import.",
    fields: [["firstSkuId", "First SKU reference", "text"], ["committedImportId", "Committed import reference", "text"]] },
  PRICE_TAX_INVOICE: { label: "Pricing, tax and invoices", description: "Attach the validated pricing, effective profile and invoice settings.",
    fields: [["pricingPolicyVersion", "Pricing policy version", "number"], ["profileVersion", "Effective profile version", "number"],
      ["invoicePolicyVersion", "Invoice policy version", "number"]] },
  PAYMENT_COLLECTIONS: { label: "Payment collections", description: "Reference the approved method for recording and verifying payments.",
    fields: [["collectionPolicyVersion", "Collection policy version", "number"]] },
  FULFILMENT_RETURNS: { label: "Fulfilment and returns", description: "Choose how orders are handed off and attach the applicable returns policy.",
    fields: [["fulfilmentMode", "Fulfilment method", ["DELIVERY", "PICKUP"]], ["dispatchLocationId", "Dispatch location reference", "text"],
      ["returnsPolicyVersion", "Returns policy version", "number"]] },
  TEAM_CHANNELS: { label: "Team and sales channels", description: "Choose the sales paths to verify. Team invitations are optional.",
    fields: [["manualSales", "Manual sales", "boolean"], ["pos", "Point of sale", "boolean"]] },
  GO_LIVE_CHECK: { label: "Go-live review", description: "Review the required checks before acknowledging and activating the workspace.",
    fields: [["reviewNote", "Review note (optional)", "text"]] },
};
const labels: Record<string, string> = { STOCK_TRACKED_TRADE: "Stock-tracked trade", NOT_STARTED: "Not started",
  IN_PROGRESS: "In progress", READY_FOR_REVIEW: "Ready for review", ACTIVE: "Active", COMPLETE: "Complete", BLOCKED: "Blocked",
  PASS: "Verified", MISSING: "Setup needed", REJECTED: "Needs correction", UNAVAILABLE: "Evidence unavailable", SKIPPED: "Skipped" };
const label = (value: string) => labels[value] ?? value.toLowerCase().replaceAll("_", " ");
const client = () => new BusinessOSApiClient(window.location.origin, () => "");
type View = { membership: string; csrfToken: string; workspaceContextVersion: number; elevated: boolean; name: string;
  progress: OnboardingProgress; branches: BranchView[]; profileVersion?: number };
type Action = { kind: "save"; step: OnboardingStepKey; draft: OnboardingDraft }
  | { kind: "skip"; step: OnboardingStepKey; task: OnboardingOptionalTaskKey } | { kind: "validate" } | { kind: "activate" };
type ErrorView = { message: string; field?: string; stale?: boolean; session?: boolean };

function problem(error: unknown): ErrorView {
  if (!(error instanceof ApiError)) return { message: "The connection was interrupted. Retry to recover the last request." };
  if (error.status === 401) return { message: "Your session ended. Sign in again to resume your saved progress.", session: true };
  if (error.envelope.code === "ONBOARDING_STEP_UP_REQUIRED") return { message: "Verify with your passkey before activating." };
  if (error.status === 403) return { message: "An authorized workspace Owner is required. Check your workspace selection and permissions." };
  if (error.status === 409) return { message: error.message, stale: true };
  if (error.status === 400) return { message: "Check the selected step and its values.", field: String(error.envelope.details?.field ?? "") };
  return { message: "Workspace onboarding is temporarily unavailable. Try again." };
}

export function Onboarding() {
  const [view, setView] = useState<View>();
  const [current, setCurrent] = useState<OnboardingStepKey>("OWNER_BUSINESS");
  const [draft, setDraft] = useState<OnboardingDraft>({});
  const [loading, setLoading] = useState(true), [busy, setBusy] = useState(false), [agreed, setAgreed] = useState(false);
  const [notice, setNotice] = useState(""), [error, setError] = useState<ErrorView>();
  const request = useRef<AbortController | null>(null);
  const latest = useRef<View | undefined>(undefined);
  const retry = useRef<{ signature: string; key: string } | undefined>(undefined);
  const heading = useRef<HTMLHeadingElement>(null);

  const load = useCallback(async (preserve?: { membership: string; step: OnboardingStepKey; draft: OnboardingDraft }) => {
    request.current?.abort();
    const controller = new AbortController(), { signal } = controller;
    request.current = controller;
    latest.current = undefined; retry.current = undefined;
    setView(undefined); setDraft({}); setBusy(false); setAgreed(false); setLoading(true); setError(undefined); setNotice("");
    try {
      const api = client();
      const [session, workspaces] = await Promise.all([api.getOwnerSession({ signal }), api.listWorkspaces({}, { signal })]);
      if (signal.aborted) return;
      if (session.state !== "ACTIVE") { setError({ message: "Sign in to resume onboarding.", session: true }); return; }
      const active = workspaces.activeContext;
      if (!active) { setNotice("Select a workspace to continue."); return; }
      const options = { signal, workspaceContextVersion: active.contextVersion };
      const [progress, branches, profile] = await Promise.all([
        api.getOnboarding(options), api.listBranchSettings({}, options).catch(() => undefined),
        api.getBusinessProfile(options).catch(() => undefined),
      ]);
      if (signal.aborted) return;
      const selected = workspaces.items.find(item => item.membershipId === active.membershipId);
      const model: View = { membership: active.membershipId, workspaceContextVersion: active.contextVersion,
        csrfToken: session.csrfToken, elevated: session.assurance === "ELEVATED", name: selected?.displayName ?? "Selected workspace",
        branches: branches?.items.filter(item => item.status === "ACTIVE") ?? [], profileVersion: profile?.current?.version, progress };
      const restoring = preserve?.membership === model.membership ? preserve : undefined;
      const next = progress.status === "ACTIVE" || progress.status === "READY_FOR_REVIEW" ? progress.steps.at(-1)!
        : progress.steps.find(step => step.status !== "COMPLETE") ?? progress.steps[0]!;
      latest.current = model; setView(model); setCurrent(restoring?.step ?? next.key); setDraft(restoring?.draft ?? next.draft);
      if (restoring) setNotice("Latest version loaded. Review your inputs and save to reapply them.");
    } catch (failure) { if (!signal.aborted) setError(problem(failure)); }
    finally { if (!signal.aborted) setLoading(false); }
  }, []);

  useEffect(() => {
    const reload = () => { void load(); };
    reload();
    const channel = typeof BroadcastChannel === "undefined" ? undefined : new BroadcastChannel("businessos-workspace-context");
    channel?.addEventListener("message", reload);
    return () => { request.current?.abort(); channel?.close(); };
  }, [load]);

  function select(step: OnboardingStepKey) {
    setCurrent(step);
    setDraft(view?.progress.steps.find(entry => entry.key === step)?.draft ?? {});
    setError(undefined); setNotice("");
    requestAnimationFrame(() => heading.current?.focus());
  }

  async function execute(action: Action) {
    if (!view || latest.current !== view || busy) return;
    const { progress, csrfToken, workspaceContextVersion } = view;
    const evidenceVersion = progress.evidenceVersion;
    if (action.kind === "activate" && (!agreed || !evidenceVersion)) return;
    const signature = JSON.stringify([view.membership, progress.revision, action]);
    if (retry.current?.signature !== signature) retry.current = { signature, key: crypto.randomUUID() };
    const signal = request.current?.signal;
    const options = { csrfToken, workspaceContextVersion, signal, idempotencyKey: retry.current.key, ifMatch: '"' + progress.revision + '"' };
    const api = client();
    setBusy(true); setError(undefined); setNotice("");
    try {
      let next: OnboardingProgress;
      if (action.kind === "save" || action.kind === "skip") {
        next = await api.saveOnboardingStep(action.step, action.kind === "save" ? { action: "SAVE", draft: action.draft }
          : { action: "SKIP_OPTIONAL", task: action.task }, options);
      } else if (action.kind === "validate") {
        next = { ...progress, ...await api.validateOnboarding({}, options) };
      } else {
        await api.activateOnboarding({ evidenceVersion: evidenceVersion!, acknowledgment: true }, options);
        next = await api.getOnboarding({ workspaceContextVersion, signal });
      }
      if (signal?.aborted || latest.current !== view) return;
      retry.current = undefined; setAgreed(false);
      const model = { ...view, progress: next };
      latest.current = model; setView(model);
      if (action.kind === "save") setDraft(next.steps.find(entry => entry.key === action.step)!.draft);
      setNotice(action.kind === "save" ? "Step saved." : action.kind === "skip" ? "Optional task skipped."
        : action.kind === "activate" ? "Workspace activated." : next.evidenceVersion ? "Readiness verified. Review and acknowledge the checklist."
          : "Complete the required checks to continue.");
    } catch (failure) {
      if (signal?.aborted || latest.current !== view) return;
      setError(problem(failure));
      if (failure instanceof ApiError && (failure.status === 401
          || failure.status === 403 && failure.envelope.code !== "ONBOARDING_STEP_UP_REQUIRED")) {
        latest.current = undefined; retry.current = undefined; setView(undefined); setDraft({});
      }
    } finally { if (!signal?.aborted) setBusy(false); }
  }

  const progress = view?.progress;
  const step = progress?.steps.find(entry => entry.key === current);
  const review = current === "GO_LIVE_CHECK";
  const editable = progress?.tenantStatus === "DRAFT";
  const checks = progress?.checks.filter(check => check.required);
  const completed = checks?.filter(check => check.state === "PASS").length ?? 0;
  const settingsPath = checks?.find(check => check.step === current)?.settingsPath;

  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void execute({ kind: "save", step: current, draft });
  }

  function useBranch(value: string) {
    const branch = view?.branches.find(item => item.id === value);
    if (branch) setDraft(previous => current === "FULFILMENT_RETURNS" ? { ...previous, dispatchLocationId: branch.fulfillmentOriginId }
      : { ...previous, branchReference: branch.id, primaryStockLocationId: branch.primaryLocationId, fulfilmentOriginId: branch.fulfillmentOriginId });
  }

  return <main className={styles.page} aria-busy={loading}>
    <header className={`${styles.header} ${local.header}`}>
      <div><h1>Workspace onboarding</h1>{view && <><p>{view.name} · {label(view.progress.status)}</p>
        <progress value={completed} max={10} aria-label="Verified required steps" />{completed} of 10 steps verified</>}</div>
      <Link href="/workspaces">Back to workspaces</Link>
    </header>
    <div className={local.shell} aria-live="polite">
      {(loading || notice) && <p className={styles.notice} role="status">{loading ? "Loading workspace setup…" : notice}</p>}
      {error && <p className={styles.notice} role="alert">{error.message}
        {error.session && <> <Link href="/sign-in">Sign in</Link></>}
        {error.stale && view && <> <button type="button" onClick={() => void load({ membership: view.membership, step: current, draft })}>
          Load latest version</button></>}
        {!view && !error.session && <button type="button" onClick={() => void load()}>Reload</button>}</p>}
    </div>
    {view && progress && step && <div className={local.wizard}>
      <nav className={`${styles.panel} ${local.steps}`} aria-label="Onboarding steps">
        <ol>{progress.steps.map((entry, index) => <li key={entry.key}>
          <button type="button" disabled={busy} aria-current={current === entry.key ? "step" : undefined} onClick={() => select(entry.key)}>
            <span className={local.stepNumber}>{index + 1}</span><span>{setup[entry.key].label}
              <span className={local.stepState}>{label(entry.status)}</span></span>
          </button>
        </li>)}</ol>
        <label className={local.mobileSteps}>Setup step
          <select disabled={busy} value={current} onChange={event => select(event.target.value as OnboardingStepKey)}>
            {progress.steps.map((entry, index) => <option value={entry.key} key={entry.key}>{index + 1}. {setup[entry.key].label}</option>)}
          </select>
        </label>
      </nav>
      <section className={styles.panel} aria-labelledby="setup-heading">
        <div className={local.preamble}><h2 id="setup-heading" ref={heading} tabIndex={-1}>{setup[current].label}</h2>
          <p>{setup[current].description}</p>
          {step.updatedAt && <p>Last saved <time dateTime={step.updatedAt}>{new Date(step.updatedAt).toLocaleString()}</time></p>}
          {current === "OWNER_BUSINESS" && <p>Verified contact · {progress.ownerContact ?? "Verification required"}</p>}
          {settingsPath && <Link href={settingsPath}>Open {settingsPath.endsWith("profile") ? "business profile" : "branch settings"}</Link>}
        </div>
        <form className={local.form} onSubmit={save}>
          {editable && view.profileVersion && (current === "LEGAL_ADDRESS" || current === "PRICE_TAX_INVOICE")
            ? <button type="button" disabled={busy} onClick={() => setDraft(previous => ({ ...previous, profileVersion: view.profileVersion }))}>
              Use effective profile · Version {view.profileVersion}</button> : null}
          {editable && view.branches.length > 0 && (current === "BRANCH_LOCATIONS" || current === "FULFILMENT_RETURNS") &&
            <label className={local.field}><span>Use locations from a branch</span><select
              value={(current === "FULFILMENT_RETURNS" ? view.branches.find(branch => branch.fulfillmentOriginId === draft.dispatchLocationId)?.id
                : draft.branchReference) ?? ""} disabled={busy}
              onChange={event => useBranch(event.target.value)}>
              <option value="">Select a branch</option>{view.branches.map(branch => <option value={branch.id} key={branch.id}>{branch.name}</option>)}
            </select></label>}
          {setup[current].fields.map(([name, title, type]) => {
            const value = draft[name];
            const flags = { disabled: !editable || busy, "aria-invalid": error?.field === name,
              "aria-describedby": error?.field === name ? name + "-error" : undefined };
            const update = (input?: string | number | boolean) => {
              setError(previous => previous?.stale ? previous : undefined);
              setDraft(previous => {
                const next = { ...previous, [name]: input };
                if (input === undefined || input === "") delete next[name];
                return next;
              });
            };
            return <label className={local.field} key={name}><span>{title}</span>
              {typeof type !== "string" ? <select {...flags} value={String(value ?? "")} onChange={event => update(event.target.value)}>
                <option value="">Choose an option</option>{type.map(option => <option key={option} value={option}>{label(option)}</option>)}
              </select> : type === "boolean" ? <input {...flags} type="checkbox" checked={value === true} onChange={event => update(event.target.checked)} />
                : <input {...flags} type={type} min={type === "number" ? 1 : undefined} step={type === "number" ? 1 : undefined}
                  maxLength={name === "reviewNote" ? 240 : name === "tradeName" ? 120 : 36} value={String(value ?? "")}
                  onChange={event => update(event.target.value === "" ? undefined : type === "number" ? event.target.valueAsNumber : event.target.value)} />}
              {error?.field === name && <small id={name + "-error"} className={local.fieldError}>Enter a valid {title.toLowerCase()}.</small>}
            </label>;
          })}
          {editable && <div className={local.actions}>
            <button type="submit" disabled={busy || error?.stale}>Save step</button>
            <button type="button" disabled={busy} onClick={() => { setDraft(step.draft); setError(undefined); }}>
              Discard edits</button>
          </div>}
        </form>
        {step.optionalTasks.length > 0 && <section className={local.tasks}><h3>Optional tasks</h3><ul>
          {step.optionalTasks.map(task => <li key={task.key}><span>{label(task.key)}</span>
            {task.skipped ? <span>Skipped</span> : editable && <button type="button"
              disabled={busy || error?.stale || task.key === "CATALOG_IMPORT" && (!step.draft.firstSkuId || step.status !== "COMPLETE")}
              aria-label={"Skip " + label(task.key)} onClick={() => void execute({ kind: "skip", step: current, task: task.key })}>Skip</button>}
          </li>)}
        </ul></section>}
        {(review || !editable) && <section className={local.readiness}>
          <h3>{editable ? "Required checks" : "Activation record"}</h3>
          {progress.activatedAt && <p>Activated <time dateTime={progress.activatedAt}>{new Date(progress.activatedAt).toLocaleString()}</time></p>}
          <ul>{checks?.map(check => <li key={check.code}>
            {check.state !== "PASS" ? <button type="button" disabled={busy} onClick={() => select(check.step)}>
              {setup[check.step].label}</button> : <span>{setup[check.step].label}</span>} <strong>{label(check.state)}</strong>
          </li>)}</ul>
          {editable && <button type="button" disabled={busy || error?.stale} onClick={() => void execute({ kind: "validate" })}>Check readiness</button>}
          {editable && progress.evidenceVersion && <>
            <label className={local.ack}><input type="checkbox" checked={agreed} onChange={event => setAgreed(event.target.checked)} />
              I reviewed the verified setup for this workspace.</label>
            {!view.elevated && <p><Link href="/account">Verify with a passkey</Link> before activating.</p>}
            <button type="button" data-variant="primary" disabled={busy || !agreed || !view.elevated || error?.stale}
              onClick={() => void execute({ kind: "activate" })}>Activate workspace</button>
          </>}
        </section>}
      </section>
    </div>}
  </main>;
}
