"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import type { FormEvent } from "react";
import { ApiError, BusinessOSApiClient } from "@businessos/api-client";
import type { OwnerPasswordLinkStatus, OwnerSessionView } from "@businessos/api-contracts";
import { OwnerAuthPanel, OwnerAuthProviders, OwnerPasswordField } from "./sign-in/panel";
import { CodeField, EmailVerification } from "./sign-in/verification";
import cardStyles from "./sign-in/sign-in.module.css";

const workspaceEntry = "/workspaces?entry=setup";

const headings = {
  REGISTER: "Create your account", LOGIN: "Sign in", RECOVER: "Recover access",
  CONFIRM_GOOGLE_EMAIL: "Verify your email",
} as const;
type Mode = keyof typeof headings;
const authFields = ["email", "code", "password", "confirmPassword"] as const;
type AuthField = typeof authFields[number];
type FieldErrors = Partial<Record<AuthField, string>>;
const client = () => new BusinessOSApiClient(window.location.origin, () => "");
// Match the interval and challenge lifetime enforced by OwnerIdentity.
const codeLifetimeMs = 5 * 60 * 1000;
const resendDelayMs = 60 * 1000;
type EmailChallenge = { id: string; resendAt: number; expiresAt: number };
const passwordSteps = ["Email", "Code", "Password"] as const;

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
  const [actionFailed, setActionFailed] = useState(false);
  const locked = useRef(false);
  async function run(task: () => Promise<void>, describeError: (error: unknown) => string = failure) {
    if (locked.current) return;
    locked.current = true;
    setPending(true);
    setMessage("");
    setActionFailed(false);
    try { await task(); } catch (error) {
      setMessage(describeError(error));
      setActionFailed(true);
    }
    finally { setPending(false); locked.current = false; }
  }
  return { run, pending, message, setMessage, actionFailed };
}

function validateAuthField(name: AuthField, input: HTMLInputElement) {
  if (name === "email") {
    if (input.validity.valueMissing) return "Enter your email address.";
    const [local = "", domain] = input.value.split("@");
    if (input.validity.typeMismatch || !domain?.includes(".") || local.length > 64 || /^\.|\.$|\.\./.test(local)) {
      return "Enter a valid email address.";
    }
  }
  if (name === "code" && (input.validity.valueMissing || input.validity.patternMismatch)) {
    return "Enter the six-digit verification code.";
  }
  if (name === "password") {
    if (input.validity.valueMissing) return "Enter your password.";
    if (input.minLength > 0 && [...input.value].length < input.minLength) {
      return `Use at least ${input.minLength} characters.`;
    }
  }
}

function AuthFeedback({ id, text, error, dismissLabel, onDismiss }:
  { id?: string; text: string; error: boolean; dismissLabel: string; onDismiss: () => void }) {
  const style = text ? (error ? cardStyles.error : cardStyles.notice) : undefined;
  return (
    <div className={style ? `${cardStyles.message} ${style}` : cardStyles.message}>
      <p id={id} role="status">{text}</p>
      {text && error && <button type="button" className={cardStyles.dismiss} aria-label={dismissLabel} onClick={onDismiss}>
        <svg width="9" height="9" viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="1.75"
          strokeLinecap="round" aria-hidden="true">
          <path d="m3 3 6 6m0-6-6 6" />
        </svg>
      </button>}
    </div>
  );
}

