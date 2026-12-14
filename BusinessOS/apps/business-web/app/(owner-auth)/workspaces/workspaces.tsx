"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { FormEvent } from "react";
import Link from "next/link";
import { ApiError, BusinessOSApiClient } from "@businessos/api-client";
import type { OwnerSessionView, WorkspacePage, WorkspaceSummary } from "@businessos/api-contracts";
import { prove } from "../passkey";
import styles from "./workspace.module.css";

type ActiveSession = Extract<OwnerSessionView, { state: "ACTIVE" }>;
type View = { session: ActiveSession; page: WorkspacePage };
const client = () => new BusinessOSApiClient(window.location.origin, () => "");
const channelName = "businessos-workspace-context";

export function Workspaces({ branchSettings = false, roleAdministration = false, businessProfile = false, onboarding = false, importCenter = false,
  employees = false, auditHistory = false, merchantData = false, catalogTaxonomy = false, stagePilot = false }:
  { branchSettings?: boolean; roleAdministration?: boolean; businessProfile?: boolean; onboarding?: boolean; importCenter?: boolean;
    employees?: boolean; auditHistory?: boolean; merchantData?: boolean; catalogTaxonomy?: boolean; stagePilot?: boolean }) {
  const [view, setView] = useState<View>();
  const [summary, setSummary] = useState<WorkspaceSummary>();
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [name, setName] = useState("");
  const [message, setMessage] = useState("");
  const hint = useRef<HTMLParagraphElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const creation = useRef<{ name: string; key: string } | null>(null);
  const pending = useRef(false);
  const summaryFocus = useRef(false);
  const request = useRef<AbortController | null>(null);
  const channel = useRef<BroadcastChannel | null>(null);

  const discard = useCallback(() => {
    request.current?.abort();
    request.current = null;
    setSummary(undefined);
  }, []);

  const reload = useCallback(async (focusWorkspace = false) => {
    discard();
    const controller = new AbortController();
    request.current = controller;
    const signal = controller.signal;
    setLoading(true);
    setView(undefined);
    try {
      const api = client();
      let current = await api.getOwnerSession({ signal });
      if (current.state === "REFRESH_REQUIRED") {
        const refresh = async () => {
          const session = await api.getOwnerSession({ signal });
          if (session.state === "REFRESH_REQUIRED") await api.refreshOwnerSession({}, { csrfToken: session.csrfToken, signal });
        };
        if (navigator.locks) await navigator.locks.request("businessos-owner-refresh", refresh);
        else await refresh();
        current = await api.getOwnerSession({ signal });
      }
      if (current.state !== "ACTIVE") throw new Error("Session is unavailable.");
      const page = await api.listWorkspaces({}, { signal });
      if (signal.aborted) return;
      setView({ session: current, page });
      if (!page.activeContext) return;
      const active = page.activeContext;
      void api.getCurrentWorkspace({ signal, workspaceContextVersion: active.contextVersion }).then((result) => {
        if (signal.aborted || result.contextVersion !== active.contextVersion
            || result.tenant.id !== active.tenantId || result.membership.id !== active.membershipId) return;
        summaryFocus.current = focusWorkspace;
        setSummary(result);
      }).catch((error: unknown) => {
        if (signal.aborted) return;
        if (error instanceof ApiError && error.status === 401) {
          setView(undefined);
          setMessage("Your session ended. Sign in to continue.");
        } else {
          setMessage("The selected workspace is unavailable. Refresh your choices before trying again.");
        }
      });
    } catch (error) {
      if (!signal.aborted) {
        setView(undefined);
        setMessage(error instanceof ApiError && error.status === 401
          ? "Sign in to open your workspaces." : "Workspaces are temporarily unavailable. Try again.");
      }
    } finally {
      if (!signal.aborted) setLoading(false);
    }
  }, [discard]);

  useEffect(() => {
    void reload();
    const notify = () => { void reload(); };
    if (typeof BroadcastChannel !== "undefined") {
      const listener = new BroadcastChannel(channelName);
      channel.current = listener;
      listener.addEventListener("message", notify);
    }
    window.addEventListener("focus", notify);
    return () => {
      channel.current?.close();
      channel.current = null;
      window.removeEventListener("focus", notify);
      request.current?.abort();
    };
  }, [reload]);

  useEffect(() => {
    if (summary && summaryFocus.current) {
      summaryFocus.current = false;
      heading.current?.focus();
    }
  }, [summary]);

  async function run(operation: (state: View) => Promise<void>) {
    if (pending.current || loading || !view) return;
    pending.current = true;
    setBusy(true);
    setMessage("");
    try {
      await operation(view);
    } catch (error) {
      if (error instanceof ApiError) {
        if (error.status === 401 || (error.status === 403 && error.envelope.code !== "CSRF_DENIED")) await reload();
        if (error.status === 409 && error.envelope.code === "VERSION_CONFLICT") {
          await reload();
          setMessage("The selection changed in another tab. Review your workspaces and choose again.");
        } else if (error.status === 409) {
          creation.current = null;
          setMessage("That creation request conflicts with an earlier request. Review the list, then try again if needed.");
        } else if (error.status === 401) setMessage("Your session ended. Sign in to continue.");
        else if (error.status === 403) setMessage("That action is unavailable. Verify access and try again.");
        else if (error.status === 422 || error.status === 400) setMessage("Check the workspace name and try again.");
        else if (error.status === 429) setMessage("Too many requests. Wait a minute and try again.");
        else setMessage("We couldn’t confirm the request. Try again.");
      } else {
        setMessage("We couldn’t confirm the request. Try again.");
      }
      requestAnimationFrame(() => hint.current?.focus());
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }

  function create(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const displayName = name.trim().normalize("NFC");
    void run(async ({ session }) => {
      const saved = creation.current?.name === displayName ? creation.current : { name: displayName, key: crypto.randomUUID() };
      creation.current = saved;
      await client().createWorkspace({ displayName }, { idempotencyKey: saved.key, csrfToken: session.csrfToken });
      creation.current = null;
      setName("");
      await reload();
      setMessage("Draft workspace created. Select it to open it.");
    });
  }

  function choose(membershipId: string) {
    void run(async ({ page, session }) => {
      discard();
      await client().selectWorkspace({ membershipId }, {
        ifMatch: '"' + String(page.contextVersion) + '"', csrfToken: session.csrfToken,
      });
      channel.current?.postMessage("workspace changed");
      await reload(true);
    });
  }

  function more() {
    void run(async ({ session, page }) => {
      if (!page.nextCursor) return;
      const next = await client().listWorkspaces({ cursor: page.nextCursor });
      if (next.contextVersion !== page.contextVersion || request.current?.signal.aborted) {
        await reload();
        return;
      }
      setView(current => current?.page === page ? { session, page: { ...next, items: [...page.items, ...next.items] } } : current);
    });
  }

  return (
    <main className={styles.page}>
      <header className={styles.header}>
        <div><p>BusinessOS</p><h1>Workspaces</h1></div>
        <Link href="/account">Your account</Link>
      </header>
      <p ref={hint} tabIndex={-1} className={styles.notice} role="status" hidden={!message}>{message}</p>
      {loading && !view ? <p role="status">Loading workspaces…</p> : null}
      {!loading && !view ? <div className={styles.actions}>
        <Link href="/sign-in">Sign in</Link>
        <button type="button" onClick={() => void reload()}>Refresh workspaces</button>
      </div> : null}
      {view ? (
        <div className={styles.grid}>
          <section className={styles.panel} aria-labelledby="workspace-list">
            <h2 id="workspace-list">Your workspaces</h2>
            {view.page.items.length ? <ul className={styles.list}>
              {view.page.items.map(item => {
                const selected = view.page.activeContext?.membershipId === item.membershipId;
                return <li key={item.membershipId} aria-current={selected ? "true" : undefined}>
                  <div>
                    <strong>{item.displayName}</strong>
                    <p>{item.tenantStatus === "DRAFT" ? "Draft" : item.tenantStatus === "ACTIVE" ? "Active" : "Suspended"}
                      {" · "}{item.kind === "OWNER" ? "Owner" : "Member"}{item.membershipStatus === "SUSPENDED" ? " · Access suspended" : ""}</p>
                  </div>
                  <button type="button" disabled={busy || loading || !item.canSwitch || selected}
                    aria-label={selected ? "Selected workspace " + item.displayName : "Open " + item.displayName}
                    onClick={() => choose(item.membershipId)}>
                    {selected ? "Selected" : item.canSwitch ? "Open" : "Unavailable"}
                  </button>
                </li>;
              })}
            </ul> : <p>{stagePilot ? "No test workspace is assigned to this account." : "Create a draft to start your first workspace."}</p>}
            {view.page.nextCursor ? <button type="button" disabled={busy || loading} onClick={more}>Show more</button> : null}
            <button type="button" disabled={busy || loading} onClick={() => void reload()}>Refresh workspaces</button>
          </section>
          <div className={styles.details}>
            {!stagePilot && <section className={styles.panel} aria-labelledby="new-workspace">
              <h2 id="new-workspace">Create a draft</h2>
              {view.session.assurance === "ELEVATED" ? (
                <form onSubmit={create} className={styles.form}>
                  <label htmlFor="workspace-name">Workspace name</label>
                  <input id="workspace-name" value={name} maxLength={120} required
                    onChange={(event) => { creation.current = null; setName(event.target.value); }} />
                  <button disabled={busy || loading} type="submit">Create draft</button>
                </form>
              ) : <>
                <p>Verify with your passkey to create a workspace. <Link href="/account">Set up a passkey</Link> if you’re new.</p>
                <button type="button" data-variant="primary" disabled={busy || loading} onClick={() => void run(async ({ session }) => {
                  await prove(client(), session.csrfToken);
                  await reload();
                })}>Verify with passkey</button>
              </>}
            </section>}
            {stagePilot && summary?.membership.kind === "OWNER" && view.session.assurance !== "ELEVATED" &&
              <section className={styles.panel} aria-label="Passkey verification"><Link href="/account">Verify with a passkey to change roles</Link></section>}
            <section className={styles.panel} aria-label="Current workspace">
              <h2 tabIndex={-1} ref={heading}>{summary?.tenant.displayName ?? "Current workspace"}</h2>
              {summary ? <p>{summary.tenant.status === "DRAFT" ? "Draft workspace" : "Active workspace"}
                {" · "}{summary.membership.kind === "OWNER" ? "Owner" : "Member"}</p>
                : <p>{view.page.activeContext ? "Workspace details are updating." : "Choose Open next to a workspace to continue."}</p>}
              {branchSettings && summary && <Link href="/workspaces/branches">Branches and locations</Link>}
              {roleAdministration && summary && <Link href="/workspaces/roles">Roles and permissions</Link>}
              {employees && summary?.membership.kind === "OWNER" && <Link href="/workspaces/team">Team</Link>}
              {auditHistory && summary?.membership.kind === "OWNER" && <Link href="/workspaces/audit-history">Audit history</Link>}
              {merchantData && summary?.membership.kind === "OWNER" && <Link href="/workspaces/data-and-privacy">Data and privacy</Link>}
              {businessProfile && summary && <Link href="/workspaces/profile">Business profile</Link>}
              {onboarding && summary?.membership.kind === "OWNER" && <Link href="/workspaces/onboarding">Workspace onboarding</Link>}
              {importCenter && summary?.membership.kind === "OWNER" && <Link href="/workspaces/imports">Import Center</Link>}
              {catalogTaxonomy && summary?.membership.kind === "OWNER" && <Link href="/workspaces/catalog">Catalog categories</Link>}
            </section>
          </div>
        </div>
      ) : null}
    </main>
  );
}
