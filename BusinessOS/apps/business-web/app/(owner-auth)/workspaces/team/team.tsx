"use client";
import { Icon } from "../navigation/icons";

import { WorkspaceHeader, useTaskShortcut } from "../navigation/workflows";
import { TaskDialog, DataTable, EmptyState, Panel, StatusBadge } from "@businessos/ui-web";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import type { FormEvent } from "react";
import { ApiError, BusinessOSApiClient } from "@businessos/api-client";
import type { BranchView, EmployeePage, EmployeeView, RoleAdministrationTemplatePage, StaffInvitationInput, StaffInvitationView } from "@businessos/api-contracts";
import styles from "../workspace.module.css";
import local from "./team.module.css";

const client = () => new BusinessOSApiClient(window.location.origin, () => "");
const inviteStates = { PENDING: "Pending acceptance", ACCEPTED: "Accepted", REVOKED: "Revoked", EXPIRED: "Expired" };
const deliveryStates = { QUEUED: "Queued", SENDING: "Sending", DELAYED: "Delivery delayed", DELIVERED: "Delivered to test mailbox",
  FAILED: "Delivery failed", CANCELLED: "Delivery cancelled" };
type View = { name: string; csrfToken: string; workspaceContextVersion: number; branches: BranchView[];
  roles: RoleAdministrationTemplatePage["items"] };
type Failed = { message: string; field?: string; signIn?: boolean; stepUp?: boolean };
type Action = "create" | "invite" | "revoke" | "offboard";

function problem(error: unknown): Failed {
  if (!(error instanceof ApiError)) return { message: "Connection interrupted. Try again." };
  const details = error.envelope.details;
  const field = details && typeof details.field === "string" ? details.field : undefined;
  if (error.status === 401) return { message: "Sign in again to open Team.", signIn: true };
  if (error.status === 403) return { message: "Team requires an authorized Owner with current passkey verification.", stepUp: true };
  if (error.status === 409) return { message: error.envelope.message + " Reload Team before starting another change." };
  if (error.status === 404) return { message: "This employee, invitation or branch is unavailable in the selected workspace." };
  if (error.envelope.code === "INVALID_ASSIGNMENT_EXPIRY") return { message: error.envelope.message, field: "assignmentExpiresAt" };
  if (error.status === 400 || error.status === 422) return { message: "Check the highlighted fields and try again.", field };
  if (error.status === 429) return { message: "The invitation limit was reached. Wait or revoke an outstanding invitation." };
  return { message: "Team is temporarily unavailable. Try again." };
}

const accessText = (employee: EmployeeView) => employee.employmentStatus === "TERMINATED" ? "Offboarded"
  : employee.memberId ? "Linked" : employee.invitation?.status === "PENDING" ? "Invited" : "Unlinked";
const revision = (value: number) => '"' + value + '"';

