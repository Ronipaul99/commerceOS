"use client";

import { WorkspaceHeader } from "../navigation/workflows";
import { Panel, StatusBadge } from "@businessos/ui-web";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import type { FormEvent } from "react";
import { ApiError, BusinessOSApiClient } from "@businessos/api-client";
import type {
  AssignableRoleMemberPage, BranchPage, EffectiveRolePermissionPage, RoleAdministrationTemplatePage,
  RoleAssignmentPage, RoleAssignmentView, RoleGrantInput, RoleRevokeInput,
} from "@businessos/api-contracts";
import styles from "../workspace.module.css";
import local from "./roles.module.css";

type Authority = { csrfToken: string; workspaceContextVersion: number };
type AdminView = { roles: RoleAdministrationTemplatePage; members: AssignableRoleMemberPage; branches: BranchPage; history: RoleAssignmentPage };
type View = { access: Authority; permissions: EffectiveRolePermissionPage; admin?: AdminView };
type WriteOptions = Authority & { idempotencyKey: string; ifMatch: string; signal?: AbortSignal };
type Confirmation = { kind: "grant"; input: RoleGrantInput; version: number; branch: string; member: string; role: string } |
  { kind: "revoke"; assignment: RoleAssignmentView };
const api = () => new BusinessOSApiClient(window.location.origin, () => "");
const channelName = "businessos-workspace-context";
const configuredLabels: Record<RoleGrantInput["roleCode"], string> = {
  CASHIER_SALES: "Cashier — sales only", BRANCH_MANAGER_STOCK: "Branch manager — stock approval",
};
const permissionText: Record<string, string> = {
  "branch.read": "View branch directory", "register.read": "View registers",
  "sale.read": "View sales", "sale.create": "Create sales", "stock.read": "View stock", "stock.approve": "Approve stock requests",
};
const conditionText: Record<string, string> = {
  ACTIVE_REGISTER: "Active register", ASSIGNED_SHIFT: "Assigned shift",
  DISTINCT_MAKER: "Different requester", APPROVAL_LIMIT: "Configured approval limit",
};

function describe(error: unknown) {
  if (error instanceof ApiError) {
    if (error.status === 401) return "Your session ended. Sign in again.";
    if (error.status === 403) return "This action is unavailable with your current workspace access.";
    if (error.status === 404) return "That record is unavailable in this workspace.";
    if (error.status === 409) return error.envelope.code === "VERSION_CONFLICT"
      ? "Permissions changed. Reload the workspace and confirm the action again." : error.envelope.message;
    if (error.status === 400 || error.status === 422) return "Check the member, branch, role and approval limit.";
    if (error.status === 429) return "Too many requests. Try again shortly.";
  }
  return "Permissions are temporarily unavailable. Try again.";
}

function mergePage<K extends keyof AdminView>(view: AdminView, key: K, page: AdminView[K]): AdminView {
  return { ...view, [key]: { ...page, items: [...view[key].items, ...page.items] } };
}

