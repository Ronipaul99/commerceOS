"use client";

import { useEffect, useState } from "react";
import type { FormEventHandler, ReactNode } from "react";
import { OwnerAuthPanel } from "./panel";
import styles from "./sign-in.module.css";

export function CodeField({ describedBy, invalid, focusOnMount = false }: {
  describedBy?: string; invalid?: boolean; focusOnMount?: boolean;
} = {}) {
  const [code, setCode] = useState("");
  const [caret, setCaret] = useState(0);
  return <>
    <label htmlFor="owner-code">One-time code</label>
    <div className={styles.codeEntry}>
      <input id="owner-code" name="code" autoComplete="one-time-code" inputMode="numeric" pattern="[0-9]{6}" maxLength={6}
        autoFocus={focusOnMount} required aria-describedby={describedBy} aria-invalid={invalid || undefined} value={code}
        onSelect={event => setCaret(event.currentTarget.selectionStart ?? 0)}
        onChange={event => {
          const next = event.currentTarget.value.replace(/[^0-9]/g, "");
          setCode(next);
          setCaret(Math.min(event.currentTarget.selectionStart ?? next.length, next.length));
        }}
        onPaste={event => {
          const pasted = event.clipboardData.getData("text").trim().replace(/[\s-]/g, "");
          if (!/^[0-9]{6}$/.test(pasted)) return;
          event.preventDefault();
          setCode(pasted);
          setCaret(6);
        }} />
      <div className={styles.codeCells} aria-hidden="true">
        {Array.from({ length: 6 }, (_, index) => <span key={index} data-active={index === Math.min(caret, 5) || undefined}>
          {code[index] || (focusOnMount && <span className={styles.emptyDigit}>0</span>)}
        </span>)}
      </div>
    </div>
  </>;
}

function maskEmail(email: string) {
  const [name, domain] = email.trim().split("@");
  return name && domain ? name.slice(0, Math.min(2, Math.max(0, name.length - 1))) + "***@" + domain : "***";
}

type VerificationProps = {
  email?: string;
  resendAt: number;
  expiresAt: number;
  pending: boolean;
  legal?: boolean;
  submitLabel: string;
  backLabel: string;
  describedBy?: string;
  invalid?: boolean;
  feedback: ReactNode;
  onSubmit: FormEventHandler<HTMLFormElement>;
  onChange: FormEventHandler<HTMLFormElement>;
  onChangeEmail?: () => void;
  onResend: () => void;
  onBack: () => void;
};

export function EmailVerification({ email, resendAt, expiresAt, pending, legal, submitLabel, backLabel, describedBy,
  invalid, feedback, onSubmit, onChange, onChangeEmail, onResend, onBack }: VerificationProps) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const update = () => setNow(Date.now());
    const timer = window.setInterval(() => {
      update();
      if (Date.now() >= Math.max(resendAt, expiresAt)) window.clearInterval(timer);
    }, 250);
    window.addEventListener("focus", update);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("focus", update);
    };
  }, [resendAt, expiresAt]);
  const seconds = Math.max(0, Math.ceil((resendAt - now) / 1000));
  const countdown = [Math.floor(seconds / 60), seconds % 60].map(part => String(part).padStart(2, "0")).join(":");
  const expired = now >= expiresAt;
  return (
    <OwnerAuthPanel title="Verify your email" description="Enter the six-digit verification code from your email." verification legal={legal}>
      <form className={styles.form} onSubmit={onSubmit} onChange={onChange} noValidate>
        {email && <div className={styles.codeRecipient}>
          <div className={styles.recipientAddress}>
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round"
              strokeLinejoin="round" aria-hidden="true">
              <rect x="2" y="4" width="20" height="16" rx="2" /><path d="m3 6 9 7 9-7" />
            </svg>
            <strong>{maskEmail(email)}</strong>
          </div>
          {onChangeEmail && <button type="button" data-variant="ghost" disabled={pending} onClick={onChangeEmail}>
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round"
              strokeLinejoin="round" aria-hidden="true">
              <path d="m14 6 4 4M4 20l4-.8L20 7.2a2.8 2.8 0 0 0-4-4L4 15.2 4 20Z" />
            </svg>
            Change email
          </button>}
        </div>}
        <div className={styles.field}>
          <CodeField describedBy={describedBy} invalid={invalid} focusOnMount />
          {feedback}
        </div>
        <div className={styles.codeResend}>
          <span>Didn’t receive the code?</span>
          <span className={styles.resendAction}>
            <button type="button" data-variant="ghost" disabled={pending || seconds > 0} onClick={onResend}>Resend OTP</button>
            {seconds > 0 && <span>in <time dateTime={`PT${seconds}S`}>{countdown}</time></span>}
          </span>
        </div>
        <p className={expired ? styles.codeExpiry : "sr-only"} role="status">
          {expired ? "Code expired. Request a new one." : seconds === 0 ? "You can request a new code." : ""}
        </p>
        <button className={styles.submit} type="submit" disabled={pending || expired}>{pending ? "Please wait…" : submitLabel}</button>
        <button className={styles.codeBack} type="button" data-variant="ghost" disabled={pending} onClick={onBack}>{backLabel}</button>
      </form>
    </OwnerAuthPanel>
  );
}
