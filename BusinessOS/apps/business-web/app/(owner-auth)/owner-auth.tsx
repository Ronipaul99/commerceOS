"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import type { FormEvent, ReactNode } from "react";
import { ApiError, BusinessOSApiClient } from "@businessos/api-client";
import type { OwnerSessionView } from "@businessos/api-contracts";
import styles from "./auth.module.css";
import { SignInPanel, SignInPassword, SignInProviders } from "./sign-in/panel";
import signInStyles from "./sign-in/sign-in.module.css";

const headings = {
  REGISTER: "Create your account", LOGIN: "Sign in", RECOVER: "Recover access",
  CONFIRM_GOOGLE_EMAIL: "Verify your email",
} as const;
type Mode = keyof typeof headings;
const client = () => new BusinessOSApiClient(window.location.origin, () => "");

function Frame({ title, children }: { title: string; children: ReactNode }) {
  return (
    <main className={styles.surface}>
      <section className={styles.card} aria-labelledby="auth-title">
        <p className={styles.brand}>BusinessOS</p>
        <h1 id="auth-title">{title}</h1>
        {children}
      </section>
    </main>
  );
}

function failure(error: unknown) {
  if (error instanceof ApiError && error.status === 429) return "Too many requests. Wait a minute and try again.";
  if (error instanceof ApiError && error.status === 503) return "Sign-in is temporarily unavailable. Try again shortly.";
  if (error instanceof ApiError && error.status === 403) return "This action needs a fresh verification. Sign in again if the problem continues.";
  if (error instanceof DOMException && error.name === "NotAllowedError") return "Passkey verification was canceled or timed out.";
  return "We couldn’t verify this request. Try again or use your original sign-in method.";
}

function useAction() {
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState("");
  const locked = useRef(false);
  async function run(task: () => Promise<void>) {
    if (locked.current) return;
    locked.current = true;
    setPending(true);
    setMessage("");
    try { await task(); } catch (error) { setMessage(failure(error)); }
    finally { setPending(false); locked.current = false; }
  }
  return { run, pending, message, setMessage };
}

function CodeField() {
  return <><label htmlFor="owner-code">One-time code</label>
    <input id="owner-code" name="code" autoComplete="one-time-code" inputMode="numeric" pattern="[0-9]{6}" maxLength={6} required /></>;
}

