"use client";

import type { ReactNode } from "react";
import { useState } from "react";
import Image from "next/image";
import businessOsMark from "./businessos-mark.svg";
import styles from "./sign-in.module.css";

export function OwnerAuthPanel({ title, description, legal = false, verification = false, variant = "entry", children }:
  { title: string; description?: string; legal?: boolean; verification?: boolean; variant?: "entry" | "account"; children: ReactNode }) {
  const appearance = variant === "entry" ? styles.entry : undefined;
  const className = [styles.surface, appearance, verification && styles.verification].filter(Boolean).join(" ");
  return (
    <main className={className}>
      <div className={styles.layout}>
        <section className={styles.card} aria-labelledby="auth-title">
          <header className={styles.header}>
            {verification ? <div className={styles.verificationBrand}>
              <Image src={businessOsMark} className={styles.mark} alt="" unoptimized />
              <div><strong>Amibey</strong><span>BusinessOS</span></div>
            </div> : <div className={styles.brand}>
              <div className={styles.brandRow}>
                <Image src={businessOsMark} className={styles.mark} alt="" unoptimized />
                <strong>Amibey</strong>
              </div>
              <span>BusinessOS</span>
            </div>}
            <h1 id="auth-title">{title}</h1>
            {description && <p>{description}</p>}
          </header>
          {children}
        </section>
        {legal && <nav aria-label="Legal" className={styles.legal}>
          <a href="/privacy">Privacy policy</a>
          <a href="/terms">Terms of service</a>
        </nav>}
      </div>
    </main>
  );
}

export function OwnerPasswordField({ fresh = false, confirm = false, describedBy, invalid }:
  { fresh?: boolean; confirm?: boolean; describedBy?: string; invalid?: boolean }) {
  const [visible, setVisible] = useState(false);
  const fieldId = confirm ? "stage-confirm-password" : "stage-password";
  const label = confirm ? "Confirm password" : fresh ? "New password" : "Password";
  const minimumLength = fresh ? 15 : undefined;
  const helpId = minimumLength && !confirm && !invalid ? fieldId + "-help" : undefined;
  const description = [helpId, describedBy].filter(Boolean).join(" ") || undefined;
  return (
    <div className={styles.field}>
      <label htmlFor={fieldId}>{label}</label>
      <div className={styles.password}>
        <input id={fieldId} name={confirm ? "confirmPassword" : "password"} type={visible ? "text" : "password"} required
          autoComplete={fresh || confirm ? "new-password" : "current-password"} minLength={minimumLength} maxLength={128}
          placeholder={confirm ? "Re-enter your new password" : fresh ? "Enter your new password" : "Enter your password"}
          aria-describedby={description} aria-invalid={invalid || undefined} />
        <button type="button" className={styles.reveal}
          aria-label={`${visible ? "Hide" : "Show"} ${confirm ? "password confirmation" : "password"}`}
          aria-controls={fieldId} onClick={() => setVisible(!visible)}>
          <svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" strokeWidth="1.8"
            strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12Z" />
            <circle cx="12" cy="12" r="2.7" />
            {visible && <path d="m3 3 18 18" />}
          </svg>
        </button>
      </div>
      {helpId && <small id={helpId} className={styles.fieldHelp}>Use at least {minimumLength} characters.</small>}
    </div>
  );
}

export function OwnerAuthProviders({ pending, onGoogle, showDivider }: { pending: boolean; onGoogle: () => void; showDivider: boolean }) {
  return (
    <div className={styles.social}>
      {showDivider && <p className={styles.divider}>or continue with</p>}
      <button id="stage-google" type="button" className={styles.provider} disabled={pending} onClick={onGoogle}>
        <svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true">
          <path fill="#4285f4" d="M23.5 12.3c0-.8-.1-1.5-.2-2.3H12v4.5h6.5a5.6 5.6 0 0 1-2.4 3.6v3h3.9c2.3-2.1 3.5-5.1 3.5-8.8Z" />
          <path fill="#34a853" d="M12 24c3.2 0 5.9-1.1 8-2.9l-3.9-3c-1.1.7-2.5 1.1-4.1 1.1-3.1 0-5.8-2.1-6.7-4.9h-4v3.1A12 12 0 0 0 12 24Z" />
          <path fill="#fbbc05" d="M5.3 14.3a7.3 7.3 0 0 1 0-4.6V6.6h-4a12 12 0 0 0 0 10.8l4-3.1Z" />
          <path fill="#ea4335" d="M12 4.8c1.8 0 3.3.6 4.6 1.8l3.5-3.5A11.5 11.5 0 0 0 12 0 12 12 0 0 0 1.3 6.6l4 3.1c.9-2.8 3.6-4.9 6.7-4.9Z" />
        </svg>
        Continue with Google
      </button>
    </div>
  );
}
