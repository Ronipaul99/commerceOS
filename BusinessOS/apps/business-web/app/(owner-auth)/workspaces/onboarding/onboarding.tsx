"use client";

import { WorkspaceHeader } from "../navigation/workflows";
import { Panel } from "@businessos/ui-web";

import { useNavigationGuard } from "../navigation/context";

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
  OWNER_BUSINESS: { label: "Business details", description: "Enter the name you trade under.",
    fields: [["tradeName", "Trade name", "text"]] },
  LEGAL_ADDRESS: { label: "Billing profile", description: "Use your published business profile for your legal name, billing address and time zone.", fields: [] },
  BRANCH_LOCATIONS: { label: "First location", description: "Choose the branch where you keep and dispatch stock.", fields: [] },
  CATALOG_POLICIES: { label: "Catalog policies", description: "Reference the approved stock-tracked catalog policy.",
    fields: [["catalogPolicyVersion", "Catalog policy version", "number"]] },
  DATA_IMPORT: { label: "First product or catalog import", description: "Reference a verified first SKU or a committed catalog import.",
    fields: [["firstSkuId", "First SKU reference", "text"], ["committedImportId", "Committed import reference", "text"]] },
  PRICE_TAX_INVOICE: { label: "Pricing, tax and invoices", description: "Attach the validated pricing, effective profile and invoice settings.",
    fields: [["pricingPolicyVersion", "Pricing policy version", "number"], ["invoicePolicyVersion", "Invoice policy version", "number"]] },
  PAYMENT_COLLECTIONS: { label: "Payment collections", description: "Reference the approved method for recording and verifying payments.",
    fields: [["collectionPolicyVersion", "Collection policy version", "number"]] },
  FULFILMENT_RETURNS: { label: "Fulfilment and returns", description: "Choose how orders are handed off and attach the applicable returns policy.",
    fields: [["fulfilmentMode", "Fulfilment method", ["DELIVERY", "PICKUP"]], ["returnsPolicyVersion", "Returns policy version", "number"]] },
  TEAM_CHANNELS: { label: "Team and sales channels", description: "Choose the sales paths to verify. Team invitations are optional.",
    fields: [["manualSales", "Manual sales", "boolean"], ["pos", "Point of sale", "boolean"]] },
  GO_LIVE_CHECK: { label: "Review setup", description: "Finish the required checks when you’re ready to activate your workspace.",
    fields: [["reviewNote", "Review note (optional)", "text"]] },
};
const guidedSteps: readonly OnboardingStepKey[] = ["OWNER_BUSINESS", "LEGAL_ADDRESS", "BRANCH_LOCATIONS", "GO_LIVE_CHECK"];
const optionalLabels: Partial<Record<OnboardingOptionalTaskKey, string>> = { STAFF_INVITES: "Staff invitations", EXTERNAL_GATEWAY: "Payment gateway",
  COURIER_ADAPTER: "Courier integration", COURIER_SLA: "Courier service levels", MEDIA_IMPORT: "Media import" };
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

