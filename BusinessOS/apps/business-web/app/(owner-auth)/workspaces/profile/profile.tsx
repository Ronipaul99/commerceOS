"use client";

import { WorkspaceHeader } from "../navigation/workflows";
import { Facts, Panel, SectionLinks, StatusBadge } from "@businessos/ui-web";

import { useCallback, useEffect, useRef, useState } from "react";
import type { FormEvent } from "react";
import { ApiError, BusinessOSApiClient } from "@businessos/api-client";
import type {
  BusinessProfileAddress, BusinessProfileBankUpdate, BusinessProfileCapabilities, BusinessProfileCurrent,
  BusinessProfileDecisionInput, BusinessProfileHistoryPage, BusinessProfileProposalInput, BusinessProfileProposalPage,
  BusinessProfileProposalView, BusinessProfileTaxUpdate, BusinessProfileValues,
} from "@businessos/api-contracts";
import styles from "../workspace.module.css";
import local from "./profile.module.css";

type Access = { csrfToken: string; workspaceContextVersion: number };
type Model = { access: Access; name: string; profile: BusinessProfileCurrent; history: BusinessProfileHistoryPage; proposals: BusinessProfileProposalPage };
type Decision = { input: BusinessProfileDecisionInput; proposal: BusinessProfileProposalView };
const client = () => new BusinessOSApiClient(window.location.origin, () => "");
const formValue = (data: FormData, name: string) => String(data.get(name) ?? "").trim();
const noProposals: BusinessProfileProposalPage = { items: [], nextCursor: null };
const labels: Record<string, string> = {
  tradeName: "Trade name", legalName: "Legal name", locale: "Locale", timeZone: "Time zone", legalAddress: "Legal address",
  billingAddress: "Billing address", taxPosture: "Tax review posture", invoicePrefixPreference: "Invoice prefix preference",
  paymentPreference: "Payment preference", taxRegistration: "Tax registration reference", bankInstructions: "Bank instructions",
};
const codes: Record<string, string> = {
  UNSET: "No preference", UNDECLARED: "Undeclared", REVIEW_REQUESTED: "Review requested", CASH_RECORDED: "Record cash",
  BANK_TRANSFER_RECORDED: "Record bank transfer", PENDING: "Pending review", REJECTED: "Rejected", PUBLISHED: "Published", WITHDRAWN: "Withdrawn",
};

function message(error: unknown) {
  if (!(error instanceof ApiError)) return "Settings are temporarily unavailable. Try again.";
  if (error.status === 401) return "Your session ended. Sign in again.";
  if (error.status === 403) return "Your current workspace permissions do not allow this action.";
  if (error.status === 409) return error.envelope.message;
  if (error.status === 400 || error.status === 422) return "Check the marked profile field and try again.";
  if (error.status === 429) return "Too many attempts. Try again shortly.";
  return "Settings are temporarily unavailable. Try again.";
}

function readAddress(data: FormData, prefix: string): BusinessProfileAddress {
  return { countryCode: formValue(data, `${prefix}.countryCode`), region: formValue(data, `${prefix}.region`),
    city: formValue(data, `${prefix}.city`), line1: formValue(data, `${prefix}.line1`), line2: formValue(data, `${prefix}.line2`) || null,
    postalCode: formValue(data, `${prefix}.postalCode`) || null };
}

function secureTax(data: FormData): BusinessProfileTaxUpdate {
  const mode = formValue(data, "taxMode");
  if (mode === "REPLACE") return { mode, value: { registrationReference: formValue(data, "taxRegistration") } };
  return { mode: mode === "CLEAR" ? mode : "KEEP" };
}

function secureBank(data: FormData): BusinessProfileBankUpdate {
  const mode = formValue(data, "bankMode");
  if (mode === "REPLACE") return { mode, value: { payeeName: formValue(data, "payeeName"), accountReference: formValue(data, "accountReference"),
    routingReference: formValue(data, "routingReference") } };
  return { mode: mode === "CLEAR" ? mode : "KEEP" };
}