export function OwnerSignIn({ mode, stageGoogleOnly = false, stagePassword = false, googleRetry = false }:
  { mode: Mode; stageGoogleOnly?: boolean; stagePassword?: boolean; googleRetry?: boolean }) {
  const { run, pending, message, setMessage } = useAction();
  const [email, setEmail] = useState("");
  const [challengeId, setChallenge] = useState("");
  const [recovery, setRecovery] = useState(false);
  const [passwordReset, setPasswordReset] = useState(false);
  const emailInput = useRef<HTMLInputElement>(null);
  const auth = () => client();
  async function start() {
    const request = mode === "CONFIRM_GOOGLE_EMAIL" ? { intent: mode } : { intent: mode, email };
    const { challengeId: challenge } = await auth().startOwnerEmail(request);
    setChallenge(challenge);
    setMessage("If the address can use this flow, a code will arrive shortly.");
    requestAnimationFrame(() => document.getElementById("owner-code")?.focus());
  }
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const code = new FormData(event.currentTarget).get("code");
    void run(async () => {
      if (!challengeId) { await start(); return; }
      const { next } = await auth().verifyOwnerEmail({ challengeId, code: String(code) });
      if (next === "RECOVERY_PROOF") { setRecovery(true); return; }
      window.location.assign(next === "ACCOUNT" ? "/account" : "/sign-in?result=recovered");
    });
  }
  async function google() {
    if (mode !== "REGISTER" && mode !== "LOGIN") return;
    const { authorizationUrl } = await auth().startOwnerGoogle({ intent: mode });
    window.location.assign(authorizationUrl);
  }
  async function backup() {
    const { prove } = await import("./passkey");
    await prove(auth());
    window.location.assign("/sign-in?result=recovered");
  }
  function submitPassword(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    void run(async () => {
      const password = String(form.get("password") ?? "");
      if (mode === "LOGIN" && !passwordReset) {
        await auth().loginOwnerPassword({ email, password });
        window.location.assign("/account");
        return;
      }
      if (!challengeId) {
        const challenge = await auth().startOwnerPassword({ email, intent: passwordReset ? "RESET" : "REGISTER" });
        setChallenge(challenge.challengeId);
        setMessage("If this address is eligible, a code will arrive shortly.");
        requestAnimationFrame(() => document.getElementById("owner-code")?.focus());
        return;
      }
      const result = await auth().finishOwnerPassword({ challengeId, code: String(form.get("code")), password });
      if (result.next === "ACCOUNT") window.location.assign("/account");
      else {
        setChallenge("");
        setPasswordReset(false);
        setMessage("Password changed. Sign in with your new password.");
      }
    });
  }
  if (stageGoogleOnly && mode === "LOGIN") {
    function togglePasswordReset() {
      setChallenge("");
      setMessage("");
      setPasswordReset(!passwordReset);
      requestAnimationFrame(() => document.getElementById("stage-email")?.focus());
    }
    const title = passwordReset ? "Reset your password" : "Sign in to your account";
    const description = passwordReset
      ? (challengeId ? "Enter the code from your email and choose a new password." : "We’ll send a verification code to your email.")
      : "Access your BusinessOS workspace.";
    return (
      <SignInPanel title={title} description={description} legal>
        {stagePassword && <form key={passwordReset ? "reset" : "login"} className={signInStyles.form} onSubmit={submitPassword}>
          <div className={signInStyles.field}>
            {challengeId ? <CodeField /> : <>
              <label htmlFor="stage-email">Email address</label>
              <input id="stage-email" name="email" type="email" placeholder="Enter your email address" autoComplete="email"
                value={email} onChange={event => setEmail(event.target.value)} maxLength={254} required />
            </>}
          </div>
          {(!passwordReset || challengeId) && <SignInPassword key={challengeId || "login"} fresh={Boolean(challengeId)} />}
          {!passwordReset && <button type="button" className={signInStyles.forgot} disabled={pending} onClick={togglePasswordReset}>
            Forgot password?
          </button>}
          <button className={signInStyles.submit} type="submit" disabled={pending}>
            {pending ? "Please wait…" : passwordReset ? (challengeId ? "Reset password" : "Send verification code") : "Sign in"}
          </button>
        </form>}
        <p className={signInStyles.message} role="status">
          {message || (googleRetry && !passwordReset ? "Google sign-in could not be completed. Use the invited account and try again." : "")}
        </p>
        {!passwordReset && <SignInProviders pending={pending} signIn={() => void run(google)} showDivider={stagePassword} />}
        <nav aria-label="Account options" className={signInStyles.account}>
          {passwordReset
            ? <button type="button" disabled={pending} onClick={togglePasswordReset}>Back to sign-in</button>
            : <p>Don’t have an account? <Link href="/register">Sign up</Link></p>}
        </nav>
      </SignInPanel>
    );
  }
  if (stageGoogleOnly) return (
    <Frame title={headings[mode]}>
      <p>{stagePassword ? "Use an email address you control to test BusinessOS staging." : "BusinessOS staging is open to invited testers."}</p>
      <button type="button" disabled={pending} onClick={() => void run(google)}>Continue with Google</button>
      {stagePassword && <form className={styles.form} onSubmit={submitPassword}>
        {!challengeId ? <>
          <label htmlFor="stage-email">Email address</label>
          <input id="stage-email" type="email" value={email} onChange={event => setEmail(event.target.value)} autoComplete="email" maxLength={254} required />
        </> : <CodeField />}
        {challengeId && <>
          <label htmlFor="stage-password">New password</label>
          <input id="stage-password" name="password" type="password" required autoComplete="new-password"
            key={challengeId} minLength={15} maxLength={128} />
        </>}
        <button type="submit" disabled={pending}>{challengeId ? "Verify and create account" : "Send verification code"}</button>
      </form>}
      <p className={styles.message} aria-live="polite" hidden={!message && !googleRetry}>
        {message || "Google sign-in could not be completed. Use the invited account and try again."}
      </p>
      <nav className={styles.links} aria-label="Account options">
        <Link href="/sign-in">Sign in</Link>
        {stagePassword && challengeId && <button type="button" className={styles.secondary} disabled={pending}
          onClick={() => { setChallenge(""); setMessage(""); }}>
          Use a new code
        </button>}
        <a href="/privacy">Privacy policy</a><a href="/terms">Terms of service</a>
      </nav>
    </Frame>
  );
  return (
    <Frame title={headings[mode]}>
      {recovery ? <>
        <p>Use an enrolled backup passkey to complete recovery.</p>
        <button type="button" disabled={pending} onClick={() => void run(backup)}>Use backup passkey</button>
      </> : <>
        {(mode === "REGISTER" || mode === "LOGIN") && !challengeId
          ? <button className={styles.secondary} type="button" disabled={pending}
              onClick={() => void run(google)}>Continue with Google</button> : null}
        <form className={styles.form} onSubmit={submit}>
          {challengeId ? <CodeField /> : mode === "CONFIRM_GOOGLE_EMAIL" ? <p>Send a code to the email address from Google.</p> : <>
            <label htmlFor="owner-email">Email address</label>
            <input ref={emailInput} id="owner-email" name="email" type="email" autoComplete="email"
              maxLength={254} required value={email} onChange={(event) => setEmail(event.target.value)} />
          </>}
          <button type="submit" disabled={pending}>{pending ? "Working…" : challengeId ? "Verify code" : "Send code"}</button>
          {challengeId ? <button className={styles.secondary} type="button" disabled={pending}
            onClick={() => void run(start)}>Resend code</button> : null}
        </form>
      </>}
      <p className={styles.message} aria-live="polite" hidden={!message}>{message}</p>
      <nav className={styles.links} aria-label="Account options">
        {mode !== "LOGIN" ? <Link href="/sign-in">Sign in</Link> : <Link href="/register">Create an account</Link>}
        {mode !== "RECOVER" ? <Link href="/recover">Recover access</Link> : null}
      </nav>
    </Frame>
  );
}