export function Team() {
  const [view, setView] = useState<View>();
  const [employees, setEmployees] = useState<EmployeeView[]>([]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [selected, setSelected] = useState<string>();
  const [showAdd, setShowAdd] = useState(false);
  const [name, setName] = useState("");
  const [busy, setBusy] = useState<Action>();
  const [loading, setLoading] = useState(true);
  const [failure, setFailure] = useState<Failed>();
  const [notice, setNotice] = useState("");
  const [reload, setReload] = useState(0);
  const requests = useRef<AbortController | null>(null);
  const keys = useRef<{ signature: string; value: string } | undefined>(undefined);
  const pending = useRef(false);
  const focus = useRef<HTMLHeadingElement>(null);
  const employee = employees.find(row => row.id === selected);
  const invite = employee?.invitation;
  const awaitingAcceptance = invite?.status === "PENDING";

  useEffect(() => {
    const controller = new AbortController();
    requests.current = controller;
    const { signal } = controller;
    const api = client();
    void (async () => {
      try {
        const [session, workspaces] = await Promise.all([api.getOwnerSession({ signal }), api.listWorkspaces({}, { signal })]);
        if (signal.aborted) return;
        if (session.state !== "ACTIVE") { setFailure({ message: "Sign in to open Team.", signIn: true }); return; }
        const current = workspaces.activeContext;
        const membership = workspaces.items.find(workspace => workspace.membershipId === current?.membershipId);
        if (!current || membership?.kind !== "OWNER") { setFailure({ message: "Select a workspace where you are an Owner." }); return; }
        if (session.assurance !== "ELEVATED") {
          setFailure({ message: "Verify with a passkey to manage employee access.", stepUp: true }); return;
        }
        const options = { signal, workspaceContextVersion: current.contextVersion };
        const [page, roles, branches] = await Promise.all([
          api.listEmployees({}, options), api.listRoleTemplates({}, options), api.listBranchSettings({}, options),
        ]);
        if (signal.aborted) return;
        setView({ name: membership.displayName, workspaceContextVersion: current.contextVersion,
          csrfToken: session.csrfToken, roles: roles.items, branches: branches.items.filter(row => row.status === "ACTIVE") });
        setEmployees(page.items); setNextCursor(page.nextCursor);
      } catch (error) {
        if (!signal.aborted) setFailure(problem(error));
      } finally {
        if (!signal.aborted) setLoading(false);
      }
    })();
    return () => controller.abort();
  }, [reload]);

  function refresh() {
    requests.current?.abort();
    keys.current = undefined;
    setName(""); setShowAdd(false); setNotice("");
    setFailure(undefined); setView(undefined); setEmployees([]); setSelected(undefined);
    setBusy(undefined); setLoading(true); setReload(value => value + 1); pending.current = false;
  }

  useEffect(() => {
    const channel = typeof BroadcastChannel === "function" ? new BroadcastChannel("businessos-workspace-context") : undefined;
    if (channel) channel.onmessage = () => refresh();
    return () => channel?.close();
  }, []);

  const selectedId = employee?.id;
  useEffect(() => { if (selectedId) focus.current?.focus(); }, [notice, selectedId]);

  useEffect(() => {
    if (!selectedId || !view || !awaitingAcceptance || busy) return;
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      void client().getEmployee(selectedId, { ...view, signal: controller.signal }).then(next => {
        if (!controller.signal.aborted) setEmployees(rows => rows.map(row => row.id === selectedId ? next : row));
      }).catch(error => {
        if (controller.signal.aborted) return;
        const issue = problem(error);
        setFailure(issue);
        if (issue.signIn || issue.stepUp || error instanceof ApiError && error.status === 409) {
          setView(undefined); setEmployees([]); setSelected(undefined);
        }
      });
    }, 1200);
    return () => { controller.abort(); window.clearTimeout(timer); };
  }, [awaitingAcceptance, busy, employee, selectedId, view]);

  async function action(
    actionName: Action, payload: unknown,
    run: (api: BusinessOSApiClient, request: { csrfToken: string; workspaceContextVersion: number; signal: AbortSignal; idempotencyKey: string }) => Promise<EmployeeView>,
  ) {
    const signal = requests.current?.signal;
    if (!view || !signal || pending.current) return;
    const signature = JSON.stringify([actionName, view.workspaceContextVersion, payload]);
    if (keys.current?.signature !== signature) keys.current = { signature, value: crypto.randomUUID() };
    pending.current = true;
    setBusy(actionName); setFailure(undefined); setNotice("");
    try {
      const row = await run(client(), { ...view, signal, idempotencyKey: keys.current.value });
      if (signal.aborted) return;
      setEmployees(previous => previous.some(item => item.id === row.id) ? previous.map(item => item.id === row.id ? row : item) : [...previous, row]);
      setSelected(actionName==="offboard"?undefined:row.id); setShowAdd(false); setName(""); keys.current = undefined;
      setNotice({ create: "Employee added.", invite: "Invitation queued.", revoke: "Invitation revoked.", offboard: "Employee offboarded." }[actionName]);
    } catch (error) {
      if (!signal.aborted) {
        const issue = problem(error);
        setFailure(issue);
        if (issue.signIn || issue.stepUp) { setView(undefined); setEmployees([]); setSelected(undefined); }
      }
    } finally {
      if (!signal.aborted) { pending.current = false; setBusy(undefined); }
    }
  }

  async function loadMore() {
    const signal = requests.current?.signal;
    if (!nextCursor || !view || !signal || loading) return;
    setLoading(true);
    try {
      const page: EmployeePage = await client().listEmployees({ cursor: nextCursor }, { ...view, signal });
      if (signal.aborted) return;
      setEmployees(previous => [...previous, ...page.items.filter(row => !previous.some(item => item.id === row.id))]);
      setNextCursor(page.nextCursor);
    } catch (error) {
      if (!signal.aborted) {
        const issue = problem(error);
        setFailure(issue);
        if (issue.signIn || issue.stepUp || error instanceof ApiError && error.status === 409) {
          setView(undefined); setEmployees([]); setSelected(undefined);
        }
      }
    } finally { if (!signal.aborted) setLoading(false); }
  }

  const noTeam = !loading && !view && !failure;
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState("");
  const [unlinked, setUnlinked] = useState(false);
  useTaskShortcut("#new", !!view && !busy, () => { setShowAdd(true); setSelected(undefined); });
  const visible = employees.filter(item => (!unlinked || accessText(item)==="Unlinked") &&
    (!filter || accessText(item)===filter) && item.displayName.toLocaleLowerCase().includes(search.trim().toLocaleLowerCase()));
  return <main className={styles.page} aria-busy={loading}>
    <WorkspaceHeader title="Employees" description="Manage your team and their workspace access.">
      {view && !showAdd && <button type="button" data-variant="primary" disabled={!!busy} onClick={() => { setShowAdd(true); setSelected(undefined); }}><Icon name="plus" size={18}/>Add employee</button>}
    </WorkspaceHeader>
    {failure && <div className={styles.notice} role="alert">{failure.message}{" "}
      {failure.signIn ? <Link href="/sign-in">Sign in</Link> : failure.stepUp ? <Link href="/account">Verify with a passkey</Link>
        : <button type="button" disabled={!!busy} onClick={refresh}>Reload Team</button>}</div>}
    {notice && <p role="status" className={styles.notice}>{notice}</p>}
    {loading && <p role="status" className={styles.notice}>Loading Team…</p>}
    {noTeam && <p className={styles.notice}>Team is unavailable for this workspace.</p>}
    {view && <div className={local.directory}>
      <Panel className={styles.panel} aria-labelledby="employees-title">
        <div id="employees-title" className={styles.tabs}>
          <button aria-pressed={!unlinked} onClick={()=>setUnlinked(false)}>All employees ({employees.length}{nextCursor?"+":""})</button>
          <button aria-pressed={unlinked} onClick={()=>{setUnlinked(true);setFilter("");}}>Not linked ({employees.filter(item=>accessText(item)==="Unlinked").length}{nextCursor?"+":""})</button>
        </div>

        {showAdd && <TaskDialog title="Add employee" busy={!!busy} onDismiss={()=>{setShowAdd(false);setName("");}}>
          <p>Create an employee record for your business.</p>
          {failure && <p role="alert">{failure.message}</p>}
          <form className={styles.form} onSubmit={event => {
          event.preventDefault();
          if (name.trim()) void action("create", name.trim(), (api, options) => api.createEmployee({ displayName: name.trim() }, options));
        }}>
          <label>Display name<input autoFocus required maxLength={120} value={name} disabled={!!busy}
            aria-invalid={failure?.field === "displayName"} onChange={event => setName(event.target.value)} /></label>
          <div className={styles.actions}><button type="submit" data-variant="primary" disabled={!!busy || !name.trim()}>Save employee</button>
            <button type="button" disabled={!!busy} onClick={() => { setShowAdd(false); setName(""); }}>Cancel</button></div>
        </form></TaskDialog>}
        {!!employees.length && <div className={styles.actions}><label className={styles.form}>Find an employee
          <input type="search" placeholder="Search loaded employees" value={search} onChange={e=>setSearch(e.target.value)} />
        </label><label className={styles.form}>Workspace access
          <select value={filter} disabled={unlinked} onChange={e=>setFilter(e.target.value)}>
            <option value="">All access statuses</option>
            {["Linked","Unlinked","Invited","Offboarded"].map(v=><option key={v}>{v}</option>)}
          </select></label></div>}
        {visible.length ? <DataTable label="Team directory" rows={visible} rowKey={row => row.id}
          columns={[
            { name: "Employee", render: row => <strong className={local.person}><span aria-hidden="true">{row.displayName.split(/\s+/).slice(0,2).map(n=>n[0]).join("").toUpperCase()}</span>{row.displayName}</strong> },
            { name: "Workspace access", render: row => <StatusBadge tone={row.memberId && row.employmentStatus==="ACTIVE"?"success":"neutral"}>{accessText(row)}</StatusBadge> },
            { name: "Invite branch", render: row => view.branches.find(b=>b.id===row.invitation?.branchId)?.name ?? "-" },
            { name: "Invite role", render: row => view.roles.find(r=>r.code===row.invitation?.roleCode)?.displayName ?? "-" },
            { name: "Details", numeric: true, render: row =>
              <button type="button" data-variant="ghost" aria-pressed={selected === row.id} disabled={!!busy}
                aria-label={"Manage " + row.displayName}
                onClick={() => { setSelected(row.id); setFailure(undefined); setNotice(""); setShowAdd(false); }}>{accessText(row)==="Unlinked"?"Invite employee":"Manage"}</button> },
          ]} /> : employees.length ? <p role="status">No matches in the loaded employees.</p> :
            <EmptyState title="No employees yet.">Add an employee to prepare an invitation and choose branch access.</EmptyState>}
        {nextCursor && <button type="button" disabled={loading || !!busy} onClick={() => void loadMore()}>Load more employees</button>}
      </Panel>
      <p className={local.meta}>Employee records and workspace access are managed separately. Invite an employee when they need to sign in.</p>
      {employee && <TaskDialog drawer title={accessText(employee)==="Unlinked"?"Invite employee":"Manage employee"} busy={!!busy}
        onDismiss={()=>{setSelected(undefined);setFailure(undefined);}}>
        {failure && <p role="alert">{failure.message}</p>}
        {notice && <p role="status">{notice}</p>}
        <Panel className={styles.panel + " " + local.detail} aria-labelledby="employee-name">
        <h2 id="employee-name" data-initial-focus="" ref={focus} tabIndex={-1}>{employee.displayName}</h2>
        <p className={local.meta}>{accessText(employee)}</p>
        {invite && <InvitationSummary invitation={invite} view={view} />}
        {employee.employmentStatus === "ACTIVE" && <>
          {invite?.status === "PENDING" && <button type="button" disabled={!!busy} onClick={() => void action("revoke", [invite.id, invite.version], async (api, options) => {
            await api.revokeStaffInvitation(invite.id, { reasonCode: "INVITE_REPLACED" }, { ...options, ifMatch: revision(invite.version) });
            return api.getEmployee(employee.id, options);
          })}>Revoke invitation</button>}
          {!employee.memberId && invite?.status !== "PENDING" && <InviteForm key={employee.id} view={view} busy={!!busy}
            field={failure?.field} send={input => void action("invite", [employee.id, employee.version, input], async (api, options) => {
              await api.inviteEmployee(employee.id, input, { ...options, ifMatch: revision(employee.version) });
              return api.getEmployee(employee.id, options);
            })} />}
          <OffboardForm key={employee.id} busy={!!busy} offboard={reasonCode => void action("offboard", [employee.id, employee.version, reasonCode],
            (api, options) => api.offboardEmployee(employee.id, { reasonCode, acknowledged: true }, { ...options, ifMatch: revision(employee.version) }))} />
        </>}
      </Panel></TaskDialog>}
    </div>}
  </main>;
}