function ProfileField({ name, label, value, limit, required = true, error }: { name: string; label: string; value?: string | null;
  limit: number; required?: boolean; error?: string }) {
  const invalid = error === name;
  return <label className={local.field}>{label}<input name={name} defaultValue={value ?? ""} maxLength={limit}
    required={required} aria-invalid={invalid || undefined} aria-describedby={invalid ? `profile-error-${name}` : undefined} />
    {invalid && <small className={local.error} id={`profile-error-${name}`}>Enter a valid {label.toLowerCase()}.</small>}</label>;
}

const addressFields = [
  ["countryCode", "Country code", 2, true], ["region", "Region", 80, true], ["city", "City", 80, true],
  ["line1", "Address line 1", 160, true], ["line2", "Address line 2", 160, false], ["postalCode", "Postal code", 32, false],
] as const;

function AddressFields({ name, title, values, error }: { name: string; title: string; values?: BusinessProfileAddress; error?: string }) {
  return <fieldset className={local.group}><legend>{title}</legend><div className={local.pair}>
    {addressFields.map(([field, label, limit, required]) => <ProfileField key={field} name={`${name}.${field}`} label={label}
      value={values?.[field]} limit={limit} required={required} error={error} />)}
  </div></fieldset>;
}

function ProtectedFields({ error }: { error?: string }) {
  const [taxMode, setTaxMode] = useState("KEEP"), [bankMode, setBankMode] = useState("KEEP");
  return <fieldset className={local.group}><legend>Protected references</legend>
    <p>Only status appears in history. Enter a new value to replace a saved reference.</p>
    <div className={local.pair}>
      <div className={local.field}><label htmlFor="profile-tax-mode">Tax registration reference</label><select id="profile-tax-mode" name="taxMode" value={taxMode} onChange={event => setTaxMode(event.target.value)}>
        <option value="KEEP">Keep current</option><option value="REPLACE">Replace</option><option value="CLEAR">Clear</option>
      </select></div>
      <div className={local.field}><label htmlFor="profile-bank-mode">Bank instructions</label><select id="profile-bank-mode" name="bankMode" value={bankMode} onChange={event => setBankMode(event.target.value)}>
        <option value="KEEP">Keep current</option><option value="REPLACE">Replace</option><option value="CLEAR">Clear</option>
      </select></div>
    </div>
    {taxMode === "REPLACE" && <ProfileField name="taxRegistration" label="New tax reference" limit={64} error={error} />}
    {bankMode === "REPLACE" && <div className={local.pair}>
      <ProfileField name="payeeName" label="Payee name" limit={80} error={error} />
      <ProfileField name="accountReference" label="Account reference" limit={64} error={error} />
      <ProfileField name="routingReference" label="Routing reference" limit={64} error={error} />
    </div>}
  </fieldset>;
}

