"use client";

import { useId, useRef, useState } from "react";

type Props = {
  disabled: boolean;
  pending: boolean;
  error: string;
  onLookup: (code: string) => void;
  onChange: () => void;
  className?: string;
  hint?: string;
  actionLabel?: string;
  clearOnSubmit?: boolean;
};

/** Keyboard scanners submit Enter only inside this standalone form. */
export function BarcodeLookup({ disabled, pending, error, onLookup, onChange, className, hint, actionLabel, clearOnSubmit }: Props) {
  const id = useId();
  const field = useRef<HTMLInputElement>(null);
  const [code, setCode] = useState("");
  const [invalid, setInvalid] = useState(false);
  const problem = invalid ? "Enter a complete barcode of 1 to 48 characters without spaces." : error;
  return <form aria-label="Barcode lookup" onSubmit={event => {
    event.preventDefault();
    if (disabled) return;
    field.current?.focus();
    field.current?.select();
    // Reject oversized scans in full. Truncating could turn one code into another.
    if (!/^[!-~]{1,48}$/.test(code)) { setInvalid(true); return; }
    onLookup(code);
    if (clearOnSubmit) setCode("");
  }}>
    <div className={className}>
      <label>Scan or enter barcode
        <input ref={field} type="text" autoComplete="off" autoCapitalize="off" spellCheck={false}
          enterKeyHint="search" onFocus={event => event.currentTarget.select()} placeholder="Exact barcode" value={code} disabled={disabled}
          aria-describedby={id} aria-invalid={!!problem} onChange={event => {
            setCode(event.target.value);
            setInvalid(false);
            onChange();
          }} />
      </label>
      <button type="submit" data-variant="ghost" disabled={disabled || !code || pending}>{actionLabel ?? "Find variant"}</button>
    </div>
    <div id={id}>
      {problem ? <p role="alert">{problem}</p>
        : <small role="status">{pending ? "Looking up barcode…" : hint ?? "Search all active variants in this workspace."}</small>}
    </div>
  </form>;
}