export function OwnerGoogleConflict() {
  const [outcome, setOutcome] = useState<{ email: string } | null>();
  const [continueWithPassword, setContinueWithPassword] = useState(false);
  useEffect(() => {
    const abort = new AbortController();
    client().getOwnerGoogleOutcome({ signal: abort.signal }).then(setOutcome, () => {
      if (!abort.signal.aborted) setOutcome(null);
    });
    return () => abort.abort();
  }, []);

  if (outcome && continueWithPassword) return <OwnerSignIn mode="LOGIN" stageGoogleOnly passwordAuth initialEmail={outcome.email} />;
  return <OwnerAuthPanel title={outcome ? "An account already exists" : "Continue to sign-in"} legal>
    <div className={cardStyles.form}>
      {outcome === undefined && <p className={cardStyles.stepText} role="status">Checking your sign-in options…</p>}
      {outcome && <div className={cardStyles.accountConflict}>
        <p>Use the password for this account to sign in.</p>
        <button type="button" className={`${cardStyles.secondary} ${cardStyles.accountConflictAction}`}
          onClick={() => {
            setContinueWithPassword(true);
            requestAnimationFrame(() => document.getElementById("stage-password")?.focus());
          }}>
          <span>Sign in with <strong>{outcome.email}</strong></span>
        </button>
      </div>}
      {outcome === null && <p className={cardStyles.stepText}>This sign-in screen expired. Use your usual sign-in method.</p>}
      <Link className={cardStyles.secondary} data-ads-button="" href="/sign-in">Back to sign-in</Link>
    </div>
  </OwnerAuthPanel>;
}