function ProfileForm({ values, name, capabilities, onSubmit, onChange, busy, error }: { values?: BusinessProfileValues; name: string;
  capabilities: BusinessProfileCapabilities; onSubmit: (event: FormEvent<HTMLFormElement>) => void; onChange: () => void; busy: boolean; error?: string }) {
  const [billing, setBilling] = useState(Boolean(values?.billingAddress));
  return <form className={styles.form} onSubmit={onSubmit} onChange={onChange} autoComplete="off">
    <div className={local.pair}>
      <ProfileField name="tradeName" label="Trade name" value={values?.tradeName ?? name} limit={120} error={error} />
      <ProfileField name="legalName" label="Legal name" value={values?.legalName} limit={120} error={error} />
      <ProfileField name="locale" label="Locale" value={values?.locale} limit={40} error={error} />
      <ProfileField name="timeZone" label="IANA time zone" value={values?.timeZone} limit={80} error={error} />
    </div>
    <AddressFields name="legalAddress" title="Legal address" values={values?.legalAddress} error={error} />
    <label className={local.toggle}><input name="separateBilling" type="checkbox" checked={billing} onChange={event => setBilling(event.target.checked)} />Use a separate billing address</label>
    {billing && <AddressFields name="billingAddress" title="Billing address" values={values?.billingAddress ?? undefined} error={error} />}
    {capabilities.canSubmitProtected && <>
      <fieldset className={local.group}><legend>Invoice and payment preferences</legend><div className={local.pair}>
        <label className={local.field}>Tax review posture<select name="taxPosture" defaultValue={values?.taxPosture ?? "UNDECLARED"}>
          <option value="UNDECLARED">Undeclared</option><option value="REVIEW_REQUESTED">Review requested</option>
        </select></label>
        <ProfileField name="invoicePrefixPreference" label="Invoice prefix preference" value={values?.invoicePrefixPreference} limit={12} required={false} error={error} />
        <label className={local.field}>Payment preference<select name="paymentPreference" defaultValue={values?.paymentPreference ?? "UNSET"}>
          <option value="UNSET">No preference</option><option value="CASH_RECORDED">Record cash</option><option value="BANK_TRANSFER_RECORDED">Record bank transfer</option>
        </select></label>
      </div></fieldset>
      <ProtectedFields error={error} />
    </>}
    <label className={local.field}>Effective date and time<input type="datetime-local" name="requestedEffectiveAt" aria-describedby="profile-cutover-help" />
      <small id="profile-cutover-help">Uses your device time zone. Leave blank to apply the change when approved.</small></label>
    <button disabled={busy} type="submit">Review change</button>
  </form>;
}

function Changes({ item }: { item: Pick<BusinessProfileProposalView, "changes" | "protectedChanges"> }) {
  return <ul className={local.changes}>
    {item.changes.map(change => <li key={change.field}><strong>{labels[change.field] ?? change.field}</strong>
      <span>{change.before ? codes[change.before] ?? change.before : "Unset"} → {change.after ? codes[change.after] ?? change.after : "Unset"}</span></li>)}
    {item.protectedChanges.map(change => <li key={change.field}><strong>{labels[change.field]}</strong>
      <span>{change.outcome === "CLEARED" ? "Cleared" : "Updated"}</span></li>)}
  </ul>;
}

