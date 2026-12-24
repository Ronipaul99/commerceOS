import { useEffect, useRef, useState } from "react";
import { ApiError, BusinessOSApiClient } from "@businessos/api-client";
import type { CountBlindDetail } from "@businessos/api-contracts";
import { BarcodeLookup } from "@businessos/ui-web";
import local from "./counts.module.css";

type Props = {
  detail: CountBlindDetail;
  workspaceContextVersion: number;
  disabled: boolean;
  unsaved: boolean;
  onBusy: (active: boolean) => void;
  onSave: (lineId: string, quantity: string, version: number, key: string) => Promise<CountBlindDetail | undefined>;
  onRefresh: () => void;
};
type Scan = { code: string; key: string };
type Feedback = { version: number; lineId: string; message: string };

export function CountScanner({ detail, workspaceContextVersion, disabled, unsaved, onBusy, onSave, onRefresh }: Props) {
  const [tally, setTally] = useState(false);
  const [feedback, setFeedback] = useState<Feedback>();
  const [error, setError] = useState("");
  const [outstanding, setOutstanding] = useState(0);
  const queue = useRef<Scan[]>([]);
  const active = useRef<AbortController | null>(null);
  const result = feedback?.version === detail.version ? feedback : undefined;

  useEffect(() => () => {
    active.current?.abort();
    queue.current = [];
    onBusy(false);
  }, [onBusy]);

  useEffect(() => {
    if (disabled || unsaved) {
      setTally(false);
      setFeedback(undefined);
    }
    if (disabled && active.current) {
      active.current.abort();
      setError("Scanning stopped. Check saved quantities before counting again.");
    }
  }, [disabled, unsaved]);

  function changeMode(enabled: boolean) {
    setTally(enabled);
    setFeedback(undefined);
    setError("");
  }

  async function scan(code: string) {
    if (disabled || (tally && unsaved)) return;
    if (!tally) {
      active.current?.abort();
      queue.current = [];
    }
    queue.current.push({ code, key: crypto.randomUUID() });
    if (active.current && !active.current.signal.aborted) {
      setOutstanding(queue.current.length + 1);
      return;
    }
    const controller = new AbortController();
    active.current = controller;
    const { signal } = controller;
    const api = new BusinessOSApiClient(window.location.origin, () => "");
    let current = detail;
    let refresh = false;
    setError("");
    setFeedback(undefined);
    setOutstanding(1);
    onBusy(true);

    try {
      // Advance only from our own confirmed version. A competing count must stop this batch.
      while (queue.current.length && !signal.aborted) {
        const event = queue.current.shift()!;
        const match = await api.lookupCountBarcode(current.id, { code: event.code }, { workspaceContextVersion, signal });
        if (signal.aborted) return;
        const line = current.lines.find(l => l.id === match.lineId);
        if (!line || match.round !== current.round || match.version !== current.version) {
          refresh = true;
          setError("The count changed. Check your saved quantities before scanning again.");
          return;
        }
        const own = line.quantity === null ? "Uncounted" : "Your count " + line.quantity + " " + line.unit;
        if (!tally || !match.canTally) {
          setFeedback({ version: current.version, lineId: line.id, message: line.sku + " · " + own });
          if (tally) {
            setTally(false);
            setError("This line needs a manual quantity. Check the item and save the total below.");
          }
          return;
        }
        const quantity = (BigInt(line.quantity ?? "0") + 1n).toString();
        const saved = await onSave(line.id, quantity, current.version, event.key);
        if (signal.aborted) return;
        if (!saved || saved.id !== current.id || saved.round !== current.round || saved.view !== current.view ||
            saved.state !== current.state || saved.version !== current.version + 1 || !saved.accepting ||
            saved.lines.find(l => l.id === line.id)?.quantity !== quantity) {
          setTally(false);
          setError("Scanning stopped. Check the save status and your total before continuing.");
          return;
        }
        current = saved;
        setFeedback({ version: current.version, lineId: line.id, message: line.sku + " · Saved " + quantity + " " + line.unit });
        setOutstanding(queue.current.length);
      }
    } catch (cause) {
      if (signal.aborted) return;
      const status = cause instanceof ApiError ? cause.status : 0;
      refresh = [401, 403, 404, 409].includes(status);
      setError(status === 404 ? "No matching item in this count. Check the label or use manual entry."
        : status === 409 ? "The count changed. Review it before scanning again."
        : status === 429 ? "Too many scans. Wait a moment and check your tally."
        : "Could not find the item. Check access and connection, then try again.");
    } finally {
      if (active.current === controller) {
        if (queue.current.length) {
          const remaining = queue.current.length;
          setError(previous => previous + " Unprocessed scans — " + remaining + ". Recheck these units.");
          queue.current = [];
        }
        active.current = null;
        onBusy(false);
        setOutstanding(0);
        if (refresh) onRefresh();
      }
    }
  }

  return <section className={local.scanner} aria-label="Count barcode">
    <div className={local.modes} role="group" aria-label="Scan mode">
      <button type="button" aria-pressed={!tally} disabled={disabled || !!outstanding}
        onClick={() => changeMode(false)}>Find item</button>
      <button type="button" aria-pressed={tally} disabled={disabled || unsaved || !!outstanding}
        onClick={() => changeMode(true)}>Count units</button>
    </div>
    <BarcodeLookup key={String(tally)} className={local.scan} disabled={disabled} pending={false}
      error={error} actionLabel={tally ? "Add one" : "Find line"} clearOnSubmit={tally}
      hint={tally ? "Each unit scan saves one more EA. Use manual entry for measured items."
        : "Find a line without changing your count."}
      onChange={() => {
        if (!tally) {
          active.current?.abort();
          setFeedback(undefined);
        }
        setError("");
      }} onLookup={scan}/>
    <div role="status" aria-atomic="true" aria-label="Scan result">
      {outstanding ? "Scans in progress — " + outstanding : result?.message}
    </div>
    {result && !outstanding && <button type="button" data-variant="ghost"
      onClick={() => document.getElementById(result.lineId)?.focus()}>Go to quantity</button>}
  </section>;
}
