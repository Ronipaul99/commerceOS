"use client";

import { WorkspaceHeader } from "../navigation/workflows";
import { DataTable, Panel, StatusBadge, SectionLinks } from "@businessos/ui-web";

import Link from "next/link";
import { useCallback, useEffect, useId, useRef, useState } from "react";
import type { FormEvent } from "react";
import { ApiError, BusinessOSApiClient } from "@businessos/api-client";
import type { BranchChildPage, BranchChildView, BranchPage, BranchUpdateInput, BranchView } from "@businessos/api-contracts";
import styles from "../workspace.module.css";
import local from "./settings.module.css";

type Resource = "locations" | "registers";
type Listing = { locations: BranchChildPage; registers: BranchChildPage };
type View = { csrfToken: string; workspaceContextVersion: number; tenant: string; directory: BranchPage };
const api = () => new BusinessOSApiClient(window.location.origin, () => "");
const value = (form: FormData, name: string) => String(form.get(name) ?? "").trim();
const match = (version: number) => '"' + version + '"';
const emptyPage = (): BranchChildPage => ({ items: [], canManage: false, nextCursor: null });
const subjects = { locations: "location", registers: "register" };
const resourceKinds = ["locations", "registers"] as const;

function Fields({ prefix, initial, code = true }: { prefix: string; initial?: { name: string }; code?: boolean }) {
  return <>
    {code && <label>{prefix} code <input name={prefix + "-code"} required maxLength={32} pattern="[A-Z0-9][A-Z0-9_\-]{0,31}" /></label>}
    <label>{prefix} name <input name={prefix + "-name"} required maxLength={120} defaultValue={initial?.name} /></label>
  </>;
}

function LocationKind({ selected }: { selected?: string }) {
  const id = useId();
  return <div className={local.field}><label htmlFor={id}>Location type</label><select id={id} name="kind" defaultValue={selected ?? "WAREHOUSE"}>
    <option value="WAREHOUSE">Warehouse</option><option value="IN_STORE">In-store</option>
  </select></div>;
}

function LocationField({ title, name, locations, selected }: { title: string; name: string; locations: BranchChildView[]; selected?: string }) {
  const id = useId();
  return <div className={local.field}><label htmlFor={id}>{title}</label><select id={id} name={name} defaultValue={selected ?? ""} required>
    <option value="" disabled>Choose a location</option>
    {selected && !locations.some(row => row.id === selected) && <option value={selected}>Current location</option>}
    {locations.map(row => <option key={row.id} value={row.id}>{row.name}</option>)}
  </select></div>;
}

function messageFor(error: unknown) {
  if (error instanceof ApiError) {
    if (error.status === 401) return "Your session ended. Sign in to continue.";
    if (error.status === 403) return "This action is unavailable for your current workspace access.";
    if (error.status === 404) return "This record is unavailable in this workspace.";
    if (error.status === 409 && error.envelope.code === "VERSION_CONFLICT") return "The settings changed. Reload and review before saving again.";
    if (error.status === 409) return error.envelope.message;
    if (error.status === 400) return "Check your settings and try again.";
    if (error.status === 429) return "Too many requests. Try again in a moment.";
  }
  return "The request couldn’t be confirmed. Try again.";
}

