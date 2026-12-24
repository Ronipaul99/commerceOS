"use client";

import { useEffect, useRef, useState } from "react";
import type { FormEvent } from "react";
import type { BranchView, PricePreview, PricePreviewInput, PriceSchedule } from "@businessos/api-contracts";
import { client, decimal, minor, problem } from "./price-format";
import type { Access } from "./price-format";
import styles from "../workspace.module.css";
import local from "./products.module.css";

type Props = { access: Access; branches: BranchView[]; schedule: PriceSchedule; variantId: string; branchId?: string; channel?: string };
type Result = { input: PricePreviewInput; price: PricePreview; override?: boolean };

export function Quote({ access, branches, schedule, variantId, branchId, channel }: Props) {
  const [result, setResult] = useState<Result>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const controller = useRef<AbortController | undefined>(undefined);
  const retry = useRef<{ fingerprint: string; key: string } | undefined>(undefined);
  const alert = useRef<HTMLParagraphElement>(null);
  const { channels, discount, override } = schedule.capabilities;
  const price = result?.price;
  const line = price?.lines[0];
  const format = (value: string | null) => value === null ? "Unavailable" : schedule.currency + " " + decimal(value, schedule.exponent);
  useEffect(() => () => controller.current?.abort(), []);
  useEffect(() => { if (error) alert.current?.focus(); }, [error]);

  async function submit(event: FormEvent<HTMLFormElement>, replace: boolean) {
    event.preventDefault();
    if (busy) return;
    const form = new FormData(event.currentTarget);
    const field = (name: string) => String(form.get(name) ?? "").trim();
    const request = new AbortController();
    controller.current = request;
    const options = { ...access, signal: request.signal };
    setBusy(true); setError("");
    try {
      if (replace && result && line) {
        const replacementMinor = minor(field("unit"), schedule.exponent);
        const body = { previewInput: result.input, priorProof: result.price.proof, variantId, replacementMinor, reason: field("reason") };
        if (!window.confirm("Override " + format(line.unitMinor) + " with " + format(replacementMinor) + " for this preview only?")) return;
        const fingerprint = JSON.stringify(body);
        if (retry.current?.fingerprint !== fingerprint) retry.current = { fingerprint, key: crypto.randomUUID() };
        const response = await client().overridePrice(body, { ...options, idempotencyKey: retry.current.key });
        if (!request.signal.aborted) setResult({ ...result, price: response.preview, override: true });
      } else {
        const input: PricePreviewInput = { branchId: field("branch"), channelCode: field("channel"),
          lines: [{ variantId, quantity: field("quantity") }] };
        if (field("discount")) {
          const adjustment = field("kind") === "amount" ? { amountMinor: minor(field("discount"), schedule.exponent) }
            : { basisPoints: Number(minor(field("discount"), 2)) };
          if (field("target") === "order") input.orderDiscount = adjustment;
          else input.lines[0]!.discount = adjustment;
        }
        const response = await client().previewPrice(input, options);
        if (!request.signal.aborted) setResult({ input, price: response });
      }
      retry.current = undefined;
    } catch (cause) {
      if (!request.signal.aborted) {
        setResult(undefined);
        setError(cause instanceof Error && cause.message.startsWith("Enter a nonnegative") ? cause.message : problem(cause));
      }
    } finally { if (!request.signal.aborted) setBusy(false); }
  }

  if (!branches.length || !channels.length) return <p>Set up an authorized branch and channel to preview prices.</p>;
  return <details>
    <summary>Preview a sale</summary>
    <form className={styles.form} onChange={() => { setResult(undefined); setError(""); }} onSubmit={event => void submit(event, false)}>
      <fieldset className={local.fields} disabled={busy}>
        <label>Sale branch<select name="branch" defaultValue={branchId}>{branches.map(b =>
          <option key={b.id} value={b.id}>{b.name}</option>)}</select></label>
        <label>Sale channel<select name="channel" defaultValue={channel}>{channels.map(c => <option key={c}>{c}</option>)}</select></label>
        <label>Quantity<input name="quantity" required defaultValue="1" inputMode="decimal" /></label>
        {discount && <details><summary>Manual discount</summary>
          <div className={styles.form}>
            <label>Apply to<select name="target"><option value="line">Line</option><option value="order">Order</option></select></label>
            <label>Discount type<select name="kind"><option value="amount">Amount ({schedule.currency})</option>
              <option value="percent">Percentage</option></select></label>
            <label>Discount value<input name="discount" inputMode="decimal" /></label>
          </div>
        </details>}
        <button type="submit">{busy ? "Checking…" : "Preview price"}</button>
      </fieldset>
    </form>
    {error && <p className={styles.notice} tabIndex={-1} role="alert" ref={alert}>{error}</p>}
    {price && line && result && <div className={styles.form} role="status">
      <p>{result.override ? "Override recorded" : "Price preview"} · {line.sourceScope.toLowerCase().replaceAll("_", " ")} · revision {line.revision}</p>
      <dl className={local.totals}>
        <div><dt>Unit price</dt><dd>{format(line.unitMinor)}</dd></div>
        <div><dt>Discount</dt><dd>{format(line.discountMinor)}</dd></div>
        <div><dt>After discount</dt><dd>{format(price.subtotalMinor)}</dd></div>
        <div><dt>Tax {line.taxDisplay === "INCLUSIVE" ? "included" : line.taxDisplay === "EXCLUSIVE" ? "added" : ""}</dt>
          <dd>{format(price.taxMinor)}</dd></div>
        <div><dt>Payable</dt><dd>{format(price.payableMinor)}</dd></div>
      </dl>
      <p className={local.detail}>Half-even rounding · {price.taxStatus === "UNAVAILABLE"
        ? "Tax treatment unavailable. This is a subtotal only." : "Synthetic tax preview only."}</p>
      {override && !result.override && !result.input.orderDiscount && !result.input.lines[0]?.discount &&
        <details><summary>Override unit price</summary>
          <form className={styles.form} onSubmit={event => void submit(event, true)}>
            <label>Replacement price<input name="unit" required inputMode="decimal" /></label>
            <label>Override reason<input name="reason" required maxLength={240} /></label>
            <button disabled={busy} type="submit">Confirm override</button>
          </form>
        </details>}
    </div>}
  </details>;
}