function InvitationSummary({ invitation, view }: { invitation: StaffInvitationView; view: View }) {
  return <dl className={local.info}>
    <div><dt>Invitation</dt><dd>{inviteStates[invitation.status]}</dd></div>
    <div><dt>Delivery</dt><dd role="status">{deliveryStates[invitation.deliveryStatus]}</dd></div>
    <div><dt>Branch</dt><dd>{view.branches.find(branch => branch.id === invitation.branchId)?.name ?? "Archived or unavailable"}</dd></div>
    <div><dt>Role</dt><dd>{view.roles.find(role => role.code === invitation.roleCode)?.displayName ?? invitation.roleCode}</dd></div>
    <div><dt>Invite expires</dt><dd>{new Date(invitation.expiresAt).toLocaleString()}</dd></div>
    <div><dt>Access expires</dt><dd>{new Date(invitation.assignmentExpiresAt).toLocaleString()}</dd></div>
  </dl>;
}

function InviteForm({ view, busy, field, send }: { view: View; busy: boolean; field?: string; send: (input: StaffInvitationInput) => void }) {
  const [email, setEmail] = useState(""), [branchId, setBranch] = useState("");
  const [roleCode, setRole] = useState<StaffInvitationInput["roleCode"] | "">("");
  const [expiresAt, setExpires] = useState(""), [unit, setUnit] = useState(""), [quantity, setQuantity] = useState("");
  const [confirmed, confirm] = useState(false), [validation, setValidation] = useState("");
  const template = view.roles.find(role => role.code === roleCode);
  const manager = template?.limitKind === "STOCK_QUANTITY";
  if (!view.branches.length || !view.roles.length) return <p>Add an active branch and enable a reviewed role before inviting an employee.</p>;
  function submit(event: FormEvent) {
    event.preventDefault();
    if (!roleCode || !confirmed) return;
    const end = new Date(expiresAt);
    if (!Number.isFinite(+end) || +end <= Date.now() + 86400000 || +end > Date.now() + 90 * 86400000) {
      setValidation("Choose an access expiry between 24 hours and 90 days from now.");
      return;
    }
    setValidation("");
    send({ email, branchId, roleCode, roleRevision: 1, assignmentExpiresAt: end.toISOString(),
      maxApprovalQuantity: manager ? quantity : null, approvalUnitCode: manager ? unit : null });
  }

  return <form className={styles.form} onSubmit={submit} aria-labelledby="invite-title">
    <h3 id="invite-title">Invite employee</h3>
    <label>Verified email address<input type="email" autoComplete="off" required maxLength={254} disabled={busy} value={email}
      aria-invalid={field === "email"} onChange={event => { setEmail(event.target.value); confirm(false); }} /></label>
    <div className={local.field}><label htmlFor="invite-branch">Branch</label><select id="invite-branch" required disabled={busy} value={branchId} aria-invalid={field === "branchId"}
      onChange={event => { setBranch(event.target.value); confirm(false); }}>
      <option value="">Select branch</option>{view.branches.map(branch => <option key={branch.id} value={branch.id}>{branch.name}</option>)}
    </select></div>
    <div className={local.field}><label htmlFor="invite-role">Branch role</label><select id="invite-role" required disabled={busy} value={roleCode} aria-invalid={field === "roleCode"}
      onChange={event => { setRole(event.target.value as typeof roleCode); setUnit(""); setQuantity(""); confirm(false); }}>
      <option value="">Select role</option>{view.roles.map(role => <option key={role.code} value={role.code}>{role.displayName}</option>)}
    </select></div>
    {manager && <>
      <label>Stock approval limit<input required inputMode="decimal" value={quantity} disabled={busy} aria-invalid={field === "maxApprovalQuantity"}
        onChange={event => { setQuantity(event.target.value); confirm(false); }} /></label>
      <div className={local.field}><label htmlFor="invite-unit">Approval unit</label><select id="invite-unit" required value={unit} disabled={busy} aria-invalid={field === "approvalUnitCode"}
        onChange={event => { setUnit(event.target.value); confirm(false); }}><option value="">Select unit</option>
        {template.approvalUnitCodes.map(code => <option key={code} value={code}>{code}</option>)}</select></div>
    </>}
    <label>Access expires<input required type="datetime-local" value={expiresAt} disabled={busy} aria-describedby="expiry-help"
      aria-invalid={!!validation || field === "assignmentExpiresAt"}
      onChange={event => { setExpires(event.target.value); confirm(false); setValidation(""); }} /></label>
    <p id="expiry-help" className={local.controlHelp}>Use your local time. The invitation expires after 24 hours.</p>
    {validation && <p role="alert" className={styles.notice}>{validation}</p>}
    <label className={local.confirmation}><input type="checkbox" required disabled={busy} checked={confirmed}
      onChange={event => confirm(event.target.checked)} /><span>Confirm the branch, role and access expiry.</span></label>
    <button type="submit" disabled={busy || !confirmed}>{busy ? "Saving…" : "Send invitation"}</button>
  </form>;
}