export function OwnerSignIn({ mode, stageGoogleOnly = false, passwordAuth = false, passwordAdded = false,
  initialEmail = "", googleEnabled = stageGoogleOnly, googleSignup = false, openWorkspaceList = false }:
  { mode: Mode; stageGoogleOnly?: boolean; passwordAuth?: boolean; passwordAdded?: boolean;
    initialEmail?: string; googleEnabled?: boolean; googleSignup?: boolean; openWorkspaceList?: boolean }) {
  const { run, pending, message, setMessage, actionFailed } = useAction();
  const [email, setEmail] = useState(initialEmail);
  const [challenge, setChallenge] = useState<EmailChallenge>();
  const challengeId = challenge?.id ?? "";
  const [passwordStep, setPasswordStep] = useState<{ setupId: string } | { resetCode: string }>();
  const [recovery, setRecovery] = useState(false);
  const [passwordReset, setPasswordReset] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [feedbackField, setFeedbackField] = useState<AuthField>();
  const emailId = stageGoogleOnly ? "stage-email" : "owner-email";
  const auth = () => client();
  function validateFields(form: HTMLFormElement) {
    const errors: FieldErrors = {};
    let firstInvalid: HTMLInputElement | undefined;
    const password = form.elements.namedItem("password");
    for (const name of authFields) {
      const input = form.elements.namedItem(name);
      if (!(input instanceof HTMLInputElement)) continue;
      const error = name === "confirmPassword"
        ? validatePasswordConfirmation(input, password)
        : validateAuthField(name, input);
      if (!error) continue;
      errors[name] = error;
      firstInvalid ??= input;
    }
    setFieldErrors(errors);
    if (!firstInvalid) return true;
    setMessage("");
    requestAnimationFrame(() => firstInvalid.focus());
    return false;
  }
  function validatePasswordConfirmation(input: HTMLInputElement, password: RadioNodeList | Element | null) {
    if (!input.value) return "Confirm your new password.";
    if (password instanceof HTMLInputElement && input.value !== password.value) return "Passwords don’t match.";
  }
  function clearFieldError(name: AuthField) {
    setFieldErrors(current => current[name] ? { ...current, [name]: undefined } : current);
  }
  function onFieldChange(event: FormEvent<HTMLFormElement>) {
    const input = event.target;
    const name = input instanceof HTMLInputElement ? authFields.find(field => field === input.name) : undefined;
    if (!name) return;
    clearFieldError(name);
    if (name === "password") clearFieldError("confirmPassword");
    if (actionFailed && feedbackField) setMessage("");
  }
  function fieldFeedback(name: AuthField) {
    const localError = fieldErrors[name];
    const text = localError || (feedbackField === name ? message : "");
    const error = Boolean(localError || (text && actionFailed));
    const id = `auth-${name}-feedback`;
    const fieldName = name === "code" ? "verification code" : name === "confirmPassword" ? "password confirmation" : name;
    const note = <AuthFeedback id={id} text={text} error={error} dismissLabel={`Dismiss ${fieldName} error`} onDismiss={() => {
      clearFieldError(name);
      if (feedbackField === name) setMessage("");
      const inputId = name === "email" ? emailId : name === "code" ? "owner-code"
        : name === "confirmPassword" ? "stage-confirm-password" : "stage-password";
      requestAnimationFrame(() => document.getElementById(inputId)?.focus());
    }} />;
    return { describedBy: text ? id : undefined, invalid: error, note };
  }
  function showCode(id: string, requestedAt: number) {
    setChallenge({ id, resendAt: Date.now() + resendDelayMs, expiresAt: requestedAt + codeLifetimeMs });
    setPasswordStep(undefined);
    clearFieldError("code");
    setFeedbackField("code");
  }
  async function start() {
    const requestedAt = Date.now();
    const request = mode === "CONFIRM_GOOGLE_EMAIL" ? { intent: mode } : { intent: mode, email };
    const response = await auth().startOwnerEmail(request);
    showCode(response.challengeId, requestedAt);
  }
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending || (challenge && Date.now() >= challenge.expiresAt) || !validateFields(event.currentTarget)) return;
    const code = new FormData(event.currentTarget).get("code");
    setFeedbackField(challengeId ? "code" : "email");
    void run(async () => {
      if (!challengeId) { await start(); return; }
      const { next } = await auth().verifyOwnerEmail({ challengeId, code: String(code) });
      if (next === "RECOVERY_PROOF") { setRecovery(true); setFeedbackField(undefined); return; }
      if (next === "ACCOUNT") {
        window.location.assign(mode === "LOGIN" && openWorkspaceList ? workspaceEntry : "/account");
      } else {
        window.location.assign("/sign-in?result=recovered");
      }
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
  async function startPasswordCode() {
    const requestedAt = Date.now();
    const response = await auth().startOwnerPassword({ email, intent: passwordReset ? "RESET" : "REGISTER" });
    showCode(response.challengeId, requestedAt);
  }
  function submitPassword(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    if (pending || !validateFields(form)) return;
    const values = new FormData(form);
    const signingIn = mode === "LOGIN" && !passwordReset;
    if (challenge && !passwordStep) {
      if (Date.now() >= challenge.expiresAt) return;
      const code = String(values.get("code"));
      setFeedbackField("code");
      void run(async () => {
        if (passwordReset) {
          setPasswordStep({ resetCode: code });
        } else {
          const { setupId } = await auth().verifyOwnerPasswordSignup({ challengeId, code });
          setPasswordStep({ setupId });
        }
        setFeedbackField(undefined);
        requestAnimationFrame(() => document.getElementById("stage-password")?.focus());
      }, error => {
        requestAnimationFrame(() => {
          const input = document.getElementById("owner-code");
          if (input instanceof HTMLInputElement) { input.focus(); input.select(); }
        });
        return error instanceof ApiError && error.status === 401
          ? "That verification code is invalid or expired." : failure(error);
      });
      return;
    }
    const target = signingIn || passwordStep ? "password" : "email";
    setFeedbackField(target);
    void run(async () => {
      const password = String(values.get("password") ?? "");
      if (signingIn) {
        await auth().loginOwnerPassword({ email, password });
        window.location.assign(openWorkspaceList ? workspaceEntry : "/account");
        return;
      }
      if (!challengeId) {
        await startPasswordCode();
        return;
      }
      if (!passwordStep) return;
      const result = "setupId" in passwordStep
        ? await auth().completeOwnerPasswordSignup({ setupId: passwordStep.setupId, password })
        : await auth().finishOwnerPassword({ challengeId, code: passwordStep.resetCode, password });
      if (result.next === "ACCOUNT") {
        window.location.assign(openWorkspaceList ? workspaceEntry : "/account");
      } else {
        setPasswordStep(undefined);
        setChallenge(undefined);
        setPasswordReset(false);
        setFeedbackField("password");
        setMessage("Password changed. Sign in with your new password.");
      }
    }, error => {
      if (error instanceof ApiError) {
        if (error.status === 400 && challengeId) {
          setFeedbackField("password");
          return "Choose a longer, unique password.";
        }
        if (error.status === 400 && target === "email") return "Enter a valid email address.";
        if (error.status === 401 && passwordStep && "setupId" in passwordStep) {
          restartEmailStep();
          setFeedbackField("email");
          return "Password setup is no longer valid. Request a new code or sign in.";
        }
        if (error.status === 401 && passwordStep) {
          setPasswordStep(undefined);
          setFeedbackField("code");
          return "That verification code is invalid or expired.";
        }
        if (error.status === 401 && target === "password") return "The email address or password is incorrect.";
      }
      return failure(error);
    });
  }
  const passwordEntry = passwordAuth && (mode === "LOGIN" || mode === "REGISTER");
  function restartEmailStep() {
    setChallenge(undefined);
    setPasswordStep(undefined);
    setMessage("");
    setFieldErrors({});
    setFeedbackField(undefined);
    requestAnimationFrame(() => document.getElementById(emailId)?.focus());
  }

  if (challenge && !passwordStep && !recovery) {
    const entry = fieldFeedback("code");
    const canEditEmail = mode !== "CONFIRM_GOOGLE_EMAIL";
    const backLabel = mode === "REGISTER" || mode === "CONFIRM_GOOGLE_EMAIL" ? "Back to sign up"
      : passwordReset ? "Back to password reset" : mode === "RECOVER" ? "Back to recovery" : "Back to sign-in";
    return <EmailVerification key={challenge.id} email={canEditEmail ? email : undefined}
      resendAt={challenge.resendAt} expiresAt={challenge.expiresAt} pending={pending} legal={stageGoogleOnly && passwordEntry}
      submitLabel={passwordEntry && passwordReset ? "Continue to password" : "Verify OTP"} backLabel={backLabel}
      describedBy={entry.describedBy} invalid={entry.invalid} feedback={entry.note}
      onSubmit={passwordEntry ? submitPassword : submit} onChange={onFieldChange}
      onChangeEmail={canEditEmail ? restartEmailStep : undefined}
      onBack={canEditEmail ? restartEmailStep : () => window.location.assign("/register")}
      onResend={() => {
        if (pending || Date.now() < challenge.resendAt) return;
        clearFieldError("code");
        setFeedbackField("code");
        void run(passwordEntry ? startPasswordCode : start);
      }} />;
  }

  const entry = fieldFeedback("email");
  const entryField = (
    <div>
      {mode !== "CONFIRM_GOOGLE_EMAIL" && <div className={cardStyles.field}>
        <label htmlFor={emailId}>Email address</label>
        <input id={emailId} name="email" type="email" placeholder="Enter your email address" autoComplete="email"
          value={email} readOnly={pending} onChange={event => setEmail(event.target.value)} maxLength={254} required
          aria-describedby={entry.describedBy} aria-invalid={entry.invalid || undefined} />
      </div>}
      {entry.note}
    </div>
  );
  if (stageGoogleOnly || passwordEntry) {
    const registering = mode === "REGISTER";
    function togglePasswordReset() {
      restartEmailStep();
      setPasswordReset(!passwordReset);
    }
    function backToCode() {
      setPasswordStep(undefined);
      setFieldErrors({});
      setMessage("");
      setFeedbackField("code");
    }
    const title = passwordStep ? "Set your password"
      : registering ? "Create your account" : passwordReset ? "Reset your password" : "Sign in to your account";
    const description = passwordStep ? (passwordReset ? "We’ll check your code when you reset your password."
      : "Email verified. Create a password for your account.")
      : passwordReset ? "Enter the email you use to sign in with a password."
      : registering ? (googleSignup ? "Continue with Google to create your account."
        : passwordAuth ? "Use an email address you control." : "Use your invited Google account.")
      : passwordAdded ? "Password added. Sign in with Google or your new password." : "Access your BusinessOS workspace.";
    const showPasswordField = Boolean(passwordStep) || (!registering && !passwordReset);
    const submitLabel = passwordStep ? (passwordReset ? "Reset password" : "Create account")
      : showPasswordField ? "Sign in" : "Send verification code";
    const password = fieldFeedback("password");
    const confirmation = fieldFeedback("confirmPassword");
    const providerFeedback = feedbackField === undefined ? message : "";
    return (
      <OwnerAuthPanel title={title} description={description} legal={stageGoogleOnly}>
        {passwordAuth && passwordStep && <ol className={cardStyles.steps} role="list"
          aria-label={passwordReset ? "Password reset steps" : "Signup steps"}>
          {passwordSteps.map(item => <li key={item} aria-current={item === "Password" ? "step" : undefined}>{item}</li>)}
        </ol>}
        {passwordAuth && <form key={passwordReset ? "reset" : mode} className={cardStyles.form}
          onSubmit={submitPassword} onChange={onFieldChange} noValidate>
          {!passwordStep && entryField}
          {showPasswordField && <div>
            <OwnerPasswordField key={challengeId || "login"} fresh={Boolean(challengeId)}
              describedBy={password.describedBy} invalid={password.invalid} />
            {password.note}
          </div>}
          {passwordStep && <div>
            <OwnerPasswordField confirm describedBy={confirmation.describedBy} invalid={confirmation.invalid} />
            {confirmation.note}
          </div>}
          {!registering && !passwordReset && <button type="button" className={cardStyles.forgot} disabled={pending} onClick={togglePasswordReset}>
            Forgot password?
          </button>}
          <button className={cardStyles.submit} type="submit" disabled={pending}>
            {pending ? "Please wait…" : submitLabel}
          </button>
        </form>}
        {googleEnabled && !passwordReset && !(registering && challengeId) && <>
          <OwnerAuthProviders pending={pending} showDivider={passwordAuth} onGoogle={() => {
            setFeedbackField(undefined);
            void run(google);
          }} />
          <AuthFeedback text={providerFeedback} error={actionFailed} dismissLabel="Dismiss Google error" onDismiss={() => {
            if (feedbackField === undefined) setMessage("");
            requestAnimationFrame(() => document.getElementById("stage-google")?.focus());
          }} />
        </>}
        <nav aria-label="Account options" className={cardStyles.account}>
          {passwordStep && <button type="button" disabled={pending} onClick={passwordReset ? backToCode : restartEmailStep}>
            {passwordReset ? "Back to verification code" : "Back to sign up"}
          </button>}
          {passwordReset
            ? <>{stageGoogleOnly && <p>Use Google to sign in? Go back to sign-in and choose Google. For help with a passkey-protected account, contact the staging administrator.</p>}
              <button type="button" disabled={pending} onClick={togglePasswordReset}>Back to sign-in</button></>
            : registering ? <p>Already have an account? <Link href="/sign-in">Sign in</Link></p>
            : <p>Don’t have an account? <Link href="/register">Sign up</Link></p>}
        </nav>
      </OwnerAuthPanel>
    );
  }
  const showGoogle = !challengeId && (mode === "REGISTER" || mode === "LOGIN");
  const title = recovery ? "Verify your identity" : headings[mode];
  const description = recovery ? "Use an enrolled backup passkey to complete recovery."
    : mode === "RECOVER" ? "Enter your verified email address to recover access."
    : mode === "CONFIRM_GOOGLE_EMAIL" ? "Send a code to the email address from Google." : undefined;
  return (
    <OwnerAuthPanel title={title} description={description}>
      {recovery ? <div className={cardStyles.form}>
        <button id="backup-passkey" className={cardStyles.submit} data-variant="primary" type="button" disabled={pending} onClick={() => void run(backup)}>
          Use backup passkey
        </button>
      </div> : <form className={cardStyles.form} onChange={onFieldChange} onSubmit={submit} noValidate>
        {entryField}
        <button className={cardStyles.submit} type="submit" disabled={pending}>
          {pending ? "Working…" : "Send code"}
        </button>
      </form>}
      {showGoogle && <OwnerAuthProviders pending={pending} showDivider onGoogle={() => {
        setFeedbackField(undefined);
        void run(google);
      }} />}
      <AuthFeedback text={feedbackField === undefined ? message : ""} error={actionFailed} dismissLabel="Dismiss authentication error" onDismiss={() => {
        setMessage("");
        document.getElementById(recovery ? "backup-passkey" : "stage-google")?.focus();
      }} />
      <nav className={cardStyles.account} aria-label="Account options">
        {mode !== "LOGIN" ? <Link href="/sign-in">Sign in</Link> : <Link href="/register">Create an account</Link>}
        {mode !== "RECOVER" ? <Link href="/recover">Recover access</Link> : null}
      </nav>
    </OwnerAuthPanel>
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

function OwnerPasswordLink({ csrfToken, returning }: { csrfToken: string; returning: boolean }) {
  const { run, pending, message, setMessage, actionFailed } = useAction();
  const [state, setState] = useState<OwnerPasswordLinkStatus["state"]>();
  const [statusError, setStatusError] = useState("");
  const [errors, setErrors] = useState<FieldErrors>({});
  const [target, setTarget] = useState<"code" | "password">();
  const [showReturnNotice, setShowReturnNotice] = useState(returning);

  useEffect(() => {
    const controller = new AbortController();
    void client().getOwnerPasswordLink({ csrfToken, signal: controller.signal })
      .then(result => setState(result.state))
      .catch((error: unknown) => {
        if (!controller.signal.aborted) setStatusError(failure(error));
      });
    return () => controller.abort();
  }, [csrfToken]);

  function startLink() {
    setShowReturnNotice(false);
    void run(async () => {
      const { authorizationUrl } = await client().startOwnerPasswordLink({}, { csrfToken });
      window.location.assign(authorizationUrl);
    });
  }

  function finishLink(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    const form = event.currentTarget;
    const code = form.elements.namedItem("code");
    const password = form.elements.namedItem("password");
    if (!(code instanceof HTMLInputElement) || !(password instanceof HTMLInputElement)) return;
    const invalid = { code: validateAuthField("code", code), password: validateAuthField("password", password) };
    setErrors(invalid);
    setMessage("");
    if (invalid.code || invalid.password) {
      (invalid.code ? code : password).focus();
      return;
    }
    setTarget("code");
    void run(async () => {
      await client().finishOwnerPasswordLink({ code: code.value, password: password.value }, { csrfToken });
      window.location.assign("/sign-in?result=password-added");
    }, error => {
      if (error instanceof ApiError && error.status === 400) {
        setTarget("password");
        return "Choose a longer, unique password.";
      }
      if (error instanceof ApiError && error.status === 401) return "That code is invalid or expired. Start again if needed.";
      return failure(error);
    });
  }

  if (state === "UNAVAILABLE" && !statusError) return null;
  if (state !== "VERIFY_EMAIL") {
    return <>
      {state === "AVAILABLE" && <button className={cardStyles.submit} data-variant="primary" type="button" disabled={pending} onClick={startLink}>
        {pending ? "Connecting to Google…" : "Add password"}
      </button>}
      <AuthFeedback text={message || statusError || (showReturnNotice && state === "AVAILABLE" ? "Verification could not be completed. Start again." : "")}
        error={actionFailed || Boolean(statusError) || showReturnNotice} dismissLabel="Dismiss password setup message"
        onDismiss={() => { setMessage(""); setStatusError(""); setShowReturnNotice(false); }} />
    </>;
  }

  const codeError = errors.code || (target === "code" ? message : "");
  const passwordError = errors.password || (target === "password" ? message : "");
  function dismiss(field: "code" | "password") {
    setErrors(current => ({ ...current, [field]: undefined }));
    if (target === field) setMessage("");
  }
  return (
    <form className={cardStyles.form} aria-label="Add password" onSubmit={finishLink} noValidate onChange={event => {
      const input = event.target;
      if (input instanceof HTMLInputElement && (input.name === "code" || input.name === "password")) dismiss(input.name);
    }}>
      <p className={cardStyles.stepText}>Enter the code sent to your verified email and choose a password.</p>
      <div>
        <div className={cardStyles.field}>
          <CodeField describedBy={codeError ? "link-code-feedback" : undefined} invalid={Boolean(codeError)} />
        </div>
        <AuthFeedback id="link-code-feedback" text={codeError || ""} error={Boolean(codeError)} dismissLabel="Dismiss verification code error"
          onDismiss={() => { dismiss("code"); document.getElementById("owner-code")?.focus(); }} />
      </div>
      <div>
        <OwnerPasswordField fresh describedBy={passwordError ? "link-password-feedback" : undefined} invalid={Boolean(passwordError)} />
        <AuthFeedback id="link-password-feedback" text={passwordError || ""} error={Boolean(passwordError)} dismissLabel="Dismiss password error"
          onDismiss={() => { dismiss("password"); document.getElementById("stage-password")?.focus(); }} />
      </div>
      <button className={cardStyles.submit} type="submit" disabled={pending}>{pending ? "Adding password…" : "Confirm and add password"}</button>
      <button className={cardStyles.secondary} type="button" disabled={pending} onClick={() => {
        setErrors({});
        setMessage("");
        setShowReturnNotice(false);
        setState("AVAILABLE");
      }}>Back to account</button>
    </form>
  );
}

export function OwnerAccount({ workspacesEnabled = false, stageGoogleOnly = false, stageRolePilot = false,
  passwordLinkEnabled = false, passwordLinkReturn = false, localPasskeysOptional = false }:
  { workspacesEnabled?: boolean; stageGoogleOnly?: boolean; stageRolePilot?: boolean;
    passwordLinkEnabled?: boolean; passwordLinkReturn?: boolean; localPasskeysOptional?: boolean }) {
  const { pending, message, setMessage, run, actionFailed } = useAction();
  const [session, setSession] = useState<OwnerSessionView>();
  const [sessionError, setSessionError] = useState("");
  const [loading, setLoading] = useState(true);
  const [challengeId, setChallengeId] = useState("");
  const [codeError, setCodeError] = useState("");
  const [confirm, setConfirm] = useState(false);
  const [stageAccess, setStageAccess] = useState<"OWNER" | "MEMBER">();

  useEffect(() => {
    const controller = new AbortController();
    void currentSession(controller.signal).then(setSession).catch((error: unknown) => {
      if (!controller.signal.aborted && !(error instanceof ApiError && error.status === 401)) setSessionError(failure(error));
    }).finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, []);

  const csrfToken = session?.csrfToken;
  const elevated = session?.state === "ACTIVE" && session.assurance === "ELEVATED";
  const active = session?.state === "ACTIVE";
  useEffect(() => {
    if (!stageGoogleOnly || !stageRolePilot || !active) return;
    const controller = new AbortController();
    void client().listWorkspaces({}, { signal: controller.signal }).then(({ items }) => {
      if (!controller.signal.aborted) setStageAccess(items.find(item => item.kind === "OWNER")?.kind ?? items[0]?.kind);
    }).catch(() => {});
    return () => controller.abort();
  }, [active, stageGoogleOnly, stageRolePilot]);
  function contact() {
    return run(async () => {
      if (!csrfToken) return;
      const challenge = await client().verifyOwnerEnrollmentContact({ action: "START" }, { csrfToken });
      if (challenge) setChallengeId(challenge.challengeId);
    });
  }
  function enrollment(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const input = event.currentTarget.elements.namedItem("code");
    if (!(input instanceof HTMLInputElement)) return;
    const error = validateAuthField("code", input);
    setCodeError(error ?? "");
    if (error) {
      requestAnimationFrame(() => input.focus());
      return;
    }
    const code = input.value;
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
  const description = loading ? undefined : !active ? "Sign in to manage your account."
    : stageGoogleOnly ? "Signed in to BusinessOS staging."
    : localPasskeysOptional ? "Signed in to the local BusinessOS preview."
    : elevated ? "Privileged verification is active." : "Verify with a passkey for privileged actions.";
  return (
    <OwnerAuthPanel title="Your account" description={description} legal={stageGoogleOnly} variant="account">
      <div className={cardStyles.form}>
        {loading ? <p className={cardStyles.stepText} role="status">Checking your session…</p>
          : !active ? <Link id="account-sign-in" className={cardStyles.submit} data-ads-button="" data-variant="primary" href="/sign-in">Sign in</Link> : <>
            {stageGoogleOnly && passwordLinkEnabled && csrfToken && <OwnerPasswordLink csrfToken={csrfToken} returning={passwordLinkReturn} />}
            {(!stageGoogleOnly && workspacesEnabled || stageAccess) && <Link className={cardStyles.submit} data-ads-button="" data-variant="primary" href={workspaceEntry}>Your workspaces</Link>}
            {(!stageGoogleOnly || stageAccess === "OWNER") && <>
              <h2 className={cardStyles.accountLabel}>Account security</h2>
              {!localPasskeysOptional && <>
                {!challengeId ? <button className={cardStyles.secondary} type="button" disabled={pending} onClick={() => void contact()}>
                  Set up a passkey
                </button> : <form className={cardStyles.form} onSubmit={enrollment} onChange={() => setCodeError("")} noValidate>
                  <div>
                    <div className={cardStyles.field}>
                      <CodeField describedBy={codeError ? "enrollment-code-feedback" : undefined} invalid={Boolean(codeError)} />
                    </div>
                    <AuthFeedback id="enrollment-code-feedback" text={codeError} error={Boolean(codeError)} dismissLabel="Dismiss verification code error"
                      onDismiss={() => { setCodeError(""); document.getElementById("owner-code")?.focus(); }} />
                  </div>
                  <button className={cardStyles.submit} type="submit" disabled={pending}>Verify code and add passkey</button>
                </form>}
                <button className={cardStyles.secondary} type="button" disabled={pending} onClick={() => void verify(false)}>Verify with passkey</button>
              </>}
              {elevated && !stageGoogleOnly && <>
                {!localPasskeysOptional && <button className={cardStyles.secondary} type="button" disabled={pending} onClick={() => void verify(true)}>Add a backup passkey</button>}
                {confirm ? <div className={cardStyles.form} role="group" aria-label="Confirm sign out everywhere">
                  <p className={cardStyles.stepText}>All devices will need to sign in again.</p>
                  <button className={cardStyles.submit} data-variant="danger" type="button" disabled={pending} onClick={() => void logout(true)}>Confirm sign out everywhere</button>
                  <button className={cardStyles.secondary} type="button" onClick={() => setConfirm(false)}>Cancel</button>
                </div> : <button className={cardStyles.secondary} data-logout-all="" type="button" onClick={() => setConfirm(true)}>Sign out everywhere</button>}
              </>}
            </>}
            <button id="account-sign-out" className={cardStyles.secondary} type="button" disabled={pending} onClick={() => void logout(false)}>Sign out</button>
          </>}
      </div>
      <AuthFeedback text={message || sessionError} error={actionFailed || Boolean(sessionError)} dismissLabel="Dismiss account error"
        onDismiss={() => { setMessage(""); setSessionError(""); document.getElementById(active ? "account-sign-out" : "account-sign-in")?.focus(); }} />
    </OwnerAuthPanel>
  );
}
