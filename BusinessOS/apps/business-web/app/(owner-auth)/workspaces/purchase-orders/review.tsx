import type { PlannedPoDetail, PoClose, PoSummary } from "@businessos/api-contracts";
import { Panel, StatusBadge } from "@businessos/ui-web";
import Link from "next/link";
import { NavigationContext } from "../navigation/context";
import { units,quantity } from "../goods-receipts/quantity";
import { useContext,useState } from "react";
import { CartonReview, type CartonProps } from "./carton-review";
import { display } from "./editor";
import css from "./orders.module.css";

export const statuses={DRAFT:"Draft",APPROVED:"Approved",CLOSED:"Closed",PARTIALLY_CLOSED:"Partially closed",CANCELLED:"Cancelled"};
export function Badge({status}:{status:PoSummary["status"]}) {
  return <StatusBadge tone={status==="APPROVED"?"success":"neutral"}>{statuses[status]}</StatusBadge>;
}
export function Review({business,order,busy,revise,approve,cancel,close,open,print,verify}:CartonProps & {
  business:string;order:PlannedPoDetail;busy:boolean;revise:()=>void;approve:()=>void;cancel:(reason:string)=>void;
  close:(body:PoClose)=>void;open:(version:number)=>void;
}) {
  const [action,choose]=useState<"close"|"cancel">();
  const [error,report]=useState("");
  const authorized=useContext(NavigationContext)?.allowed.has("receipts");
  const received=order.lines.map(l=>units(l.quantity)-units(l.cancelled)-units(l.remaining));
  const started=received.some(q=>q>0n),outstanding=order.lines.some(l=>units(l.remaining)>0n);
  const current=order.currentVersion===order.version;
  const draft=order.status==="DRAFT", approved=order.status==="APPROVED";
  const money=(amount:string)=>order.currency+" "+display(amount,order.exponent);
  return <div className={css.stack}>
    <Panel className={css.document}>
      {business && <strong>{business}</strong>}
      <div className={css.between}>
        <div><small>Purchase order · Version {order.version}{current?"":" · Historical copy"}</small><h2>{order.number}</h2></div>
        <Badge status={order.status}/>
      </div>
      <div className={css.grid}>
        <div><small>Supplier</small><strong>{order.supplierName} · {order.supplierCode}</strong></div>
        <div><small>Branch</small>{order.branchName}</div>
        <div><small>Expected delivery</small>{order.expectedDate}</div>
        <div><small>Payment terms</small>{order.paymentTerms||"Not recorded"}</div>
        <div className={css.span}><small>Shipping instructions</small>{order.shipping}</div>
      </div>
      {order.lines.map(l=><article className={css.row} key={l.variantId}>
        <div><strong>{l.sku} · {l.label}</strong><small>{l.quantity} {l.unit} × {money(l.unitCostMinor)}</small></div>
        <div><small>Quoted tax</small>{money(l.taxMinor)} {l.taxNote}</div>
        <div><small>Cancelled</small>{l.cancelled} {l.unit}</div>
        <div><small>Remaining</small>{l.remaining} {l.unit}</div>
        <div><small>Line total</small>{money(l.totalMinor)}</div>
      </article>)}
      <div className={css.between}>
        <span>Shipping · {money(order.shippingMinor)}</span>
        <strong>{draft?"Quoted total":"Original order total"} · {money(order.totalMinor)}</strong>
      </div>
    </Panel>
    <CartonReview order={order} busy={busy} print={print} verify={verify}/>
    <Panel className={css.stack}>
      {current && authorized && (approved || order.status==="PARTIALLY_CLOSED" || order.status==="CLOSED") &&
        <div className={css.between}>
          <div><strong>{order.status==="CLOSED"?"Closed":!outstanding?"Received":started?"Partially received":"Awaiting delivery"}</strong>
            {started && order.lines.map((l,i)=><small key={l.variantId}>{l.sku} · Received {quantity(received[i]!)} {l.unit}</small>)}</div>
          <Link href={"/workspaces/goods-receipts?order="+order.id}>{outstanding?"Receive goods":"View receipts"}</Link>
        </div>}
      {!current ? <p>Earlier version. Open the current order to take action.</p> :
        draft && <p>{order.canApprove?"Review the quantities and quoted costs before approval.":
          order.requiresChecker?"Approval requires a different authorized owner.":"Approval unavailable. Check permissions and policy."}</p>}
      <div className={css.actions}>
        <button disabled={busy} onClick={()=>window.print()}>Print order</button>
        {!current && <button disabled={busy} onClick={()=>open(order.currentVersion)}>Current order</button>}
        {current && !action && <>
          {!started && (draft || approved) && <>
            <button disabled={busy} onClick={()=>choose("cancel")}>Cancel order</button>
            <button disabled={busy} onClick={revise}>Revise</button>
          </>}
          {draft && <button data-variant="primary" disabled={busy || !order.canApprove}
            onClick={()=>{if(window.confirm("Approve "+order.number+" for "+money(order.totalMinor)+"?")) approve();}}>Approve order</button>}
          {outstanding && (approved || order.status==="PARTIALLY_CLOSED") &&
            <button data-variant="primary" disabled={busy} onClick={()=>choose("close")}>Close quantities</button>}
        </>}
      </div>
      {action && <form className={css.stack} onSubmit={e=>{
        e.preventDefault();
        const data=new FormData(e.currentTarget), reason=String(data.get("reason"));
        if (action==="cancel") {
          if (window.confirm("Cancel the entire order? This cannot be undone.")) cancel(reason);
          return;
        }
        const all=e.nativeEvent instanceof SubmitEvent && e.nativeEvent.submitter?.getAttribute("value")==="all";
        const lines=all?[]:order.lines.map(l=>({variantId:l.variantId,quantity:String(data.get(l.variantId)??"").trim()})).filter(l=>l.quantity);
        if (!all && !lines.length) return report("Enter a quantity or choose Close all remaining.");
        if (window.confirm(all?"Close all remaining quantities?":"Close the entered quantities? This cannot be undone."))
          close({reason,all,lines});
      }}>
        {action==="close" && <>
          <h2>Release unneeded quantities</h2>
          <p>This cancels outstanding units without receiving stock. Partial closure prevents further revisions.</p>
          {order.lines.filter(l=>l.remaining!=="0").map(l=><label key={l.variantId}>Close {l.sku} · {l.remaining} {l.unit} open
            <input name={l.variantId} inputMode="decimal" disabled={busy} placeholder="Leave blank to keep open"/></label>)}
        </>}
        <label>Reason<input required disabled={busy} maxLength={240} name="reason"/></label>
        {error && <p role="alert">{error}</p>}
        <div className={css.actions}>
          <button type="button" disabled={busy} onClick={()=>{choose(undefined);report("");}}>Back</button>
          <button disabled={busy} data-variant="primary">{action==="close"?"Close entered quantities":"Confirm cancellation"}</button>
          {action==="close" && <button disabled={busy} value="all">Close all remaining</button>}
        </div>
      </form>}
    </Panel>
    <Panel className={css.stack}>
      <h2>Activity</h2>
      {order.timeline.map(entry=><div key={entry.version} className={css.between}>
        <div><strong>{statuses[entry.status]}{entry.action==="REVISE"?" · Revised":""}</strong> {entry.reason}
          <small>{new Date(entry.at).toLocaleString()} · Member {entry.actorId.slice(0,8)}</small></div>
        <button disabled={busy || entry.version===order.version} onClick={()=>open(entry.version)}>Version {entry.version}</button>
      </div>)}
    </Panel>
  </div>;
}
