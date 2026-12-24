"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { FormEvent } from "react";
import { ApiError } from "@businessos/api-client";
import type { BranchView, PriceHistory, PriceSchedule, PriceWindow, PriceWrite, ProductDetail } from "@businessos/api-contracts";
import { Quote } from "./quote";
import styles from "../workspace.module.css";
import local from "./products.module.css";

import { client, decimal, minor, problem } from "./price-format";
import type { Access } from "./price-format";
type Scope = { branchId?: string; channelCode?: string };
type Props = { product: ProductDetail; access: Access; pending: { current: boolean } };
type Data = { schedule: PriceSchedule; branches: BranchView[]; history: PriceHistory };

const label = (item: PriceWindow) => item.currency + " " + decimal(item.saleMinor, item.exponent);
const date = (value: string) => new Date(value).toLocaleString(undefined, { timeZone: "UTC" }) + " UTC";

export function Pricing({ product, access, pending }: Props) {
  const [variantId, setVariant] = useState(product.variants[0]!.id);
  const [scope, setScope] = useState<Scope>({});
  const [data, setData] = useState<Data>();
  const [replace, setReplace] = useState("");
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [dirty, setDirty] = useState(false);
  const controller = useRef<AbortController | undefined>(undefined);
  const retry = useRef<{ fingerprint: string; key: string } | undefined>(undefined);
  const alert = useRef<HTMLParagraphElement>(null);
  const selected = product.variants.find(row => row.id === variantId)!;

  useEffect(() => {
    pending.current = dirty;
    return () => { pending.current = false; };
  }, [dirty, pending]);
  useEffect(() => { if (error) alert.current?.focus(); }, [error]);

  const reload = useCallback(async (notice = "") => {
    controller.current?.abort();
    const request = new AbortController();
    controller.current = request;
    const options = { ...access, signal: request.signal };
    setBusy(true); setData(undefined); setMessage(""); setError(""); setDirty(false);
    try {
      const api = client();
      const [schedule, history, first] = await Promise.all([
        api.getPriceSchedule(variantId, scope, options),
        api.getPriceHistory(variantId, { ...scope, limit: 10 }, options),
        api.listBranchSettings({ limit: 100 }, options),
      ]);
      const branches = [...first.items];
      let cursor = first.nextCursor;
      while (cursor) {
        const page = await api.listBranchSettings({ cursor, limit: 100 }, options);
        branches.push(...page.items);
        cursor = page.nextCursor;
      }
      if (request.signal.aborted) return;
      setData({ schedule, history, branches: branches.filter(b => b.status === "ACTIVE" && schedule.capabilities.branches.includes(b.id)) });
      setReplace(schedule.windows.find(row => Date.parse(row.validFrom) <= Date.parse(schedule.evaluatedAt))?.priceId ?? "");
      setMessage(notice);
      retry.current = undefined;
    } catch (cause) {
      if (!request.signal.aborted) setError(problem(cause));
    } finally { if (!request.signal.aborted) setBusy(false); }
  }, [access, scope, variantId]);

  useEffect(() => {
    const load = () => { void reload(); };
    load();
    return () => controller.current?.abort();
  }, [reload]);

  const mayLeave = () => !dirty || window.confirm("Discard the unsaved price changes?");
  const schedule = data?.schedule;
  const active = schedule?.windows.find(row => Date.parse(row.validFrom) <= Date.parse(schedule.evaluatedAt));
  const previous = schedule?.windows.find(row => row.priceId === replace);
  const editable = schedule?.capabilities.edit && product.status !== "ARCHIVED" && selected.status !== "ARCHIVED";

  async function run(action: (signal: AbortSignal) => Promise<void>) {
    const signal = controller.current!.signal;
    setBusy(true); setError(""); setMessage("");
    try { await action(signal); }
    catch (cause) {
      if (signal.aborted) return;
      if (cause instanceof ApiError && [401,403,404].includes(cause.status)) setData(undefined);
      setError(problem(cause));
    } finally { if (!signal.aborted) setBusy(false); }
  }

  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!schedule || !editable || busy) return;
    const values = new FormData(event.currentTarget);
    const field = (name: string) => String(values.get(name) ?? "").trim();
    const { currency, exponent, revision } = schedule;
    let input: PriceWrite;
    try {
      input = { ...scope, validFrom: field("start") ? field("start") + ":00Z" : "NOW",
        validUntil: field("end") ? field("end") + ":00Z" : null, replacePriceId: replace || undefined,
        saleMinor: minor(field("sale"), exponent), taxDisplay: field("display") as PriceWrite["taxDisplay"], reason: field("reason"),
        comparisonMinor: field("compare") ? minor(field("compare"), exponent) : undefined };
      if (field("unknown")) input.costMinor = null;
      else if (field("cost")) input.costMinor = minor(field("cost"), exponent);
    } catch (cause) { setError((cause as Error).message); return; }
    if (field("unknown") && field("cost")) {
      setError("Enter a new cost or mark it unknown, not both.");
      return;
    }
    if (!window.confirm("Save " + currency + " " + decimal(input.saleMinor, exponent) + " for " + selected.sku
      + (previous ? " in place of " + label(previous) : "") + " from " + (input.validFrom === "NOW" ? "now" : input.validFrom)
      + (input.validUntil ? " until " + input.validUntil : "") + "?")) return;
    const fingerprint = JSON.stringify([variantId, revision, input]);
    if (retry.current?.fingerprint !== fingerprint) retry.current = { fingerprint, key: crypto.randomUUID() };
    const idempotencyKey = retry.current.key;
    void run(async signal => {
      await client().savePriceSchedule(variantId, input, { ...access, signal, idempotencyKey, ifMatch: '"' + revision + '"' });
      if (!signal.aborted) await reload("Price saved.");
    });
  }

  return <section className={local.pricing} aria-label="Variant pricing">
    <h3 tabIndex={-1} id="variant-prices">Pricing</h3>
    {error && <p role="alert" tabIndex={-1} ref={alert} className={styles.notice}>{error}</p>}
    {(busy || message) && <p role="status">{busy ? "Updating pricing…" : message}</p>}
    <label className={local.field}>Price for variant<select value={variantId} disabled={busy} onChange={e => {
      if (mayLeave()) setVariant(e.target.value);
    }}>{product.variants.map(row => <option key={row.id} value={row.id}>{row.label} · {row.sku}</option>)}</select></label>
    {data && schedule && <>
      <details><summary>Branch and channel prices</summary>
        <fieldset className={local.fields} disabled={busy}>
          <label className={local.field}>Price list branch<select value={scope.branchId ?? ""} onChange={e => {
            if (mayLeave()) setScope({ ...scope, branchId: e.target.value || undefined });
          }}><option value="">All branches</option>{data.branches.map(b => <option key={b.id} value={b.id}>{b.name}</option>)}</select></label>
          <label className={local.field}>Price list channel<select value={scope.channelCode ?? ""} onChange={e => {
            if (mayLeave()) setScope({ ...scope, channelCode: e.target.value || undefined });
          }}><option value="">All channels</option>{schedule.capabilities.channels.map(c => <option key={c}>{c}</option>)}</select></label>
        </fieldset>
      </details>
      <p className={local.detail}>{data.branches.find(b => b.id === scope.branchId)?.name ?? "All branches"} · {scope.channelCode ?? "All channels"}</p>
      <p>{active ? "Current price " + label(active) + " · " + active.taxDisplay.toLowerCase() + " · from " + date(active.validFrom) : "No price set for this scope."}</p>
      {schedule.windows.filter(row => row !== active).map(row => <p key={row.priceId}>Scheduled {label(row)} from {date(row.validFrom)}</p>)}
      {editable ? <form key={replace} className={styles.form} onSubmit={save} onChange={() => setDirty(true)}>
        <fieldset disabled={busy} className={local.fields}>
          {!!schedule.windows.length && <label>Price to replace<select value={replace} onChange={event => {
            if (mayLeave()) setReplace(event.target.value);
          }}><option value="">New period</option>{schedule.windows.map(row =>
            <option key={row.priceId} value={row.priceId}>{label(row)} · {date(row.validFrom)}</option>)}</select></label>}
          <label>Selling price ({schedule.currency})<input name="sale" required inputMode="decimal"
            defaultValue={previous ? decimal(previous.saleMinor, previous.exponent) : ""} /></label>
          <label>Tax display<select name="display" defaultValue={previous?.taxDisplay ?? "UNCONFIGURED"}>
            <option value="UNCONFIGURED">Unconfigured</option><option value="INCLUSIVE">Included in price</option>
            <option value="EXCLUSIVE">Added to price</option></select></label>
          <details><summary>{schedule.capabilities.readCost || schedule.capabilities.writeCost ? "Dates, comparison and cost" : "Dates and comparison"}</summary>
            <div className={styles.form}>
              <label>Start (UTC, blank for now)<input name="start" type="datetime-local"
                defaultValue={previous && Date.parse(previous.validFrom) > Date.parse(schedule.evaluatedAt) ? previous.validFrom.slice(0,16) : ""} /></label>
              <label>End (UTC, optional)<input name="end" type="datetime-local" defaultValue={previous?.validUntil?.slice(0,16)} /></label>
              <label>Comparison price<input name="compare" inputMode="decimal"
                defaultValue={previous?.comparisonMinor ? decimal(previous.comparisonMinor, previous.exponent) : ""} /></label>
              {schedule.capabilities.readCost && <p>Recorded cost {previous?.costMinor ? decimal(previous.costMinor, previous.exponent) : "unknown"}</p>}
              {schedule.capabilities.writeCost && <>
                <label>New cost (blank to keep)<input name="cost" inputMode="decimal" /></label>
                <label><input name="unknown" type="checkbox" /> Mark cost unknown</label>
              </>}
            </div>
          </details>
          <label>Reason for change<input name="reason" required maxLength={240} /></label>
          <button type="submit" data-variant="primary">Save price</button>
        </fieldset>
      </form> : <p>Read-only price history.</p>}
      <details><summary>Price history</summary>
        <ul className={styles.list}>{data.history.items.map(row => <li key={row.priceId}>
          <div>{label(row)} · revision {row.revision} · {date(row.recordedAt)}
            <p>Effective {date(row.validFrom)}{row.validUntil ? " to " + date(row.validUntil) : ""}</p>
            <p>Changed by {row.actor}</p></div></li>)}</ul>
        {!data.history.items.length && <p>No changes yet.</p>}
        {data.history.nextCursor && <button type="button" disabled={busy} onClick={() => void run(async signal => {
          const page = await client().getPriceHistory(variantId, { ...scope, cursor: data.history.nextCursor!, limit: 10 }, { ...access, signal });
          if (!signal.aborted) setData({ ...data, history: { ...page, items: [...data.history.items, ...page.items] } });
        })}>More price history</button>}
      </details>
      {product.status === "ACTIVE" && selected.status === "ACTIVE" && <Quote key={variantId} access={access}
        branchId={scope.branchId} channel={scope.channelCode} schedule={schedule} branches={data.branches} variantId={variantId} />}
    </>}
    <button type="button" disabled={busy} onClick={() => { if (mayLeave()) void reload(); }}>Reload prices</button>
  </section>;
}