function OffboardForm({ busy, offboard }: { busy: boolean; offboard: (reason: "EMPLOYMENT_ENDED" | "ACCESS_REMOVED") => void }) {
  const [open, setOpen] = useState(false), [confirmed, confirm] = useState(false);
  const [reason, setReason] = useState<"EMPLOYMENT_ENDED" | "ACCESS_REMOVED">("EMPLOYMENT_ENDED");
  if (!open) return <button type="button" disabled={busy} onClick={() => setOpen(true)}>Offboard employee</button>;
  return <TaskDialog title="Offboard employee" busy={busy} onDismiss={()=>{setOpen(false);confirm(false);}}>
    <form className={styles.form} onSubmit={event => { event.preventDefault(); if (confirmed) offboard(reason); }}>
    <p>Remove all access to this workspace. The employee record stays in history.</p>
    <div className={local.field}><label htmlFor="offboard-reason">Reason</label><select id="offboard-reason" value={reason} disabled={busy} onChange={event => setReason(event.target.value as typeof reason)}>
      <option value="EMPLOYMENT_ENDED">Employment ended</option><option value="ACCESS_REMOVED">Access removed</option>
    </select></div>
    <label className={local.confirmation}><input type="checkbox" required disabled={busy} checked={confirmed}
      onChange={event => confirm(event.target.checked)} /><span>Confirm removal of workspace access.</span></label>
    <div className={styles.actions}><button type="submit" data-variant="danger" disabled={busy || !confirmed}>Confirm offboarding</button>
      <button type="button" disabled={busy} onClick={() => { setOpen(false); confirm(false); }}>Cancel</button></div>
  </form></TaskDialog>;
}