export function BranchSettings() {
  const [view, setView] = useState<View>();
  const [branch, setBranch] = useState<BranchView>();
  const [listing, setListing] = useState<Listing>({ locations: emptyPage(), registers: emptyPage() });
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [editChild, setEditChild] = useState<{ resource: Resource; id: string }>();
  const [confirm, setConfirm] = useState("");
  const active = useRef<AbortController | undefined>(undefined);
  const mutation = useRef<{ fingerprint: string; key: string } | undefined>(undefined);
  const pending = useRef(false);
  const branchHeading = useRef<HTMLHeadingElement>(null);

  const open = useCallback(async (branchId: string, current: View, signal: AbortSignal) => {
    const service = api();
    const options = { signal, workspaceContextVersion: current.workspaceContextVersion };
    const [selected, locations, registers] = await Promise.all([
      service.getBranchSettings(branchId, options),
      service.listBranchChildren(branchId, "locations", {}, options),
      service.listBranchChildren(branchId, "registers", {}, options),
    ]);
    if (!signal.aborted) {
      setBranch(selected);
      setListing({ locations, registers });
    }
  }, []);

  const refresh = useCallback(async (branchId?: string, expectedVersion?: number) => {
    active.current?.abort();
    const controller = new AbortController();
    active.current = controller;
    const signal = controller.signal;
    setView(undefined);
    setBranch(undefined);
    setConfirm("");
    setEditChild(undefined);
    setLoading(true);
    try {
      const service = api();
      const [session, workspaces] = await Promise.all([service.getOwnerSession({ signal }), service.listWorkspaces({}, { signal })]);
      if (session.state !== "ACTIVE") { setMessage("Sign in again to manage branch settings."); return; }
      const selected = workspaces.activeContext;
      if (!selected) { setMessage("Select a workspace before opening branch settings."); return; }
      const options = { signal, workspaceContextVersion: selected.contextVersion };
      const [workspace, directory] = await Promise.all([
        service.getCurrentWorkspace(options), service.listBranchSettings({}, options),
      ]);
      if (signal.aborted) return;
      const current = { csrfToken: session.csrfToken, workspaceContextVersion: selected.contextVersion,
        directory, tenant: workspace.tenant.displayName };
      setView(current);
      if (branchId && selected.contextVersion === expectedVersion) await open(branchId, current, signal);
    } catch (error) { if (!signal.aborted) setMessage(messageFor(error)); }
    finally { if (!signal.aborted) setLoading(false); }
  }, [open]);

  useEffect(() => {
    const reload = () => { setMessage(""); void refresh(); };
    reload();
    const updates = typeof BroadcastChannel === "undefined" ? undefined : new BroadcastChannel("businessos-workspace-context");
    updates?.addEventListener("message", reload);
    window.addEventListener("focus", reload);
    return () => { active.current?.abort(); updates?.close(); window.removeEventListener("focus", reload); };
  }, [refresh]);

  async function select(id: string) {
    if (!view || pending.current) return;
    active.current?.abort();
    const controller = new AbortController();
    active.current = controller;
    setBranch(undefined);
    setEditChild(undefined);
    setConfirm("");
    setMessage("");
    setLoading(true);
    try {
      await open(id, view, controller.signal);
      if (!controller.signal.aborted) requestAnimationFrame(() => branchHeading.current?.focus());
    } catch (error) {
      if (!controller.signal.aborted) {
        if (error instanceof ApiError && [401, 403, 409].includes(error.status)) setView(undefined);
        setMessage(messageFor(error));
      }
    } finally { if (!controller.signal.aborted) setLoading(false); }
  }

  async function more(resource?: Resource) {
    if (!view || busy || loading) return;
    const controller = active.current;
    const options = { workspaceContextVersion: view.workspaceContextVersion, signal: controller?.signal };
    setBusy(true);
    try {
      if (resource && branch && listing[resource].nextCursor) {
        const page = await api().listBranchChildren(branch.id, resource, { cursor: listing[resource].nextCursor! }, options);
        if (!controller?.signal.aborted) setListing(current => ({
          ...current, [resource]: { ...page, items: [...current[resource].items, ...page.items] },
        }));
      } else if (!resource && view.directory.nextCursor) {
        const page = await api().listBranchSettings({ cursor: view.directory.nextCursor }, options);
        if (!controller?.signal.aborted) setView({ ...view, directory: { ...page, items: [...view.directory.items, ...page.items] } });
      }
    } catch (error) {
      if (!controller?.signal.aborted) {
        if (error instanceof ApiError && [401, 403, 409].includes(error.status)) { setView(undefined); setBranch(undefined); }
        setMessage(messageFor(error));
      }
    } finally { setBusy(false); }
  }

  type Options = { idempotencyKey: string; csrfToken: string; workspaceContextVersion: number; signal?: AbortSignal };
  async function save(keyParts: unknown[], action: (service: BusinessOSApiClient, options: Options) => Promise<unknown>,
    keepBranch = branch?.id) {
    if (!view || pending.current || !view.directory.canManage) return;
    pending.current = true;
    setBusy(true);
    setMessage("");
    const controller = active.current;
    const fingerprint = JSON.stringify([view.workspaceContextVersion, keyParts]);
    if (mutation.current?.fingerprint !== fingerprint) mutation.current = { fingerprint, key: crypto.randomUUID() };
    try {
      await action(api(), { csrfToken: view.csrfToken, workspaceContextVersion: view.workspaceContextVersion,
        idempotencyKey: mutation.current.key, signal: controller?.signal });
      mutation.current = undefined;
      if (!controller?.signal.aborted) {
        await refresh(keepBranch, view.workspaceContextVersion);
        setMessage("Settings saved.");
      }
    } catch (error) {
      if (!controller?.signal.aborted) {
        if (error instanceof ApiError && error.status < 500 && error.status !== 429) mutation.current = undefined;
        if (error instanceof ApiError && [401, 403].includes(error.status)) { setView(undefined); setBranch(undefined); }
        setMessage(messageFor(error));
      }
    } finally { pending.current = false; setBusy(false); }
  }

  function create(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const input = { code: value(form, "Branch-code"), name: value(form, "Branch-name"),
      initialLocation: { code: value(form, "Initial location-code"), name: value(form, "Initial location-name"),
        kind: value(form, "kind") === "IN_STORE" ? "IN_STORE" as const : "WAREHOUSE" as const } };
    void save(["branch-create", input], (service, options) => service.createBranchSettings(input, options));
  }

  function update(event: FormEvent<HTMLFormElement>, current: BranchView) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const text = value(form, "hours");
    const operatingHours = text ? text.split(/\r?\n/).map(line => {
      const [weekday, start, end] = line.trim().split(/\s+/);
      return { weekday: Number(weekday), start: start ?? "", end: end ?? "" };
    }) : null;
    if (operatingHours?.some(interval => !Number.isInteger(interval.weekday) || interval.weekday < 1 || interval.weekday > 7
        || !interval.start || !interval.end)) { setMessage("Use weekday, start and end on each operating-hours line."); return; }
    const input: BranchUpdateInput = { name: value(form, "Branch-name"), status: value(form, "status") === "ARCHIVED" ? "ARCHIVED" : "ACTIVE",
      primaryLocationId: value(form, "primary"), fulfillmentOriginId: value(form, "origin"), operatingHours,
      hoursTimezone: operatingHours ? value(form, "timezone") : null };
    void save(["branch-update", current.id, current.version, input], (service, options) =>
      service.updateBranchSettings(current.id, input, { ...options, ifMatch: match(current.version) }));
  }

  function saveChild(event: FormEvent<HTMLFormElement>, branchId: string, resource: Resource, child?: BranchChildView) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const name = value(data, subjects[resource] + "-name");
    const code = value(data, subjects[resource] + "-code");
    const input = resource === "locations" ? { name, kind: value(data, "kind") === "IN_STORE" ? "IN_STORE" as const : "WAREHOUSE" as const }
      : { name, stockLocationId: value(data, "stock") };
    void save([resource, branchId, child?.id, child?.version, code, input], (service, options) =>
      child ? service.updateBranchChild(branchId, resource, child.id, input, { ...options, ifMatch: match(child.version) })
        : service.createBranchChild(branchId, resource, { ...input, code }, options));
  }

  const waiting = loading || busy;
  const canManage = Boolean(view?.directory.canManage);
  return <main className={styles.page}>
    <WorkspaceHeader title="Branches and locations">
      {canManage && <button type="button" data-variant="primary" onClick={() => {
        const section = document.getElementById("create-branch") as HTMLDetailsElement | null;
        if (section) { section.open = true; section.querySelector("input")?.focus(); }
      }}>New branch</button>}
    </WorkspaceHeader>
    <div className={styles.notice} role="status">{loading ? "Loading branch settings…" : message || (canManage ? "" : "Read-only branch access.")}
      {!view && !loading && <> <Link href="/sign-in">Sign in</Link></>}
    </div>
    <div className={styles.grid+" "+styles.inspector}>
      <Panel className={styles.panel} aria-labelledby="branches">
        <h2 id="branches">Branches</h2>
        {view?.directory.items.length ? <DataTable label="Branch directory" rows={view.directory.items} rowKey={row => row.id}
          columns={[
            { name: "Branch", render: row => <strong>{row.name}</strong> },
            { name: "Code", render: row => row.code },
            { name: "Status", render: row => <StatusBadge tone={row.status === "ACTIVE" ? "success" : "neutral"}>
              {row.status === "ARCHIVED" ? "Archived" : row.isDefault ? "Default" : "Active"}</StatusBadge> },
            { name: "Details", numeric: true, render: row =>
              <button type="button" data-variant="ghost" disabled={waiting} aria-pressed={branch?.id === row.id}
                onClick={() => void select(row.id)}>Open {row.name}</button> },
          ]} /> : <p>{view ? "No branches are available in this workspace." : "Select a workspace to view branches."}</p>}
        {view?.directory.nextCursor && <button type="button" disabled={waiting} onClick={() => void more()}>More branches</button>}
        <button type="button" disabled={waiting} onClick={() => { setMessage(""); void refresh(branch?.id, view?.workspaceContextVersion); }}>Reload settings</button>
        {canManage && <details id="create-branch" open={view?.directory.items.length === 0}>
          <summary>Add branch</summary>
          <form className={styles.form} onSubmit={create}><fieldset className={local.fields} disabled={waiting}>
            <Fields prefix="Branch" /><Fields prefix="Initial location" /><LocationKind />
            <button type="submit">Create branch</button>
          </fieldset></form>
        </details>}
      </Panel>
      {branch && <div className={styles.details}>
        <Panel className={styles.panel} aria-label="Selected branch">
          <h2 tabIndex={-1} ref={branchHeading}>{branch.name}</h2>
          <p>{branch.code} · {branch.status === "ACTIVE" ? "Active" : "Archived"}{branch.isDefault ? " · Default branch" : ""}</p>
          <SectionLinks sections={[["locations","Stock locations"],["registers","Registers"]]} />
          <p>Primary location {listing.locations.items.find(row => row.id === branch.primaryLocationId)?.name ?? "configured"}</p>
          <p>Fulfillment origin {listing.locations.items.find(row => row.id === branch.fulfillmentOriginId)?.name ?? "configured"}</p>
          {!branch.operatingHours?.length ? <p>Operating hours unset.</p> : <ul className={local.hours} aria-label="Operating hours">
            <li>{branch.hoursTimezone}</li>{branch.operatingHours.map(interval => <li key={interval.weekday + interval.start}>
              {["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"][interval.weekday - 1]} {interval.start}–{interval.end}
            </li>)}
          </ul>}
          {canManage && <form key={branch.id + branch.version} className={styles.form} onSubmit={event => update(event, branch)}>
            <fieldset className={local.fields} disabled={waiting}>
              <Fields prefix="Branch" initial={branch} code={false} />
              <div className={local.field}><label htmlFor="branch-status">Status</label>
                <select id="branch-status" name="status" defaultValue={branch.status}><option value="ACTIVE">Active</option><option value="ARCHIVED">Archived</option></select>
              </div>
              <LocationField title="Primary location" name="primary" locations={listing.locations.items} selected={branch.primaryLocationId} />
              <LocationField title="Fulfillment origin" name="origin" locations={listing.locations.items} selected={branch.fulfillmentOriginId} />
              <label>Hours timezone <input name="timezone" defaultValue={branch.hoursTimezone ?? ""} maxLength={80} /></label>
              <label>Operating hours <textarea name="hours" rows={3} maxLength={500} aria-describedby="hours-help"
                defaultValue={branch.operatingHours?.map(item => `${item.weekday} ${item.start} ${item.end}`).join("\n") ?? ""} /></label>
              <p id="hours-help">Optional. Enter weekday (Monday = 1), start and end in 24-hour time on each line.</p>
              <button type="submit">Save branch settings</button>
              {!branch.isDefault && branch.status === "ACTIVE" && <button type="button" onClick={() =>
                void save(["default", branch.id, branch.version], (service, options) =>
                  service.applyBranchAction(branch.id, "set-default", {}, { ...options, ifMatch: match(branch.version) }))}>Make default</button>}
              {!branch.isDefault && (confirm === branch.id ? <>
                <button type="button" data-variant="danger" onClick={() => void save(["remove", branch.id, branch.version], (service, options) =>
                  service.applyBranchAction(branch.id, "remove", {}, { ...options, ifMatch: match(branch.version) }), "")}>Confirm remove branch</button>
                <button type="button" onClick={() => setConfirm("")}>Cancel removal</button>
              </> : <button type="button" onClick={() => setConfirm(branch.id)}>Remove branch</button>)}
            </fieldset>
          </form>}
        </Panel>
        {resourceKinds.map(resource => <Panel key={resource} className={styles.panel} aria-labelledby={resource}>
          <h2 id={resource}>{resource === "locations" ? "Stock locations" : "Registers"}</h2>
          {listing[resource].items.length ? <ul className={styles.list}>{listing[resource].items.map(row => <li key={row.id}>
            <span><strong>{row.name}</strong> · {row.code}{row.kind ? " · " + (row.kind === "WAREHOUSE" ? "Warehouse" : "In-store") : ""}</span>
            {canManage && <div className={local.actions}>
              {branch.status === "ACTIVE" && <button type="button" disabled={waiting} onClick={() => setEditChild({ resource, id: row.id })}>Edit {row.name}</button>}
              {confirm === row.id ? <>
                <button type="button" data-variant="danger" disabled={waiting} onClick={() => void save(["remove", resource, branch.id, row.id, row.version], (service, options) =>
                  service.removeBranchChild(branch.id, resource, row.id, {}, { ...options, ifMatch: match(row.version) }))}>Confirm removal</button>
                <button type="button" disabled={waiting} onClick={() => setConfirm("")}>Cancel</button>
              </> : <button type="button" disabled={waiting} onClick={() => setConfirm(row.id)}>Remove {row.name}</button>}
            </div>}
          </li>)}</ul> : <p>No {resource} configured.</p>}
          {listing[resource].nextCursor && <button type="button" disabled={waiting} onClick={() => void more(resource)}>More {resource}</button>}
          {canManage && branch.status === "ACTIVE" && (() => {
            const selected = editChild?.resource === resource ? listing[resource].items.find(row => row.id === editChild.id) : undefined;
            return <form key={branch.id + resource + (selected?.id ?? "")} className={styles.form} onSubmit={event =>
              saveChild(event, branch.id, resource, selected)}>
              <fieldset className={local.fields} disabled={waiting}>
                <legend>{selected ? "Edit " : "Add "}{subjects[resource]}</legend>
                <Fields prefix={subjects[resource]} initial={selected} code={!selected} />
                {resource === "locations" ? <LocationKind selected={selected?.kind} /> : <LocationField title="Stock location"
                  name="stock" selected={selected?.stockLocationId} locations={listing.locations.items} />}
                <button type="submit">{selected ? "Save " : "Create "}{subjects[resource]}</button>
                {selected && <button type="button" onClick={() => setEditChild(undefined)}>Cancel edit</button>}
              </fieldset>
            </form>;
          })()}
        </Panel>)}
      </div>}
    </div>
  </main>;
}
