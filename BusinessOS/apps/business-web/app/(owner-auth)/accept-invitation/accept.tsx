"use client";

import { Panel } from "@businessos/ui-web";
import Image from "next/image";
import mark from "../sign-in/businessos-mark.svg";
import { Icon } from "../workspaces/navigation/icons";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { ApiError, BusinessOSApiClient } from "@businessos/api-client";
import styles from "../workspaces/workspace.module.css";
import local from "../workspaces/team/team.module.css";

const client = () => new BusinessOSApiClient(window.location.origin, () => "");
type Invite = { workspaceId: string; proof: string };
const validWorkspace = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/;

export function AcceptInvitation() {
  const [state, setState] = useState<"loading" | "invalid" | "ready" | "accepted">("loading");
  const [busy, setBusy] = useState(false), [needsSignIn, setNeedsSignIn] = useState(false);
  const [message, setMessage] = useState("");
  const proof = useRef<Invite | undefined>(undefined);
  const key = useRef("");
  const request = useRef<AbortController | null>(null);
  const heading = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    function readInvitation() {
      request.current?.abort();
      proof.current = undefined;
      key.current = "";
      const params = new URLSearchParams(window.location.hash.slice(1));
      const workspaceId = params.get("workspace"), value = params.get("proof");
      if (workspaceId && validWorkspace.test(workspaceId) && value && /^[A-Za-z0-9_-]{43}$/.test(value)) proof.current = { workspaceId, proof: value };
      if (window.location.hash) window.history.replaceState(window.history.state, "", window.location.pathname);
      setBusy(false); setNeedsSignIn(false); setMessage("");
      setState(proof.current ? "ready" : "invalid");
    }
    const update = window.setTimeout(readInvitation, 0);
    window.addEventListener("hashchange", readInvitation);
    return () => {
      window.clearTimeout(update);
      window.removeEventListener("hashchange", readInvitation);
      request.current?.abort();
    };
  }, []);

  useEffect(() => {
    if (state === "accepted" || state === "invalid") heading.current?.focus();
  }, [state]);

  async function accept() {
    if (busy || !proof.current) return;
    const controller = new AbortController(), { signal } = controller;
    request.current = controller;
    key.current ||= crypto.randomUUID();
    setBusy(true); setNeedsSignIn(false); setMessage("");
    try {
      const api = client(), session = await api.getOwnerSession({ signal });
      if (session.state !== "ACTIVE") { setNeedsSignIn(true); return; }
      await api.acceptStaffInvitation(proof.current, { csrfToken: session.csrfToken, idempotencyKey: key.current, signal });
      if (signal.aborted) return;
      proof.current = undefined;
      setState("accepted");
    } catch (error) {
      if (signal.aborted) return;
      if (error instanceof ApiError && error.status === 401) setNeedsSignIn(true);
      else if (error instanceof ApiError && error.status === 404) {
        proof.current = undefined;
        setState("invalid");
      } else setMessage("We could not accept the invitation right now. Try again.");
    } finally { if (!signal.aborted) setBusy(false); }
  }

  return <main className={styles.page}><Panel className={styles.panel + " " + local.accept} aria-labelledby="invite-heading">
    <div className={local.identity}><Image src={mark} width={36} alt="" unoptimized/> AMIBEY</div>
    <small>BusinessOS</small>
    {state==="accepted" && <span className={local.success}><Icon name="checklist"/></span>}
    <h1 id="invite-heading" ref={heading} tabIndex={-1}>{state === "accepted" ? "Invitation accepted"
      : state === "invalid" ? "Invitation unavailable" : "Join your workspace"}</h1>
    {state === "loading" && <p role="status">Reading the invitation…</p>}
    {state === "ready" && <>
      <p>Accept using the BusinessOS account with the verified email address that received this invitation.</p>
      {needsSignIn && <p role="alert"><Link href="/sign-in" target="_blank" rel="noopener noreferrer">Sign in in a new tab</Link>, then return here to accept.</p>}
      {message && <p role="alert" className={styles.notice}>{message}</p>}
      <button type="button" data-variant="primary" disabled={busy} onClick={() => void accept()}>{busy ? "Accepting…" : "Accept invitation"}</button>
    </>}
    {state === "invalid" && <p role="alert">Ask the workspace Owner to confirm your address or send a fresh invitation.</p>}
    {state === "accepted" && <><p role="status">Your assigned branch is available after you select the workspace.</p><Link href="/workspaces">Choose workspace</Link></>}
  </Panel></main>;
}
