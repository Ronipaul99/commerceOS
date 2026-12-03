"use client";

import type { ReactNode } from "react";
import { useState } from "react";
import Image from "next/image";
import businessOsMark from "./businessos-mark.svg";
import styles from "./sign-in.module.css";

export function OwnerAuthPanel({ title, description, legal = false, verification = false, children }:
  { title: string; description?: string; legal?: boolean; verification?: boolean; children: ReactNode }) {
  return (
    <main className={verification ? `${styles.surface} ${styles.verification}` : styles.surface}>
      <div className={styles.layout}>
        <section className={styles.card} aria-labelledby="auth-title">
          <header className={styles.header}>
            <div className={styles.brand}>
              <div className={styles.brandRow}>
                <Image src={businessOsMark} className={styles.mark} alt="" unoptimized />
                <strong>Amibey</strong>
              </div>
              <span>BusinessOS</span>
            </div>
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
  return (
    <div className={styles.field}>
      <label htmlFor={fieldId}>{label}</label>
      <div className={styles.password}>
        <input id={fieldId} name={confirm ? "confirmPassword" : "password"} type={visible ? "text" : "password"} required
          autoComplete={fresh || confirm ? "new-password" : "current-password"} minLength={fresh ? 15 : undefined} maxLength={128}
          placeholder={confirm ? "Re-enter your new password" : fresh ? "Enter your new password" : "Enter your password"}
          aria-describedby={describedBy} aria-invalid={invalid || undefined} />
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
    </div>
  );
}

export function OwnerAuthProviders({ pending, onGoogle, showDivider }: { pending: boolean; onGoogle: () => void; showDivider: boolean }) {
  return (
    <div className={styles.social}>
      {showDivider && <p className={styles.divider}>or continue with</p>}
      <div className={styles.providers}>
        <button id="stage-google" type="button" className={styles.provider} aria-label="Continue with Google" disabled={pending} onClick={onGoogle}>
          <svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true">
            <path fill="#4285f4" d="M23.5 12.3c0-.8-.1-1.5-.2-2.3H12v4.5h6.5a5.6 5.6 0 0 1-2.4 3.6v3h3.9c2.3-2.1 3.5-5.1 3.5-8.8Z" />
            <path fill="#34a853" d="M12 24c3.2 0 5.9-1.1 8-2.9l-3.9-3c-1.1.7-2.5 1.1-4.1 1.1-3.1 0-5.8-2.1-6.7-4.9h-4v3.1A12 12 0 0 0 12 24Z" />
            <path fill="#fbbc05" d="M5.3 14.3a7.3 7.3 0 0 1 0-4.6V6.6h-4a12 12 0 0 0 0 10.8l4-3.1Z" />
            <path fill="#ea4335" d="M12 4.8c1.8 0 3.3.6 4.6 1.8l3.5-3.5A11.5 11.5 0 0 0 12 0 12 12 0 0 0 1.3 6.6l4 3.1c.9-2.8 3.6-4.9 6.7-4.9Z" />
          </svg>
          Google
        </button>
        <button type="button" className={styles.provider} disabled aria-label="Facebook sign-in unavailable" title="Facebook sign-in is unavailable">
          <svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true">
            <circle cx="12" cy="12" r="12" fill="#087cef" />
            <path fill="white" d="M13.9 24V14.8H17l.5-3.6h-3.6V8.9c0-1 .3-1.7 1.8-1.7h1.9V4a23 23 0 0 0-2.8-.1C12 3.9 10 5.6 10 8.7v2.5H7v3.6h3V24Z" />
          </svg>
          Facebook
        </button>
        <button type="button" className={styles.provider} disabled aria-label="Apple sign-in unavailable" title="Apple sign-in is unavailable">
          <svg viewBox="0 0 24 24" width="24" height="24" fill="currentColor" aria-hidden="true">
            <path d="M18.7 12.6c0-2.3 1.9-3.5 2-3.6-1.1-1.6-2.8-1.8-3.4-1.9-1.5-.2-2.9.9-3.7.9-.8 0-2-.9-3.3-.8-1.7 0-3.4 1-4.3 2.5-1.8 3.1-.5 7.7 1.2 10.2.9 1.2 1.8 2.6 3.1 2.6s1.8-.9 3.4-.9c1.5 0 2 .9 3.4.8s2.2-1.2 3-2.5c1-1.4 1.4-2.8 1.4-2.9-.1 0-2.8-1.1-2.8-4.4ZM16.5 5.5c.7-.9 1.2-2 1.1-3.2-1 .1-2.2.7-3 1.5-.7.7-1.3 1.8-1.1 3 1.1.1 2.2-.5 3-1.3Z" />
          </svg>
          Apple
        </button>
      </div>
    </div>
  );
}