async function currentSession(signal?: AbortSignal, force = false) {
  const api = client();
  async function load() {
    const session = await api.getOwnerSession({ signal });
    if (!force && session.state === "ACTIVE") return session;
    await api.refreshOwnerSession({}, { csrfToken: session.csrfToken, signal });
    return api.getOwnerSession({ signal });
  }
  return typeof navigator.locks?.request === "function" ? navigator.locks.request("businessos-owner-refresh", load) : load();
}

export function OwnerAccount({ workspacesEnabled = false, stageGoogleOnly = false }:
  { workspacesEnabled?: boolean; stageGoogleOnly?: boolean }) {
  const { pending, message, setMessage, run } = useAction();
  const [session, setSession] = useState<OwnerSessionView>();
  const [loading, setLoading] = useState(true);
  const [challengeId, setChallengeId] = useState("");
  const [confirm, setConfirm] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    void currentSession(controller.signal).then(setSession).catch((error: unknown) => {
      if (!controller.signal.aborted && !(error instanceof ApiError && error.status === 401)) setMessage(failure(error));
    }).finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [setMessage]);

  const csrfToken = session?.csrfToken;
  const elevated = session?.state === "ACTIVE" && session.assurance === "ELEVATED";
  function contact() {
    return run(async () => {
      if (!csrfToken) return;
      const challenge = await client().verifyOwnerEnrollmentContact({ action: "START" }, { csrfToken });
      if (challenge) setChallengeId(challenge.challengeId);
    });
  }
  function enrollment(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const code = String(new FormData(event.currentTarget).get("code"));
    void run(async () => {
      if (!csrfToken || !challengeId) return;
      const api = client();
      await api.verifyOwnerEnrollmentContact({ action: "VERIFY", challengeId, code }, { csrfToken });
      setChallengeId("");
      const { enroll } = await import("./passkey");
      await enroll(api, "PRIMARY", csrfToken);
      setMessage("Passkey added. Use it to verify privileged actions.");
    });
  }
  function verify(backup: boolean) {
    return run(async () => {
      if (!csrfToken) return;
      const { enroll, prove } = await import("./passkey");
      if (backup) {
        await enroll(client(), "BACKUP", csrfToken);
        setMessage("Backup passkey added.");
      } else {
        await prove(client(), csrfToken);
        setSession(await currentSession());
      }
    });
  }
  function logout(all: boolean) {
    return run(async () => {
      if (!csrfToken) return;
      if (all) await client().logoutAllOwnerSessions({}, { csrfToken });
      else await client().logoutOwner({}, { csrfToken });
      window.location.assign("/sign-in");
    });
  }
  return (
    <Frame title="Your account">
      {loading ? <p role="status">Checking your session…</p> : session?.state !== "ACTIVE" ? <Link href="/sign-in">Sign in</Link> : <>
        {stageGoogleOnly ? <p>Signed in to BusinessOS staging.</p> : <>
        <p>{elevated ? "Privileged verification is active." : "Verify with a passkey for privileged actions."}</p>
        {workspacesEnabled ? <Link href="/workspaces">Your workspaces</Link> : null}
        {!challengeId ? <button className={styles.secondary} disabled={pending} onClick={() => void contact()}>Set up a passkey</button>
          : <form className={styles.form} onSubmit={enrollment}><CodeField /><button disabled={pending}>Verify code and add passkey</button></form>}
        <button disabled={pending} onClick={() => void verify(false)}>Verify with passkey</button>
        {elevated ? <>
          <button className={styles.secondary} disabled={pending} onClick={() => void verify(true)}>Add a backup passkey</button>
          {confirm ? <div className={styles.form} role="group" aria-label="Confirm sign out everywhere">
            <p>All devices will need to sign in again.</p>
            <button disabled={pending} onClick={() => void logout(true)}>Confirm sign out everywhere</button>
            <button className={styles.secondary} onClick={() => setConfirm(false)}>Cancel</button>
          </div> : <button className={styles.secondary} onClick={() => setConfirm(true)}>Sign out everywhere</button>}
        </> : null}
        </>}
        <button className={styles.secondary} disabled={pending} onClick={() => void logout(false)}>Sign out</button>
      </>}
      <p className={styles.message} aria-live="polite" hidden={!message}>{message}</p>
    </Frame>
  );
}
