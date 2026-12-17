"use client";

import { useEffect, useId, useRef } from "react";
import type { ReactNode } from "react";

export function TaskDialog({ title, children, onDismiss, drawer = false, busy = false }: {
  title: string; children: ReactNode; onDismiss: () => void; drawer?: boolean; busy?: boolean;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const id = useId();
  useEffect(() => {
    const modal = ref.current!;
    modal.showModal();
    const initial = modal.querySelector<HTMLElement>("[data-initial-focus]") ??
      modal.querySelector<HTMLElement>("input:not([disabled]):not([type=hidden])");
    initial?.focus();
    return () => modal.close();
  }, []);
  return <dialog ref={ref} className="ads-task-dialog" data-drawer={drawer} aria-labelledby={id}
    onCancel={e => { e.preventDefault(); if (!busy) onDismiss(); }}>
    <header><h2 id={id}>{title}</h2>
      <button type="button" data-variant="ghost" disabled={busy} aria-label={"Close " + title} onClick={onDismiss}>
        <svg width="18" height="18" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2" aria-hidden="true"><path d="M5 5l14 14M19 5 5 19"/></svg>
      </button>
    </header>
    <div>{children}</div>
  </dialog>;
}
