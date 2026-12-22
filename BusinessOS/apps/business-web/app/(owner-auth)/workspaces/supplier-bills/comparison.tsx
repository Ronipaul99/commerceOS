import Link from "next/link";
import type { BillReview,SupplierBillDetail } from "@businessos/api-contracts";
import { Panel,StatusBadge } from "@businessos/ui-web";
import { display } from "../purchase-orders/editor";
import css from "../purchase-orders/orders.module.css";

const reasons:Record<string,string>={
  PRICE:"Unit price differs from PO",TAX:"Entered tax differs from the PO quote",
  TAX_SCOPE:"Partial line · confirm the supplier’s tax amount",QUANTITY:"Quantity differs from delivery",
  QUALITY:"Isolated units need supplier review",REFERENCE:"Invoice reference differs from a receipt",
  SHIPPING:"Shipping differs from quote",SHIPPING_SCOPE:"Partial order · check shipping",
  TOTAL:"Stated total differs from the entered lines and shipping",
};
export function Status({value}:{value:string}){
  return <StatusBadge tone={value==="MATCHED"?"success":"neutral"}>{value==="MATCHED"?"Matched":"Review needed"}</StatusBadge>;
}
function Differences({flags}:{flags:string[]}){
  return flags.length?<ul>{flags.map(f=><li key={f}><strong>{reasons[f]??f}</strong></li>)}</ul>:null;
}
export function Comparison({value:r}:{value:BillReview|SupplierBillDetail}){
  const money=(v:string)=>r.currency+" "+display(v,r.exponent);
  const saved="id" in r;
  return <Panel className={css.stack}>
    <div className={css.between}>
      <div><small>{r.branchName} · {r.orderNumber} · Version {r.poVersion}</small><h2>{r.supplierName}</h2></div>
      <Status value={r.comparison}/>
    </div>
    {saved && <div className={css.grid}>
      <div><small>Invoice</small>{r.reference}</div>
      <div><small>Invoice date</small>{r.invoiceDate}</div>
      <div><small>Due date</small>{r.dueDate}</div>
    </div>}
    <div className={css.grid}>
      <div><small>{saved?"Outstanding draft":"Supplier total"}</small><strong>{money(r.totalMinor)}</strong></div>
      <div><small>Calculated from entered figures</small>{money(r.calculatedMinor)}</div>
      <div><small>Shipping · Quote / bill</small>{money(r.quotedShippingMinor)} / {money(r.shippingMinor)}</div>
    </div>
    <Differences flags={r.flags}/>
    {r.lines.map(l=><article key={l.quote.variantId}>
      <div className={css.row}>
        <div><strong>{l.quote.sku} · {l.quote.unit}</strong><small>{l.quote.label}</small></div>
        <div><small>Ordered / cancelled / open</small>{l.quote.ordered} / {l.quote.cancelled} / {l.quote.open}</div>
        <div><small>Delivered / accepted / billed</small>{l.received} / {l.accepted} / {l.billed.quantity}</div>
        <div><small>Unit price · PO / bill</small>{money(l.quote.unitCostMinor)} / {money(l.billed.unitCostMinor)}</div>
        <div><small>Tax · PO / bill</small>{money(l.quote.taxMinor)} / {money(l.billed.taxMinor)}</div>
      </div>
      <small>Damaged {l.damaged} · Other rejected {l.rejected} · Bill line {money(l.lineMinor)}</small>
      <Differences flags={l.flags}/>
    </article>)}
    <p>{r.comparison==="REVIEW"?"Check the differences with the supplier before taking further action. ":""}
      Draft only. Payment and cost allocation are pending.</p>
    {saved && <>
      <div className={css.actions}>
        <Link href={"/workspaces/purchase-orders?order="+r.orderId}>View {r.orderNumber}</Link>
        {r.receipts.map(g=><Link key={g.id} href={"/workspaces/goods-receipts?receipt="+g.id}>View {g.number}</Link>)}
      </div>
      {r.note && <p>Private note · {r.note}</p>}
      <small>Recorded by member {r.actorMembershipId.slice(0,8)} · {new Date(r.createdAt).toLocaleString()} · Quantities at capture</small>
    </>}
  </Panel>;
}
