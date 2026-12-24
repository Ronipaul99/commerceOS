import { useEffect, useRef, useState } from "react";
import { ApiError, BusinessOSApiClient } from "@businessos/api-client";
import type { TransferBarcodeMatch, TransferDetail } from "@businessos/api-contracts";
import { BarcodeLookup } from "@businessos/ui-web";
import local from "./transfers.module.css";

type Props = {
  detail: TransferDetail;
  leg: TransferBarcodeMatch["leg"];
  workspaceContextVersion: number;
  disabled: boolean;
  onDenied: () => void;
  onConflict: () => void;
};

export function TransferBarcode({ detail, leg, workspaceContextVersion, disabled, onDenied, onConflict }: Props) {
  const [match, setMatch] = useState<string>();
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);
  const request = useRef<AbortController | null>(null);
  const picking = leg === "PICK";
  const line = detail.lines.find(l => l.lineId === match);

  useEffect(() => {
    setMatch(undefined);
    setPending(false);
    setError("");
    return () => request.current?.abort();
  }, [detail, disabled]);

  function reset() {
    request.current?.abort();
    setMatch(undefined);
    setError("");
    setPending(false);
  }

  async function verify(code: string) {
    reset();
    const controller = new AbortController();
    request.current = controller;
    const access = { workspaceContextVersion, signal: controller.signal };
    const api = new BusinessOSApiClient(window.location.origin, () => "");
    setPending(true);
    try {
      const result = await api.lookupTransferBarcode(detail.id, { code, leg }, access);
      if (access.signal.aborted) return;
      if (result.leg !== leg || result.version !== detail.version ||
          !detail.lines.some(l => l.lineId === result.lineId)) return onConflict();
      setMatch(result.lineId);
    } catch (cause) {
      if (access.signal.aborted) return;
      const status = cause instanceof ApiError ? cause.status : 0;
      if (status === 401 || status === 403) return onDenied();
      if (status === 409) return onConflict();
      if (status === 404) {
        // A neutral miss can also mean that access to either branch was revoked.
        try {
          const latest = await api.getStockTransfer(detail.id, access);
          if (access.signal.aborted) return;
          if (!latest.allowedActions.includes(leg) || latest.version !== detail.version) return onConflict();
          setError("No open line matches this label. Check the barcode or review the lines below.");
        } catch (failure) {
          if (access.signal.aborted) return;
          if (failure instanceof ApiError && [401, 403, 404].includes(failure.status)) return onDenied();
          onConflict();
        }
      } else {
        setError(status === 429 ? "Too many checks. Wait a moment before trying again."
          : "Could not check this barcode. Try again or review the lines below.");
      }
    } finally {
      if (!access.signal.aborted) setPending(false);
    }
  }

  return <section className={local.verify} aria-label="Verify transfer">
    <strong>{picking ? "Pick at " + detail.sourceLabel : "Receive at " + detail.destinationLabel}</strong>
    <BarcodeLookup className={local.scan} actionLabel="Verify item" disabled={disabled}
      pending={pending} error={error} onChange={reset} onLookup={verify}
      hint={picking ? "Check each item before confirming the full pick." : "Check the item, then enter what arrived."}/>
    <div role="status" aria-atomic="true">
      {line && <strong>{line.sku} · {picking ? line.requested : line.outstanding} {line.unit} {picking ? "to pick" : "outstanding"}</strong>}
    </div>
    {line && <button type="button" data-variant="ghost" disabled={disabled}
      onClick={() => document.getElementById(picking ? "pick-" + line.lineId : line.lineId)?.focus()}>
      {picking ? "Go to line" : "Go to accepted quantity"}
    </button>}
  </section>;
}