export function Onboarding({ importsEnabled }: { importsEnabled: boolean }) {
  const [view, setView] = useState<View>();
  const [current, setCurrent] = useState<OnboardingStepKey>("OWNER_BUSINESS");
  const [draft, setDraft] = useState<OnboardingDraft>({});
  const [loading, setLoading] = useState(true), [busy, setBusy] = useState(false), [agreed, setAgreed] = useState(false);
  const [notice, setNotice] = useState(""), [error, setError] = useState<ErrorView>();
  const request = useRef<AbortController | null>(null);
  const latest = useRef<View | undefined>(undefined);
  const retry = useRef<{ signature: string; key: string } | undefined>(undefined);
  const edits = useRef<Partial<Record<OnboardingStepKey, OnboardingDraft>>>({});
  const heading = useRef<HTMLHeadingElement>(null);

  const load = useCallback(async (preserve?: { membership: string; step: OnboardingStepKey; draft: OnboardingDraft }) => {
    request.current?.abort();
    const controller = new AbortController(), { signal } = controller;
    request.current = controller;
    latest.current = undefined; retry.current = undefined; edits.current = {};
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
      const review = progress.steps.find(entry => entry.key === "GO_LIVE_CHECK")!;
      const next = progress.status === "ACTIVE" || progress.status === "READY_FOR_REVIEW" ? review
        : progress.steps.find(entry => guidedSteps.includes(entry.key) && entry.status !== "COMPLETE") ?? review;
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

  function openStep(key: OnboardingStepKey, progress: OnboardingProgress) {
    setCurrent(key);
    setDraft(edits.current[key] ?? progress.steps.find(entry => entry.key === key)?.draft ?? {});
    setError(undefined); setNotice(""); setAgreed(false);
    requestAnimationFrame(() => heading.current?.focus());
  }

  function select(key: OnboardingStepKey) {
    if (!view) return;
    edits.current[current] = draft;
    openStep(key, view.progress);
  }

  async function execute(action: Action, advance?: OnboardingStepKey) {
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
      } else {
        if (action.kind === "validate") {
          await api.validateOnboarding({}, options);
        } else {
          await api.activateOnboarding({ evidenceVersion: evidenceVersion!, acknowledgment: true }, options);
          if (!signal?.aborted && latest.current === view) window.location.replace("/workspaces");
          return;
        }
        next = await api.getOnboarding({ workspaceContextVersion, signal });
      }
      if (signal?.aborted || latest.current !== view) return;
      retry.current = undefined; setAgreed(false);
      const model = { ...view, progress: next };
      latest.current = model; setView(model);
      if (action.kind === "save") {
        delete edits.current[action.step];
        if (advance) openStep(advance, next);
        else setDraft(next.steps.find(entry => entry.key === action.step)!.draft);
      }
      setNotice(action.kind === "save" ? "Step saved." : action.kind === "skip" ? "Optional task skipped."
        : next.evidenceVersion ? "Readiness verified. Review and acknowledge the checklist."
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
  const hasUnsavedChanges = Object.entries({ ...edits.current, [current]: draft }).some(([key, staged]) =>
    JSON.stringify(staged) !== JSON.stringify(progress?.steps.find(entry => entry.key === key)?.draft ?? {}));
  const checks = progress?.checks.filter(check => check.required);
  const completed = checks?.filter(check => check.state === "PASS").length ?? 0;
  const settingsPath = checks?.find(check => check.step === current)?.settingsPath;
  const index = guidedSteps.indexOf(current);
  const back = index === -1 ? "GO_LIVE_CHECK" : guidedSteps[index - 1];
  const next = index === -1 ? "GO_LIVE_CHECK" : guidedSteps[index + 1];
  const branchChoice = current === "BRANCH_LOCATIONS" || current === "FULFILMENT_RETURNS";
  const activeBranches = view?.branches ?? [];
  const explicitBranch = current === "FULFILMENT_RETURNS"
    ? activeBranches.find(branch => branch.fulfillmentOriginId === draft.dispatchLocationId)?.id : draft.branchReference;
  const selectedBranch = explicitBranch ? activeBranches.find(branch => branch.id === explicitBranch)
    : activeBranches.length === 1 ? activeBranches[0] : undefined;
  const needsProfile = current === "LEGAL_ADDRESS" || current === "PRICE_TAX_INVOICE";
  const missingSource = (needsProfile && !view?.profileVersion) || (branchChoice && !selectedBranch)
    || (current === "OWNER_BUSINESS" && !progress?.ownerContact);

  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!view || missingSource) return;
    const payload: OnboardingDraft = { ...draft };
    if (current === "GO_LIVE_CHECK" && !payload.reviewNote?.trim()) delete payload.reviewNote;
    if (current === "OWNER_BUSINESS") payload.businessType = "STOCK_TRACKED_TRADE";
    if (needsProfile) payload.profileVersion = view.profileVersion;
    if (selectedBranch && current === "FULFILMENT_RETURNS") payload.dispatchLocationId = selectedBranch.fulfillmentOriginId;
    if (selectedBranch && current === "BRANCH_LOCATIONS") {
      payload.branchReference = selectedBranch.id;
      payload.primaryStockLocationId = selectedBranch.primaryLocationId;
      payload.fulfilmentOriginId = selectedBranch.fulfillmentOriginId;
    }
    void execute({ kind: "save", step: current, draft: payload }, next);
  }

  function useBranch(value: string) {
    const branch = view?.branches.find(item => item.id === value);
    if (branch) setDraft(previous => current === "FULFILMENT_RETURNS" ? { ...previous, dispatchLocationId: branch.fulfillmentOriginId }
      : { ...previous, branchReference: branch.id, primaryStockLocationId: branch.primaryLocationId, fulfilmentOriginId: branch.fulfillmentOriginId });
  }

  useNavigationGuard(() => !(busy || hasUnsavedChanges) || window.confirm("Leave setup and discard unsaved changes?"));
  function confirmLeave(event: { preventDefault(): void }) {
    if ((busy || hasUnsavedChanges) && !window.confirm("Leave setup? Changes you haven’t saved will be lost.")) event.preventDefault();
  }

  return <main className={styles.page} aria-busy={loading}>
    <WorkspaceHeader title={progress?.tenantStatus === "ACTIVE" ? "Workspace activation record" : "Set up your workspace"} description={view ? view.name + " / " + label(view.progress.status) : undefined}>
      <Link href="/workspaces" onNavigate={confirmLeave}>{progress?.tenantStatus === "ACTIVE" ? "Go to overview" : "Finish later"}</Link>
    </WorkspaceHeader>
    <div className={local.shell} aria-live="polite">
      {(loading || notice) && <p className={styles.notice} role="status">{loading ? "Loading workspace setup…" : notice}</p>}
      {error && <p className={styles.notice} role="alert">{error.message}
        {error.session && <> <Link href="/sign-in">Sign in</Link></>}
        {error.stale && view && <> <button type="button" onClick={() => void load({ membership: view.membership, step: current, draft })}>
          Load latest version</button></>}
        {!view && !error.session && <button type="button" onClick={() => void load()}>Reload</button>}</p>}
    </div>
    {view && progress && step && <div className={local.wizard}>
      <nav className={local.steps} aria-label="Onboarding steps">
        <div className={local.progress}>
          <strong>Workspace setup</strong>
          <span>{progress.steps.filter(s => guidedSteps.includes(s.key) && s.status === "COMPLETE").length} of {guidedSteps.length} complete</span>
          <progress aria-label="Completed setup steps" max={guidedSteps.length}
            value={progress.steps.filter(s => guidedSteps.includes(s.key) && s.status === "COMPLETE").length} />
        </div>
        <ol>{guidedSteps.map((key, position) => <li key={key}>
          <button type="button" disabled={busy} aria-current={(index === -1 ? "GO_LIVE_CHECK" : current) === key ? "step" : undefined}
            onClick={() => select(key)}><span className={local.stepNumber} aria-hidden="true">{progress.steps.find(s => s.key === key)?.status === "COMPLETE" ? "\u2713" : position + 1}</span>{setup[key].label}</button>
        </li>)}</ol>
      </nav>
      <Panel className={styles.panel} aria-labelledby="setup-heading">
        <div className={local.preamble}>
          <p className={local.position}>{index === -1 ? "Required for activation" : `Step ${index + 1} of ${guidedSteps.length}`}</p>
          <h2 id="setup-heading" ref={heading} tabIndex={-1}>{setup[current].label}</h2>
          <p>{setup[current].description}</p>
          {current === "OWNER_BUSINESS" && (progress.ownerContact ? <p>Verified contact · {progress.ownerContact}</p>
            : <Link href="/account" onNavigate={confirmLeave}>Verify your contact details</Link>)}
          {needsProfile && <p>{view.profileVersion ? "Your published profile will be used." : "Publish a business profile to continue."}</p>}
          {branchChoice && activeBranches.length === 0 && <Link href="/workspaces/branches" onNavigate={confirmLeave}>Add your first branch and stock location</Link>}
          {current === "DATA_IMPORT" && importsEnabled && <Link href="/workspaces/imports" onNavigate={confirmLeave}>Open Import Center</Link>}
          {settingsPath && !(branchChoice && activeBranches.length === 0) && <Link href={settingsPath} onNavigate={confirmLeave}>
            Open {settingsPath.endsWith("profile") ? "business profile" : "branch settings"}</Link>}
        </div>
        <form className={local.form} onSubmit={save}>
          {branchChoice && activeBranches.length > 0 &&
            <label className={local.field}><span>Branch</span><select
              value={selectedBranch?.id ?? ""} disabled={busy || !editable} required
              onChange={event => useBranch(event.target.value)}>
              <option value="" disabled>Select a branch</option>{activeBranches.map(branch => <option value={branch.id} key={branch.id}>{branch.name}</option>)}
            </select></label>}
          {review ? editable && <details className={local.tasks}><summary>Add a review note (optional)</summary>
            <label className={local.field}><span>Review note</span><input maxLength={240} disabled={busy} value={draft.reviewNote ?? ""}
              onChange={event => setDraft({ ...draft, reviewNote: event.target.value })} /></label>
            <button type="submit" disabled={busy || error?.stale || (draft.reviewNote ?? "") === (step.draft.reviewNote ?? "")}>Save note</button>
          </details> : setup[current].fields.map(([name, title, type]) => {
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
                : <input {...flags} type={type} required={name === "tradeName"} min={type === "number" ? 1 : undefined} step={type === "number" ? 1 : undefined}
                  maxLength={name === "tradeName" ? 120 : 36} value={String(value ?? "")}
                  onChange={event => update(event.target.value === "" ? undefined : type === "number" ? event.target.valueAsNumber : event.target.value)} />}
              {error?.field === name && <small id={name + "-error"} className={local.fieldError}>Enter a valid {title.toLowerCase()}.</small>}
            </label>;
          })}
          {!review && <div className={local.actions}>
            {back && <button type="button" disabled={busy} onClick={() => select(back)}>Back</button>}
            {editable ? <button type="submit" data-variant="primary" disabled={busy || error?.stale || missingSource}>
              {busy ? "Saving…" : "Next"}</button> : next && <button type="button" onClick={() => select(next)}>Next</button>}
          </div>}
        </form>
        {step.optionalTasks.length > 0 && <details className={local.tasks}><summary>Set up later (optional)</summary><ul>
          {step.optionalTasks.map(task => <li key={task.key}><span>{optionalLabels[task.key] ?? label(task.key)}</span>
            {task.skipped ? <span>Skipped</span> : editable && <button type="button"
              disabled={busy || error?.stale || task.key === "CATALOG_IMPORT" && (!step.draft.firstSkuId || step.status !== "COMPLETE")}
              aria-label={"Skip " + (optionalLabels[task.key] ?? label(task.key))} onClick={() => void execute({ kind: "skip", step: current, task: task.key })}>Skip</button>}
          </li>)}
        </ul></details>}
        {review && <section className={local.readiness}>
          <h3>{editable ? "Required before activation" : "Activation record"}</h3>
          <p>{completed} of {checks?.length ?? 0} checks verified</p>
          <progress value={completed} max={checks?.length || 1} aria-label="Verified required steps" />
          {progress.activatedAt && <p>Activated <time dateTime={progress.activatedAt}>{new Date(progress.activatedAt).toLocaleString()}</time></p>}
          <ul>{checks?.map(check => <li key={check.code}>
            {check.step !== "GO_LIVE_CHECK" && editable ? <button type="button" disabled={busy} onClick={() => select(check.step)}>
              {setup[check.step].label}</button> : <span>{setup[check.step].label}</span>} <strong>{label(check.state)}</strong>
          </li>)}</ul>
          {editable && progress.evidenceVersion && <>
            <label className={local.ack}><input type="checkbox" checked={agreed} onChange={event => setAgreed(event.target.checked)} />
              I reviewed the verified setup for this workspace.</label>
            {!view.elevated && <p><Link href="/account" onNavigate={confirmLeave}>Verify with a passkey</Link> before activating.</p>}
          </>}
          <div className={local.actions}>
            <button type="button" disabled={busy} onClick={() => select("BRANCH_LOCATIONS")}>Back</button>
            {editable && (progress.evidenceVersion
              ? <button type="button" data-variant="primary" disabled={busy || !agreed || !view.elevated || error?.stale}
                onClick={() => void execute({ kind: "activate" })}>Activate workspace</button>
              : <button type="button" data-variant="primary" disabled={busy || error?.stale}
                onClick={() => void execute({ kind: "validate" })}>Check readiness</button>)}
          </div>
        </section>}
      </Panel>
    </div>}
  </main>;
}