export function RoleAdministration() {
  const [view, setView] = useState<View>();
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [role, setRole] = useState("");
  const [confirmation, setConfirmation] = useState<Confirmation>();
  const request = useRef<AbortController | undefined>(undefined);
  const retry = useRef<{ fingerprint: string; key: string } | undefined>(undefined);
  const waiting = useRef(false);
  const dialog = useRef<HTMLDialogElement>(null);
  const noticeRef = useRef<HTMLParagraphElement>(null);
  const returnFocus = useRef<HTMLElement | null>(null);

  const load = useCallback(async (success?: string) => {
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    const { signal } = controller;
    setView(undefined);
    setLoading(true);
    setConfirmation(undefined);
    try {
      const client = api();
      const [session, workspaces] = await Promise.all([client.getOwnerSession({ signal }), client.listWorkspaces({}, { signal })]);
      if (signal.aborted) return;
      if (session.state !== "ACTIVE") { setNotice("Sign in again to see your permissions."); return; }
      if (!workspaces.activeContext) { setNotice("Select a workspace to see your permissions."); return; }
      const access = { csrfToken: session.csrfToken, workspaceContextVersion: workspaces.activeContext.contextVersion };
      const options = { ...access, signal };
      const permissions = await client.listEffectiveRolePermissions({}, options);
      if (signal.aborted) return;
      if (!permissions.canManageRoles) {
        setView({ access, permissions });
      } else {
        const [roles, members, branches, history] = await Promise.all([
          client.listRoleTemplates({}, options), client.listAssignableRoleMembers({}, options),
          client.listBranchSettings({}, options), client.listRoleAssignments({}, options),
        ]);
        if (signal.aborted) return;
        setView({ access, permissions, admin: { roles, members, branches, history } });
      }
      if (success) setNotice(success);
    } catch (error) {
      if (!signal.aborted) setNotice(describe(error));
    } finally {
      if (!signal.aborted) setLoading(false);
    }
  }, []);

  useEffect(() => {
    const reload = () => { retry.current = undefined; setNotice(""); void load(); };
    reload();
    const channel = typeof BroadcastChannel === "undefined" ? undefined : new BroadcastChannel(channelName);
    channel?.addEventListener("message", reload);
    window.addEventListener("focus", reload);
    return () => { request.current?.abort(); channel?.close(); window.removeEventListener("focus", reload); };
  }, [load]);

  useEffect(() => {
    if (!confirmation || !dialog.current) return;
    dialog.current.showModal();
  }, [confirmation]);

  function close() {
    if (waiting.current) return;
    dialog.current?.close();
    setConfirmation(undefined);
    requestAnimationFrame(() => returnFocus.current?.focus());
  }

  function confirmGrant(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!view?.admin || waiting.current) return;
    const data = new FormData(event.currentTarget);
    const member = view.admin.members.items.find(item => item.membershipId === data.get("member"));
    const branch = view.admin.branches.items.find(item => item.id === data.get("branch") && item.status === "ACTIVE");
    const template = view.admin.roles.items.find(item => item.code === data.get("role"));
    if (!member || !branch || !template) { setNotice("Choose a member, role and active branch."); return; }
    const limited = template.limitKind === "STOCK_QUANTITY";
    const quantity = limited ? String(data.get("quantity") ?? "").trim() : null;
    const unit = limited ? String(data.get("unit") ?? "").trim() : null;
    if (limited && (!quantity || !unit || !template.approvalUnitCodes.includes(unit))) {
      setNotice("Enter the approval limit and choose a configured unit.");
      return;
    }
    returnFocus.current = event.currentTarget.querySelector("button[type=submit]");
    setNotice("");
    setConfirmation({ kind: "grant", version: member.version, branch: branch.name, member: member.label, role: template.displayName,
      input: { membershipId: member.membershipId, branchId: branch.id, roleCode: template.code, roleRevision: template.revision,
        maxApprovalQuantity: quantity, approvalUnitCode: unit } });
  }

  async function change(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!confirmation || !view?.admin || waiting.current) return;
    const reasonCode = String(new FormData(event.currentTarget).get("reason") ?? "") as RoleRevokeInput["reasonCode"];
    const mutation = confirmation.kind === "grant" ? confirmation : { ...confirmation, reasonCode };
    const version = confirmation.kind === "grant" ? confirmation.version : confirmation.assignment.version;
    const controller = request.current;
    const fingerprint = JSON.stringify([view.access.workspaceContextVersion, mutation]);
    if (retry.current?.fingerprint !== fingerprint) retry.current = { fingerprint, key: crypto.randomUUID() };
    const options: WriteOptions = { ...view.access, idempotencyKey: retry.current.key, ifMatch: '"' + version + '"', signal: controller?.signal };
    waiting.current = true;
    setBusy(true);
    try {
      const client = api();
      if (confirmation.kind === "grant") await client.grantWorkspaceRole(confirmation.input, options);
      else await client.revokeWorkspaceRole(confirmation.assignment.id, { reasonCode }, options);
      retry.current = undefined;
      if (!controller?.signal.aborted) {
        dialog.current?.close();
        await load(confirmation.kind === "grant" ? "Role assigned." : "Role revoked.");
        requestAnimationFrame(() => noticeRef.current?.focus());
      }
    } catch (error) {
      if (!controller?.signal.aborted) {
        if (error instanceof ApiError && error.status < 500 && error.status !== 429) retry.current = undefined;
        if (error instanceof ApiError && [401, 403, 409].includes(error.status)) {
          dialog.current?.close();
          await load();
          setNotice(describe(error));
        } else {
          setNotice(describe(error));
        }
        requestAnimationFrame(() => noticeRef.current?.focus());
      }
    } finally { waiting.current = false; setBusy(false); }
  }

  async function more(key: keyof AdminView | "permissions") {
    if (!view || busy || loading) return;
    const controller = request.current;
    const options = { ...view.access, signal: controller?.signal };
    const service = api();
    setBusy(true);
    try {
      const cursor = key === "permissions" ? view.permissions.nextCursor : view.admin?.[key].nextCursor;
      if (!cursor) return;
      if (key === "permissions") {
        const page = await service.listEffectiveRolePermissions({ cursor }, options);
        if (!controller?.signal.aborted) setView({ ...view, permissions: { ...page, items: [...view.permissions.items, ...page.items] } });
      } else if (view.admin) {
        const page = await ({
          roles: () => service.listRoleTemplates({ cursor }, options), members: () => service.listAssignableRoleMembers({ cursor }, options),
          branches: () => service.listBranchSettings({ cursor }, options), history: () => service.listRoleAssignments({ cursor }, options),
        }[key])();
        if (!controller?.signal.aborted) setView({ ...view, admin: mergePage(view.admin, key, page) });
      }
    } catch (error) {
      if (!controller?.signal.aborted) { await load(); setNotice(describe(error)); }
    } finally { setBusy(false); }
  }

  const admin = view?.admin;
  const selectedRole = admin?.roles.items.find(item => item.code === role);
  const available = admin?.branches.items.filter(item => item.status === "ACTIVE") ?? [];
  const choice = (id: string) => admin?.branches.items.find(item => item.id === id)?.name ?? "Branch " + id.slice(0, 8);
  const subject = (id: string) => admin?.members.items.find(item => item.membershipId === id)?.label ?? "Member " + id.slice(0, 8);
  const disabled = busy || loading;

  return <main className={styles.page}>
    <WorkspaceHeader title="Roles and permissions">
      {admin && <a href="#assign-role">Assign access</a>}
    </WorkspaceHeader>
    <p className={styles.notice} ref={noticeRef} tabIndex={-1} role="status">
      {loading ? "Loading permissions…" : notice || (admin ? "" : "Read-only permission view.")}
      {!view && !loading && <> <Link href="/sign-in">Sign in</Link></>}
    </p>
    <div className={styles.grid}>
      <div className={styles.details}>
        {admin && <Panel className={styles.panel} aria-labelledby="history">
          <div className={styles.actions}><h2 id="history">Assignments</h2><a href="#own-permissions">Check my access</a></div>
          {admin.history.items.length ? <ul className={local.records}>{admin.history.items.map(assignment =>
            <li key={assignment.id}>
              <strong>{configuredLabels[assignment.roleCode]}</strong>
              <span>{subject(assignment.membershipId)} · {choice(assignment.branchId)}</span>
              <span><StatusBadge tone={assignment.status === "ACTIVE" ? "success" : "neutral"}>{assignment.status === "ACTIVE" ? "Active" : "Revoked"}</StatusBadge>
                {assignment.maxApprovalQuantity && " · " + assignment.maxApprovalQuantity + " " + assignment.approvalUnitCode}</span>
              {assignment.status === "ACTIVE" && <button disabled={disabled} onClick={event => {
                returnFocus.current = event.currentTarget;
                setNotice("");
                setConfirmation({ kind: "revoke", assignment });
              }}>Revoke {configuredLabels[assignment.roleCode]}</button>}
            </li>)}</ul> : <p>No role assignments in this workspace.</p>}
          {admin.history.nextCursor && <button disabled={disabled} onClick={() => void more("history")}>More assignments</button>}
        </Panel>}
        <Panel className={styles.panel} aria-labelledby="own-permissions">
          <h2 id="own-permissions">Your permissions</h2>
          {view?.permissions.items.length ? <ul className={local.records}>{view.permissions.items.map(permission =>
            <li key={[permission.roleCode, permission.resource, permission.action, permission.branchId].join(":")}>
              <strong>{permissionText[permission.resource + "." + permission.action]}</strong>
              <span>{configuredLabels[permission.roleCode]}{permission.branchId && " · " + choice(permission.branchId)}</span>
              {permission.maxApprovalQuantity && <span>Up to {permission.maxApprovalQuantity} {permission.approvalUnitCode}</span>}
              {permission.conditions.length > 0 && <span>{permission.conditions.map(condition => conditionText[condition]).join(" · ")}</span>}
            </li>)}</ul> : <p>{view ? "No branch roles are assigned to you." : "Select a workspace to load permissions."}</p>}
          {view?.permissions.nextCursor && <button disabled={disabled} onClick={() => void more("permissions")}>More permissions</button>}
          <button disabled={disabled} onClick={() => { setNotice(""); void load(); }}>Reload permissions</button>
        </Panel>
      </div>
      {admin && <Panel className={styles.panel} aria-labelledby="assign-role">
        <h2 tabIndex={-1} id="assign-role">Assign a role</h2>
        {!admin.members.items.length && <p>No active members are available.</p>}
        {!available.length && <p>No active branches on this page. <Link href="/workspaces/branches">Branch settings</Link></p>}
        <form className={styles.form} onSubmit={confirmGrant}>
          <fieldset className={local.fields} disabled={disabled}>
            <label htmlFor="role-member">Member</label>
            <select id="role-member" name="member" required defaultValue="">
              <option value="" disabled>Choose a member</option>
              {admin.members.items.map(item => <option key={item.membershipId} value={item.membershipId}>{item.label}</option>)}
            </select>
            {admin.members.nextCursor && <button type="button" onClick={() => void more("members")}>More members</button>}
            <label htmlFor="role-template">Role</label>
            <select id="role-template" name="role" value={role} required onChange={event => setRole(event.target.value)}>
              <option value="" disabled>Choose a role</option>
              {admin.roles.items.map(item => <option key={item.code} value={item.code}>{item.displayName}</option>)}
            </select>
            {admin.roles.nextCursor && <button type="button" onClick={() => void more("roles")}>More roles</button>}
            <label htmlFor="role-branch">Branch</label>
            <select id="role-branch" name="branch" required defaultValue="">
              <option value="" disabled>Choose a branch</option>
              {available.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
            </select>
            {admin.branches.nextCursor && <button type="button" onClick={() => void more("branches")}>More branches</button>}
            {selectedRole?.limitKind === "STOCK_QUANTITY" && <>
              <label htmlFor="role-quantity">Stock approval limit</label>
              <input id="role-quantity" name="quantity" inputMode="decimal" maxLength={21} pattern="[0-9]{1,14}([.][0-9]{1,6})?" required />
              <label htmlFor="role-unit">Approval unit</label>
              <select id="role-unit" name="unit" required defaultValue="">
                <option value="" disabled>Choose a unit</option>
                {selectedRole.approvalUnitCodes.map(unit => <option key={unit} value={unit}>{unit}</option>)}
              </select>
              {!selectedRole.approvalUnitCodes.length && <p>No approval unit is configured.</p>}
            </>}
            {selectedRole && <ul className={local.preview} aria-label="Role permissions">
              {selectedRole.permissions.map(item => <li key={item.resource + item.action}>
                {permissionText[item.resource + "." + item.action]}
              </li>)}
            </ul>}
            <button type="submit" disabled={!available.length || !admin.members.items.length ||
              (selectedRole?.limitKind === "STOCK_QUANTITY" && !selectedRole.approvalUnitCodes.length)}>Review assignment</button>
          </fieldset>
        </form>
      </Panel>}
    </div>
    {confirmation && <dialog className={local.dialog} ref={dialog} aria-labelledby="confirm-role"
      onCancel={event => { event.preventDefault(); close(); }}>
      <h2 id="confirm-role">{confirmation.kind === "grant" ? "Confirm role assignment" : "Confirm revocation"}</h2>
      <form className={styles.form} onSubmit={change}>
        <fieldset className={local.fields} disabled={busy}>
          {confirmation.kind === "grant" ? <>
            <p>{confirmation.member} · {confirmation.role} · {confirmation.branch}</p>
            {confirmation.input.maxApprovalQuantity && <p>Approval limit {confirmation.input.maxApprovalQuantity} {confirmation.input.approvalUnitCode}</p>}
          </> : <>
            <p>{configuredLabels[confirmation.assignment.roleCode]} · {choice(confirmation.assignment.branchId)}</p>
            <label htmlFor="revoke-reason">Reason for revocation</label>
            <select id="revoke-reason" name="reason" defaultValue="ACCESS_REMOVED">
              <option value="ACCESS_REMOVED">Access removed</option><option value="RESPONSIBILITY_CHANGED">Responsibility changed</option>
              <option value="INCORRECT_ASSIGNMENT">Incorrect assignment</option>
            </select>
          </>}
          {notice && <p role="alert">{notice}</p>}
          <button type="submit" data-variant={confirmation.kind === "revoke" ? "danger" : "primary"}>
            {confirmation.kind === "grant" ? "Assign role" : "Revoke role"}
          </button>
          <button type="button" onClick={close}>Cancel</button>
        </fieldset>
      </form>
    </dialog>}
  </main>;
}