export function BusinessProfile() {
  const [view, setView] = useState<Model>(), [notice, setNotice] = useState(""), [error, setError] = useState<string>();
  const [loading, setLoading] = useState(true), [busy, setBusy] = useState(false), [decision, setDecision] = useState<Decision>();
  const [preview, setPreview] = useState<BusinessProfileProposalInput>();
  const request = useRef<AbortController | undefined>(undefined), submitKey = useRef<string | undefined>(undefined);
  const decisionKey = useRef<{ key: string; id: string; action: string } | undefined>(undefined);
  const dialog = useRef<HTMLDialogElement>(null), previewDialog = useRef<HTMLDialogElement>(null), status = useRef<HTMLParagraphElement>(null);
  const proposalForm = useRef<HTMLFormElement | undefined>(undefined);

  const load = useCallback(async (updated = "") => {
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    const { signal } = controller;
    setView(undefined); setError(undefined); setNotice(updated); setLoading(true); setDecision(undefined); setPreview(undefined);
    try {
      const api = client();
      const [session, workspaces] = await Promise.all([api.getOwnerSession({ signal }), api.listWorkspaces({}, { signal })]);
      if (signal.aborted) return;
      if (session.state !== "ACTIVE") { setNotice("Sign in to view workspace settings."); return; }
      if (!workspaces.activeContext) { setNotice("Select a workspace to view its business profile."); return; }
      const access = { csrfToken: session.csrfToken, workspaceContextVersion: workspaces.activeContext.contextVersion };
      const options = { ...access, signal };
      const [profile, history] = await Promise.all([api.getBusinessProfile(options), api.listBusinessProfileHistory({}, options)]);
      const proposals = profile.capabilities.canPropose || profile.capabilities.canReview ? await api.listBusinessProfileProposals({}, options) : noProposals;
      if (!signal.aborted) setView({ access, profile, history, proposals,
        name: workspaces.items.find(item => item.membershipId === workspaces.activeContext?.membershipId)?.displayName ?? "" });
    } catch (error) {
      if (!signal.aborted) setNotice(message(error));
    } finally { if (!signal.aborted) setLoading(false); }
  }, []);

  useEffect(() => {
    const reload = () => { submitKey.current = undefined; decisionKey.current = undefined; void load(); };
    reload();
    const updates = typeof BroadcastChannel === "undefined" ? undefined : new BroadcastChannel("businessos-workspace-context");
    updates?.addEventListener("message", reload);
    return () => { request.current?.abort(); updates?.close(); };
  }, [load]);

  useEffect(() => {
    if (decision) dialog.current?.showModal();
  }, [decision]);

  useEffect(() => {
    if (preview) previewDialog.current?.showModal();
  }, [preview]);

  function review(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!view || busy) return;
    const form = event.currentTarget, data = new FormData(form);
    const previous = view.profile.latest?.profile;
    const requested = formValue(data, "requestedEffectiveAt");
    const body: BusinessProfileProposalInput = {
      baselineVersion: view.profile.latest?.version ?? null,
      requestedEffectiveAt: requested ? new Date(requested).toISOString() : null,
      profile: { tradeName: formValue(data, "tradeName"), legalName: formValue(data, "legalName"), locale: formValue(data, "locale"), timeZone: formValue(data, "timeZone"),
        legalAddress: readAddress(data, "legalAddress"), billingAddress: data.has("separateBilling") ? readAddress(data, "billingAddress") : null,
        taxPosture: (formValue(data, "taxPosture") || previous?.taxPosture || "UNDECLARED") as BusinessProfileValues["taxPosture"],
        paymentPreference: (formValue(data, "paymentPreference") || previous?.paymentPreference || "UNSET") as BusinessProfileValues["paymentPreference"],
        invoicePrefixPreference: data.has("invoicePrefixPreference") ? formValue(data, "invoicePrefixPreference") || null : previous?.invoicePrefixPreference ?? null },
      taxRegistration: secureTax(data), bankInstructions: secureBank(data),
    };
    proposalForm.current = form;
    setPreview(body);
  }

  async function submit() {
    if (!view || !preview || busy) return;
    submitKey.current ??= crypto.randomUUID();
    const signal = request.current?.signal;
    setBusy(true); setNotice(""); setError(undefined);
    try {
      await client().proposeBusinessProfile(preview, { ...view.access, idempotencyKey: submitKey.current, signal });
      if (!signal?.aborted) { previewDialog.current?.close(); submitKey.current = undefined; await load("Change submitted for review."); }
    } catch (failure) {
      if (!signal?.aborted) {
        previewDialog.current?.close();
        const field = failure instanceof ApiError ? failure.envelope.details.field : undefined;
        if (typeof field === "string") {
          setError(field);
          const input = proposalForm.current?.elements.namedItem(field);
          if (input instanceof HTMLElement) input.focus();
        }
        setNotice(message(failure));
      }
    } finally { setBusy(false); }
  }

  async function decide() {
    if (!view || !decision || busy) return;
    const { proposal, input } = decision, signal = request.current?.signal;
    if (decisionKey.current?.id !== proposal.id || decisionKey.current.action !== input.action) {
      decisionKey.current = { key: crypto.randomUUID(), id: proposal.id, action: input.action };
    }
    setBusy(true);
    try {
      const result = await client().decideBusinessProfileProposal(proposal.id, input, { ...view.access, signal,
        ifMatch: `"${proposal.revision}"`, idempotencyKey: decisionKey.current.key });
      if (!signal?.aborted) { dialog.current?.close(); decisionKey.current = undefined; await load(`Change ${result.proposal.status.toLowerCase()}.`); }
    } catch (failure) {
      if (!signal?.aborted) { dialog.current?.close(); setDecision(undefined); setNotice(message(failure)); status.current?.focus(); }
    } finally { setBusy(false); }
  }

  async function more(list: "history" | "proposals") {
    if (!view || busy || !view[list].nextCursor) return;
    const api = client(), signal = request.current?.signal;
    const options = { ...view.access, signal }, cursor = view[list].nextCursor!;
    setBusy(true);
    try {
      if (list === "history") {
        const page = await api.listBusinessProfileHistory({ cursor }, options);
        if (!signal?.aborted) setView({ ...view, history: { ...page, items: [...view.history.items, ...page.items] } });
      } else {
        const page = await api.listBusinessProfileProposals({ cursor }, options);
        if (!signal?.aborted) setView({ ...view, proposals: { ...page, items: [...view.proposals.items, ...page.items] } });
      }
    } catch (failure) {
      if (!signal?.aborted) setNotice(message(failure));
    } finally { setBusy(false); }
  }

  const current = view?.profile.current, latest = view?.profile.latest;
  return <main className={styles.page}>
    <WorkspaceHeader title="Business profile">
      {view?.profile.capabilities.canPropose && <a href="#edit-profile">Edit profile</a>}
    </WorkspaceHeader>
    {(notice || loading) && <p tabIndex={-1} ref={status} role="status" className={styles.notice}>{loading ? "Loading business profile…" : notice}</p>}
    {!view && !loading && <div className={styles.grid}><Panel className={styles.panel}><button onClick={() => void load()}>Reload profile</button></Panel></div>}
    {view && <div className={styles.grid}>
      <div className={styles.details}>
        <Panel className={styles.panel} aria-labelledby="effective-profile"><h2 id="effective-profile">Effective profile</h2>
          <SectionLinks sections={[
            ...(view.profile.capabilities.canPropose ? [["edit-profile","Edit details"] as [string,string]] : []),
            ...(view.profile.capabilities.canPropose || view.profile.capabilities.canReview ? [["profile-proposals","Proposals"] as [string,string]] : []),
            ["profile-history","History"],
          ]} />
          {current ? <><div className={styles.subject}>
            <strong>{current.profile.tradeName}</strong><StatusBadge tone="success">Published</StatusBadge>
          </div>
          <Facts items={[
            ["Legal name",current.profile.legalName],
            ["Address",[current.profile.legalAddress.line1,current.profile.legalAddress.city,current.profile.legalAddress.countryCode].join(", ")],
            ["Region",[current.profile.locale,current.profile.timeZone].join(" / ")],
            ["Version",current.version],
            ["Effective",new Date(current.effectiveAt).toLocaleString()],
          ]} />
            {current.protectedIndicators && <p>Tax reference {current.protectedIndicators.taxRegistration === "PRESENT" ? "on file" : "unset"} · Bank instructions {current.protectedIndicators.bankInstructions === "PRESENT" ? "on file" : "unset"}</p>}
          </> : <p>No business profile is effective yet.</p>}
          <p>Statutory tax and invoicing are disabled.</p>
          {latest && latest.version !== current?.version && <p>Version {latest.version} is scheduled for {new Date(latest.effectiveAt).toLocaleString()}.</p>}
        </Panel>
        {view.profile.capabilities.canPropose && <Panel className={styles.panel} aria-labelledby="edit-profile"><h2 tabIndex={-1} id="edit-profile">Propose a change</h2>
          {latest && <p>Editing from version {latest.version}.</p>}
          <ProfileForm values={latest?.profile} name={view.name} capabilities={view.profile.capabilities} busy={busy} error={error}
            onChange={() => { submitKey.current = undefined; setError(undefined); }} onSubmit={review} />
        </Panel>}
      </div>
      <div className={styles.details}>
        {(view.profile.capabilities.canPropose || view.profile.capabilities.canReview) && <Panel className={styles.panel} aria-labelledby="profile-proposals">
          <h2 id="profile-proposals">Change proposals</h2>
          {view.proposals.items.length === 0 && <p>No proposals to show.</p>}
          {view.proposals.items.map(proposal => <article key={proposal.id} className={local.record}>
            <h3>{codes[proposal.status]}</h3><p>{proposal.requestedEffectiveAt ? new Date(proposal.requestedEffectiveAt).toLocaleString() : "Effective on approval"}</p>
            {proposal.requiresDistinctReviewer && <p>Requires a different reviewer.</p>}
            <Changes item={proposal} />
            <div className={local.actions}>
              {proposal.canDecide && <><button disabled={busy} onClick={() => setDecision({ proposal, input: { action: "PUBLISH", reason: "APPROVED" } })}>Approve change</button>
                <button disabled={busy} onClick={() => setDecision({ proposal, input: { action: "REJECT", reason: "NEEDS_CORRECTION" } })}>Reject</button></>}
              {proposal.canWithdraw && <button disabled={busy} onClick={() => setDecision({ proposal, input: { action: "WITHDRAW", reason: "WITHDRAWN_BY_MAKER" } })}>Withdraw</button>}
            </div>
          </article>)}
          {view.proposals.nextCursor && <button disabled={busy} onClick={() => void more("proposals")}>More proposals</button>}
        </Panel>}
        <Panel className={styles.panel} aria-labelledby="profile-history"><h2 id="profile-history">Version history</h2>
          {!view.history.items.length && <p>No versions have been published.</p>}
          {view.history.items.map(item => <article className={local.record} key={item.version.version}>
            <h3>Version {item.version.version}</h3><p>Effective {new Date(item.version.effectiveAt).toLocaleString()}</p><Changes item={item} />
          </article>)}
          {view.history.nextCursor && <button disabled={busy} onClick={() => void more("history")}>More versions</button>}
          <button disabled={busy} onClick={() => void load()}>Reload profile</button>
        </Panel>
      </div>
    </div>}
    {preview && <dialog ref={previewDialog} className={local.dialog} aria-labelledby="profile-preview-title" onCancel={event => { if (busy) event.preventDefault(); }}
      onClose={() => setPreview(undefined)}>
      <h2 id="profile-preview-title">Review profile change</h2>
      <p>{preview.profile.tradeName} · {preview.profile.legalName}</p>
      <p>{preview.profile.legalAddress.city}, {preview.profile.legalAddress.countryCode} · {preview.profile.timeZone}</p>
      <p>{preview.requestedEffectiveAt ? new Date(preview.requestedEffectiveAt).toLocaleString() : "Effective on approval"}</p>
      {preview.taxRegistration.mode !== "KEEP" && <p>Tax registration reference will {preview.taxRegistration.mode === "CLEAR" ? "be cleared" : "be replaced"}.</p>}
      {preview.bankInstructions.mode !== "KEEP" && <p>Bank instructions will {preview.bankInstructions.mode === "CLEAR" ? "be cleared" : "be replaced"}.</p>}
      <div className={local.actions}><button type="button" disabled={busy} onClick={() => previewDialog.current?.close()}>Back to editing</button>
        <button type="button" data-variant="primary" disabled={busy} onClick={() => void submit()}>Submit for review</button></div>
    </dialog>}
    {decision && <dialog ref={dialog} className={local.dialog} aria-labelledby="profile-decision-title" onCancel={event => { if (busy) event.preventDefault(); }} onClose={() => setDecision(undefined)}>
      <h2 id="profile-decision-title">Confirm {decision.input.action === "PUBLISH" ? "approval" : decision.input.action === "REJECT" ? "rejection" : "withdrawal"}</h2>
      <Changes item={decision.proposal} /><div className={local.actions}>
        <button type="button" disabled={busy} onClick={() => dialog.current?.close()}>Cancel</button>
        <button type="button" data-variant={decision.input.action === "PUBLISH" ? "primary" : "danger"}
          disabled={busy} onClick={() => void decide()}>Confirm decision</button>
      </div>
    </dialog>}
  </main>;
}
