"use client";

import { Icon } from "./navigation/icons";
import { WorkspaceHeader } from "./navigation/workflows";
import { Panel, StatusBadge, Toolbar } from "@businessos/ui-web";

import { useWorkspaceHome, useNavigationGuard } from "./navigation/context";
import { Today } from "./navigation/today";
import { Shortcuts } from "./navigation/shortcuts";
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

export function Workspaces({ stagePilot, reviewEnabled, onboardingEnabled, setupEntry }: {
  stagePilot: boolean; reviewEnabled: boolean; onboardingEnabled: boolean; setupEntry: boolean;
}) {
  const resumeOnEntry = onboardingEnabled && setupEntry;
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

  const allowed = useWorkspaceHome(summary);
  useNavigationGuard(() => !busy && (!name.trim() || window.confirm("Discard the unsaved workspace name?")));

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
      let page = await api.listWorkspaces({}, { signal });
      if (signal.aborted) return;
      const only = page.items.length === 1 && !page.nextCursor ? page.items[0] : undefined;
      if (resumeOnEntry && !page.activeContext && only?.kind === "OWNER" && only.canSwitch) {
        try {
          await api.selectWorkspace({ membershipId: only.membershipId }, {
            signal, csrfToken: current.csrfToken, ifMatch: '"' + page.contextVersion + '"',
          });
          channel.current?.postMessage("workspace changed");
        } catch (error) {
          if (signal.aborted) return;
          if (!(error instanceof ApiError) || ![403, 409].includes(error.status)) throw error;
        }
        if (signal.aborted) return;
        page = await api.listWorkspaces({}, { signal });
      }
      if (signal.aborted) return;
      setView({ session: current, page });
      if (!page.activeContext) return;
      const active = page.activeContext;
      void api.getCurrentWorkspace({ signal, workspaceContextVersion: active.contextVersion }).then((result) => {
        if (signal.aborted || result.contextVersion !== active.contextVersion
            || result.tenant.id !== active.tenantId || result.membership.id !== active.membershipId) return;
        if (resumeOnEntry && result.membership.kind === "OWNER" && result.tenant.status === "DRAFT") {
          window.location.replace("/workspaces/onboarding");
          return;
        }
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
  }, [discard, resumeOnEntry]);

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
    if (view && window.location.hash === "#workspace-list" && !summaryFocus.current) {
      document.getElementById("workspace-list")?.focus();
    }
  }, [view]);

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
    void run(async ({ session, page }) => {
      const saved = creation.current?.name === displayName ? creation.current : { name: displayName, key: crypto.randomUUID() };
      creation.current = saved;
      await client().createWorkspace({ displayName }, { idempotencyKey: saved.key, csrfToken: session.csrfToken });
      creation.current = null;
      setName("");
      if (onboardingEnabled && !page.activeContext && !page.items.length && !page.nextCursor) {
        if (resumeOnEntry) await reload();
        else window.location.replace("/workspaces?entry=setup");
        return;
      }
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

  const manage = Boolean(view && !view.page.activeContext);
  const firstWorkspace = Boolean(onboardingEnabled && manage && view && !view.page.items.length && !view.page.nextCursor);
  return (
    <main className={styles.page} data-manage={manage}>
      <WorkspaceHeader title={firstWorkspace ? "Set up your business" : manage ? <>Manage your <span>Workspaces</span></> : "Overview"}
        description={firstWorkspace ? "Name your workspace to start setup."
          : manage ? "Access existing workspaces or create a new one on Amibey." : "Your business at a glance."}>
        {reviewEnabled && !firstWorkspace && <Link href="/ui-review" target="_blank" rel="noopener">Preview planned screens</Link>}
      </WorkspaceHeader>
      <p ref={hint} tabIndex={-1} className={styles.notice} role="status" hidden={!message}>{message}</p>
      {loading && !view ? <p role="status">Loading workspaces…</p> : null}
      {!loading && !view ? <div className={styles.actions}>
        <Link href="/sign-in">Sign in</Link>
        <button type="button" onClick={() => void reload()}>Refresh workspaces</button>
      </div> : null}
      {view ? (
        <div className={styles.grid + " " + styles.home}>
            {!manage && <Panel className={styles.panel} aria-label="Current workspace">
              <Toolbar>
                <h2 tabIndex={-1} ref={heading}>{summary?.tenant.displayName ?? "Current workspace"}</h2>
                {summary && <span>{summary.membership.kind === "OWNER" ? "Owner" : "Member"}</span>}
                {summary && <StatusBadge tone={summary.tenant.status === "ACTIVE" ? "success" : "neutral"}>
                  {summary.tenant.status === "DRAFT" ? "Draft workspace" : summary.tenant.status === "ACTIVE" ? "Active workspace" : "Suspended"}
                </StatusBadge>}
              </Toolbar>
              {!summary && <p>{view.page.activeContext ? "Workspace details are updating." : "Choose Open next to a workspace to continue."}</p>}
              {summary && <Today key={summary.membership.id + "/" + summary.contextVersion} summary={summary} />}
              {summary && <Shortcuts allowed={allowed} draft={summary.tenant.status === "DRAFT"} />}
            </Panel>}
          <div className={styles.details}>
          {!firstWorkspace && <Panel className={styles.panel} aria-labelledby="workspace-list">
            <h2 id="workspace-list" tabIndex={-1}>Your workspaces</h2>
            {view.page.items.length ? <ul className={styles.list}>
              {view.page.items.map(item => {
                const selected = view.page.activeContext?.membershipId === item.membershipId;
                return <li key={item.membershipId} aria-current={selected ? "true" : undefined}>
                  <Icon name="building"/>
                  <div style={{flex:1}}>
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
          </Panel>}

            {!stagePilot && <Panel className={styles.panel} aria-labelledby="new-workspace">
              <h2 id="new-workspace">{firstWorkspace ? "Your first workspace" : "Create a draft"}</h2>
              {view.session.assurance === "ELEVATED" ? (
                <form onSubmit={create} className={styles.form}>
                  <label htmlFor="workspace-name">Workspace name</label>
                  <input id="workspace-name" value={name} maxLength={120} required
                    onChange={(event) => { creation.current = null; setName(event.target.value); }} />
                  <button disabled={busy || loading} type="submit" data-variant={firstWorkspace ? "primary" : undefined}>
                    {firstWorkspace ? "Start setup" : "Create draft"}
                  </button>
                </form>
              ) : <>
                <p>Verify with your passkey to create a workspace. <Link href="/account">Set up a passkey</Link> if you’re new.</p>
                <button type="button" data-variant="primary" disabled={busy || loading} onClick={() => void run(async ({ session }) => {
                  await prove(client(), session.csrfToken);
                  await reload();
                })}>Verify with passkey</button>
              </>}
            </Panel>}
            {stagePilot && summary?.membership.kind === "OWNER" && view.session.assurance !== "ELEVATED" &&
              <Panel className={styles.panel} aria-label="Passkey verification"><Link href="/account">Verify with a passkey to change roles</Link></Panel>}

          </div>
        </div>
      ) : null}
    </main>
  );
}
